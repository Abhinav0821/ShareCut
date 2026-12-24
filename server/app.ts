import { createHash } from 'node:crypto'
import { ApiError } from '@google/genai'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { hasRawIdentifier } from '../shared/patterns.ts'
import { DraftSchema } from '../shared/schema.ts'
import type { Draft } from '../shared/types.ts'
import { NoAnswer, type Agents } from './agents.ts'
import { BudgetSpent } from './budget.ts'
import { answerCache, rateLimiter } from './limits.ts'

// connect-src 'self' is what makes "your screenshot stays here" checkable: the page cannot call anyone else.
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "font-src 'self' data:", "connect-src 'self' data:", "manifest-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

export function createApp(agents: Agents | null, opts: { ip?: (c: Context) => string; perMinute?: number; timeoutMs?: number } = {}) {
  const app = new Hono()
  const limit = rateLimiter(opts.perMinute ?? 60, 60_000)
  const cache = answerCache<unknown>(300, 10 * 60_000)

  app.use(compress())
  app.use(async (c, next) => {
    await next()
    c.header('Content-Security-Policy', CSP)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Permissions-Policy', 'geolocation=(), microphone=()')
  })
  app.use('/api/*', async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })

  app.get('/api/health', (c) => c.json({ ok: true, gemini: agents !== null }))

  const referee = (role: 'stranger' | 'recipient') => async (c: Context) => {
    if (!agents) return c.json({ error: 'The Gemini referees are not set up on this server.' }, 503)
    const wait = limit(opts.ip?.(c) ?? 'local')
    if (wait) { c.header('Retry-After', String(wait)); return c.json({ error: `Too many checks at once. Try again in ${wait} seconds.` }, 429) }
    const parsed = DraftSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'That request was not a valid draft.' }, 400)
    const draft: Draft = parsed.data
    // Second lock: refuse raw identifiers even if a client bug lets one through. Nothing is logged.
    if (hasRawIdentifier(draft.claim) || draft.items.some((i) => i.text && hasRawIdentifier(i.text)))
      return c.json({ error: 'Blocked: the draft still contained an email, card number or key.' }, 422)

    const key = createHash('sha256').update(role + JSON.stringify(draft)).digest('base64')
    try {
      const signal = AbortSignal.timeout(opts.timeoutMs ?? 60_000)
      return c.json(await cache(key, () => agents[role](draft, signal)) as object)
    } catch (e) {
      console.error(role, e instanceof Error ? e.name : 'error', e instanceof ApiError ? e.status : e instanceof NoAnswer ? e.message : '')
      if (e instanceof BudgetSpent) return c.json({ error: 'Gemini has used up its budget for now. The rules on this device still work.' }, 503)
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return c.json({ error: 'The server’s Gemini key was rejected.' }, 502)
      if (e instanceof ApiError && (e.status === 429 || e.status === 503)) return c.json({ error: 'Gemini is busy right now. Try again shortly.' }, 503)
      if (e instanceof NoAnswer) return c.json({ error: 'Gemini did not return a usable answer.' }, 502)
      return c.json({ error: 'The Gemini referees could not answer.' }, 502)
    }
  }
  const small = bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'That screenshot has too much text.' }, 413) })
  app.post('/api/stranger', small, referee('stranger'))
  app.post('/api/recipient', small, referee('recipient'))
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404))
  return app
}
