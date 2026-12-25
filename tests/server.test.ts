import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGemini, geminiAgents, type Agents } from '../server/agents.ts'
import { BudgetSpent, createBudget } from '../server/budget.ts'
import { createApp } from '../server/app.ts'
import { answerCache, rateLimiter } from '../server/limits.ts'

const draft = { audience: 'public', claim: 'I was charged twice', items: [{ id: 'r0', row: 0, kind: 'text', text: 'Hello' }, { id: 'r1', row: 1, kind: 'phone', text: null }] }
const post = (app: ReturnType<typeof createApp>, body: unknown, path = '/api/stranger') =>
  app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
let calls = 0
const stub: Agents = {
  stranger: async () => { calls++; return { findings: [] } },
  recipient: async () => ({ satisfied: true, say: 'ok', reliedOn: [], needs: [] }),
  textStranger: async () => ({ findings: [] }),
  textRecipient: async () => ({ satisfied: true, say: 'ok', changes: [] }),
}

describe('api', () => {
  it('reports whether Gemini is configured, and declines without it', async () => {
    expect(await (await createApp(null).request('/api/health')).json()).toMatchObject({ gemini: false })
    expect((await post(createApp(null), draft)).status).toBe(503)
  })
  it('rejects malformed, oversized and identifying drafts', async () => {
    const app = createApp(stub)
    expect((await post(app, { nope: 1 })).status).toBe(400)
    expect((await post(app, { ...draft, pad: 'x'.repeat(140_000) })).status).toBe(413)
    expect((await post(app, { ...draft, items: [{ ...draft.items[0], text: 'me@site.example' }] })).status).toBe(422)
  })
  it('checks conversations the same way', async () => {
    const app = createApp(stub), ok = { audience: 'ai', claim: 'who said what', messages: [{ id: 't0', speaker: 'Person A', text: 'hi' }] }
    for (const path of ['/api/text/stranger', '/api/text/recipient']) {
      expect((await post(app, ok, path)).status).toBe(200)
      expect((await post(app, draft, path)).status).toBe(400)
      for (const leak of [{ text: 'me@site.example' }, { was: 'me@site.example' }, { speaker: 'me@site.example' }])
        expect((await post(app, { ...ok, messages: [{ ...ok.messages[0], ...leak }] }, path)).status).toBe(422)
    }
  })
  it('answers identical drafts once, and limits by client', async () => {
    calls = 0
    const app = createApp(stub, { perMinute: 3 })
    const all = await Promise.all([1, 2, 3, 4].map(() => post(app, draft)))
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 429])
    expect(calls).toBe(1)
  })
  it('sets a policy that blocks third-party connections', async () => {
    expect((await createApp(null).request('/api/health')).headers.get('content-security-policy')).toContain("connect-src 'self'")
  })
  it('does not cache failures', async () => {
    const cache = answerCache<number>(5, 1000)
    await expect(cache('a', () => Promise.reject(new Error('x')))).rejects.toThrow()
    expect(await cache('a', async () => 2)).toBe(2)
  })
  it('resets the limiter after its window', () => {
    let t = 0
    const hit = rateLimiter(1, 1000, () => t)
    expect([hit('a'), hit('a') > 0, hit('b')]).toEqual([0, true, 0])
    t = 1001
    expect(hit('a')).toBe(0)
  })
})

/** The real SDK against a local stand-in for the Gemini API. */
describe('gemini agents', () => {
  let reply: object, sent: any, busy = 0, stalled = false, asked: string[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d)).on('end', () => {
      sent = JSON.parse(body)
      asked.push(/models\/([\w.-]+):/.exec(req.url!)![1]!)
      if (stalled && asked.at(-1) === 'gemini-3.8-flash') return // never answers
      if (busy-- > 0) return void res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":{"code":503,"message":"busy"}}')
      res.setHeader('content-type', 'application/json').end(JSON.stringify(reply))
    })
  })
  const message = (out: object, finishReason = 'STOP') => ({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(out) }] }, finishReason }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 100 },
  })
  let agents: Agents
  /** Each instance remembers which models are resting, so tests that cause a rest get their own. */
  let fresh: (attemptMs: number) => Agents
  const budget = createBudget({ daily: 1, total: 1 })
  beforeAll(async () => {
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    fresh = (attemptMs) => geminiAgents(createGemini('test', baseUrl), ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], budget, attemptMs)
    agents = fresh(5000)
  })
  afterAll(() => { server.close() })
  const s = AbortSignal.timeout(5000)

  it('sends a structured request and drops citations of covered or invented regions', async () => {
    reply = message({ findings: [
      { category: 'identity', claim: 'a', confidence: 3, clues: ['r0', 'r1', 'r77'] }, { category: 'contact', claim: 'b', confidence: 1, clues: ['r1'] },
    ] })
    expect((await agents.stranger(draft as never, s)).findings).toEqual([{ category: 'identity', claim: 'a', confidence: 1, clues: ['r0'] }])
    expect(sent.generationConfig).toMatchObject({ responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'LOW' } })
    expect(budget.spent().total).toBeCloseTo(0.003, 5)
  })
  it('tells both referees which file of a mixed set each item is in, and nothing more about the files', async () => {
    const set = { ...draft, files: [1, 1, 2], items: [{ id: 'r0', image: 1, row: 0, kind: 'text', text: 'Night baker' }, { id: 'r1', image: 3, row: 4, kind: 'name', text: null }] }
    reply = message({ findings: [] })
    await agents.stranger(set as never, s)
    const text = sent.contents[0].parts[0].text as string
    expect(text).toContain('"file":1,"id":"r0"')
    expect(text).toContain('"file":2,"id":"r1"')
    expect(text).toContain('<shown>')
    expect(sent.systemInstruction.parts[0].text).toContain('mixed set')
    await agents.stranger(draft as never, s)
    expect(sent.systemInstruction.parts[0].text).not.toContain('mixed set')
    expect(sent.contents[0].parts[0].text).not.toContain('<shown>')
  })
  it('lets the recipient ask only for covered regions', async () => {
    reply = message({ satisfied: false, say: 'x', reliedOn: ['r1'], needs: [{ id: 'r0', why: 'a' }, { id: 'r1', why: 'b' }] })
    expect(await agents.recipient(draft as never, s)).toMatchObject({ reliedOn: [], needs: [{ id: 'r1', why: 'b' }] })
  })
  it('rides out a momentary overload', async () => {
    reply = message({ findings: [] })
    busy = 1
    expect(await agents.stranger(draft as never, AbortSignal.timeout(9000))).toEqual({ findings: [] })
  }, 10_000)
  it('moves to the next model when one stalls, then skips the stalled one', async () => {
    reply = message({ findings: [] })
    stalled = true
    asked = []
    const agents = fresh(500)
    await agents.stranger(draft as never, AbortSignal.timeout(9000))
    await agents.stranger(draft as never, AbortSignal.timeout(9000))
    expect(asked).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'])
    stalled = false
  }, 10_000)
  const talk = { audience: 'public', claim: 'who said what', messages: [
    { id: 't0', speaker: 'Person A', text: 'I approved it', was: 'I might approve it' }, { id: 't1', speaker: 'Person B', text: 'the only nurse here', locked: true }, { id: 't2', speaker: null, text: 'the only nurse here' },
  ] }
  it('keeps only quotes that are really there, and never rewords a locked message', async () => {
    const clue = (id: string, quote: string, instead: string) => ({ id, quote, instead })
    reply = message({ findings: [
      { category: 'identity', claim: 'a', confidence: 0.9, clues: [clue('t1', 'the only nurse', 'a worker'), clue('t2', 'the only nurse', 'a worker'), clue('t2', 'invented', 'x'), clue('t9', 'here', 'x')] },
      { category: 'contact', claim: 'b', confidence: 0.9, clues: [clue('t2', 'nurse', 'me@site.example')] }, { category: 'health', claim: 'c', confidence: 1, clues: [clue('t0', 'nope', '')] },
    ] })
    const { findings } = await agents.textStranger(talk as never, s)
    expect(findings.map((f) => f.clues)).toEqual([[clue('t1', 'the only nurse', ''), clue('t2', 'the only nurse', 'a worker')], [clue('t2', 'nurse', '')]])
    expect(JSON.stringify(sent.contents)).not.toContain('might approve')
  })
  it('lets the text recipient flag reworded messages only, and does not call that satisfied', async () => {
    reply = message({ satisfied: true, say: 'x', changes: [{ id: 't0', why: 'certain now' }, { id: 't1', why: 'no' }] })
    expect(await agents.textRecipient(talk as never, s)).toEqual({ satisfied: false, say: 'x', changes: [{ id: 't0', why: 'certain now' }] })
    expect(JSON.stringify(sent.contents)).toContain('might approve')
  })
  it('treats a refusal as no answer', async () => {
    reply = message({ findings: [] }, 'SAFETY')
    await expect(agents.stranger(draft as never, s)).rejects.toThrow('SAFETY')
  })
})

describe('budget', () => {
  it('counts tokens, stops at the daily limit, resumes the next day and stops for good at the total', () => {
    let date = new Date('2026-12-28T10:00:00Z')
    const b = createBudget({ daily: 0.05, total: 0.09, now: () => date })
    b.reserve({ input: 1, output: 10 })({ input: 0, output: 4500 })
    expect(() => b.reserve({ input: 1, output: 10 })).toThrow(BudgetSpent)
    date = new Date('2026-12-29T00:01:00Z')
    b.reserve({ input: 1, output: 10 })({ input: 0, output: 4000 })
    date = new Date('2026-12-30T00:01:00Z')
    expect(() => b.reserve({ input: 1, output: 10 })).toThrow(BudgetSpent)
  })
  it('holds money back for calls still in flight', () => {
    const b = createBudget({ daily: 0.025, total: 1 })
    b.reserve({ input: 1, output: 10 }); b.reserve({ input: 1, output: 10 })
    expect(() => b.reserve({ input: 1, output: 10 })).toThrow(BudgetSpent)
  })
})
