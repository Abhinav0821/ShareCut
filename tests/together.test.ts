import { afterEach, describe, expect, it, vi } from 'vitest'
import { deviceEngine, approvedEngine, geminiEngine } from '../src/lib/engine.ts'
import { guessClaim } from '../src/lib/claims.ts'
import { firstPass, toDraft, type Region } from '../src/lib/model.ts'
import { negotiate, suggestCovers } from '../src/lib/negotiate.ts'
import type { DraftItem } from '../shared/types.ts'
import { acrossImages, joinRegions, linkedFindings, sourceOf } from '../src/lib/together.ts'
import { compareExport } from '../src/lib/render.ts'
import { effective } from '../src/ui/useShareCut.ts'

const row = (row: number, kind: Region['kind'], text: string): Region =>
  ({ row, kind, text, id: 'r' + row + (kind === 'time' ? '1' : '0'), box: { x: 0, y: row * 40, w: 200, h: 25 } })

const announcement = [
  row(0, 'text', 'The meeting moved to'), row(0, 'time', '7:30 PM'),
  row(1, 'text', 'I am the only one opening up'),
]
const roster = [
  row(0, 'text', 'Opening shift'), row(0, 'time', '19:30'),
  { ...row(0, 'text', 'Badge: Blue Fox'), id: 'r02' },
  row(1, 'phone', '555-123-4567'),
]
const pair = joinRegions(announcement, roster)
const review = (regions: Region[], opts = {}) => negotiate({
  regions, audience: 'public', claim: 'the meeting time changed', engine: deviceEngine, ...opts,
})

describe('ShareCut Together', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('explains a link once when both engines find it, and keeps links only the model sees', async () => {
    const draft = toDraft(pair, new Set(['s3']), 'public', 'the meeting time changed')
    const answer = (findings: object[]) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ findings }), { headers: { 'content-type': 'application/json' } }))
    const [rule] = await deviceEngine.attack(draft)
    const model = { category: 'identity', confidence: 0.9, claim: 'Their badge is Blue Fox.', clues: rule!.clues }
    answer([model])
    expect((await geminiEngine.attack(draft)).map((f) => f.claim)).toEqual([rule!.claim])
    const other = { ...model, category: 'home', claim: 'They live nearby.' }
    answer([other])
    expect((await geminiEngine.attack(draft)).map((f) => f.claim)).toEqual([other.claim, rule!.claim])
  })

  it('keeps coordinates local but assigns distinct IDs and rows', () => {
    expect(new Set(pair.map((r) => r.id)).size).toBe(pair.length)
    expect(pair[3]!.box).toEqual(roster[0]!.box)
    expect(pair[3]!.row).toBeGreaterThan(announcement[2]!.row)
    expect(sourceOf(pair[3]!)).toBe(2)
  })

  it('finds a link only when both images are present and verifies a reversible fix', async () => {
    expect((await review(announcement)).tradeoffs).toEqual([])
    expect((await review(roster)).tradeoffs).toEqual([])
    const result = await review(pair)
    const link = result.tradeoffs[0]!
    expect(acrossImages(link, pair)).toBe(true)
    expect(result.verdict.satisfied).toBe(true)
    expect(link.suggested).toBeDefined()
    expect(result.verdict.reliedOn).not.toContain(link.suggested)
    const fixed = await review(pair, { start: new Set([...result.hidden, link.suggested!]), locked: new Set([link.suggested!]) })
    expect(fixed.tradeoffs).toEqual([])
    expect(fixed.verdict.satisfied).toBe(true)
    expect(fixed.hidden.has(link.suggested!)).toBe(true)
    expect(fixed.hidden.has('s3')).toBe(true)
  })

  it.each([
    ['different time', [roster[0]!, row(0, 'time', '7:30 AM'), roster[2]!]],
    ['different duty', [row(0, 'text', 'Closing shift'), ...roster.slice(1)]],
    ['missing badge', roster.slice(0, 2)],
    ['ambiguous assignment', [...roster, row(2, 'text', 'Opening shift'), row(2, 'time', '19:30')]],
  ] as const)('does not identify a speaker with %s', async (_, second) => {
    const regions = joinRegions(announcement, [...second])
    expect((await review(regions)).tradeoffs).toEqual([])
  })

  it('handles a missing first-person pronoun and reversed image order', async () => {
    const reversed = joinRegions(roster, [...announcement.slice(0, 2), row(1, 'text', 'am the only one opening up')])
    const result = await review(reversed)
    expect(result.tradeoffs[0]?.suggested).toBe('s2')
  })

  it('ignores coincident shift times on different dates', async () => {
    const dated = joinRegions([...announcement, row(2, 'date', '2026-12-24')], [...roster, row(2, 'date', '2026-12-25')])
    expect((await review(dated)).tradeoffs).toEqual([])
  })

  it('flags a covered value that appears again in another screenshot', () => {
    const phone = pair.at(-1)!
    const repeated = { row: 0, box: phone.box, words: [{ text: phone.text, conf: 99, box: phone.box }] }
    const check = compareExport([repeated], announcement, new Set([phone.id]), [], pair)
    expect(check.leaked).toEqual([phone])
  })

  it('stops a shared reference from being treated as anonymous', async () => {
    const refs = joinRegions([row(0, 'order', 'HNC-48213')], [row(0, 'order', 'HNC-48213')])
    const result = await review(refs, { start: new Set(), locked: new Set(refs.map((region) => region.id)) })
    expect(result.tradeoffs.some((f) => acrossImages(f, refs))).toBe(true)
  })

  it('does not suggest covering pinned evidence or user-locked clues', async () => {
    const evidence = new Set(announcement.map((r) => r.id))
    const locked = new Set(pair.map((r) => r.id))
    const result = await review(pair, { locked, evidence })
    expect(result.tradeoffs[0]?.suggested).toBeUndefined()
    expect(result.verdict.satisfied).toBe(true)
  })

  it('does not take one payment shown in two screenshots for a double charge', async () => {
    const paid = [row(0, 'text', 'Paid'), row(0, 'amount', '$12.00')]
    const statement = [row(0, 'text', 'Card charged'), row(0, 'amount', '$12.00')]
    const twice = [...statement, { ...row(1, 'text', 'Card charged'), id: 'r8' }, { ...row(1, 'amount', '$12.00'), id: 'r9' }]
    const judge = (items: Region[]) => deviceEngine.judge(toDraft(joinRegions(paid, items), new Set(), 'public', 'I was charged twice'))
    const once = await judge(statement)
    expect(once.satisfied).toBe(false)
    expect(once.say).toMatch(/one payment seen twice/)
    expect(guessClaim(joinRegions(paid, statement))).not.toBe('double')
    expect((await judge(twice)).satisfied).toBe(true)
  })

  it.each([
    ['a sentence that ends after the time', '7:30.', '7:30'],
    ['a time without am or pm', '7:30', '7:30 PM'],
    ['12-hour against 24-hour time', '7:30', '19:30'],
  ])('links the shift despite %s', async (_, said, listed) => {
    const regions = joinRegions(
      [announcement[0]!, row(0, 'time', said), row(1, 'text', 'I’ll be the only one opening up')],
      [roster[0]!, row(0, 'time', listed), roster[2]!])
    expect((await review(regions)).tradeoffs[0]?.suggested).toBe('r10')
  })

  it('finds the roster from its title and ignores chat timestamps', async () => {
    const chat = [...announcement, row(2, 'time', '6:02 PM')]
    const titled = [row(0, 'text', 'Film club rota'), row(1, 'text', 'Opening'), row(1, 'time', '7:30 PM'), { ...row(1, 'text', 'Badge: Blue Fox'), id: 'r02' }]
    expect((await review(joinRegions(chat, titled))).tradeoffs[0]?.suggested).toBe('r10')
  })

  it('recognises one date written two ways, and never lets an unclear date hide a link', async () => {
    const dated = (a: string, b: string) => review(joinRegions([...announcement, row(2, 'date', a)], [...roster, row(2, 'date', b)]))
    expect((await dated('24 Dec', 'Thu, Dec 24, 2026')).tradeoffs).toHaveLength(1)
    expect((await dated('03/04/2026', '4 March')).tradeoffs).toHaveLength(1)
    expect((await dated('24 Dec 2025', '2026-12-24')).tradeoffs).toEqual([])
    expect((await dated('24 Dec', '2026-12-25')).tradeoffs).toEqual([])
  })

  it('reads the new time from a change notice', async () => {
    const judge = (items: Region[], hide: string[] = []) => deviceEngine.judge(toDraft(items, new Set(hide), 'public', 'the meeting time changed'))
    const fromTo = [row(0, 'text', 'The meeting moved from'), row(0, 'time', '6:00 PM'), { ...row(0, 'text', 'to'), id: 'r02' }, { ...row(0, 'time', '7:30 PM'), id: 'r03' }]
    const hidden = await judge(fromTo, ['r03'])
    expect(hidden.satisfied).toBe(false)
    expect(hidden.needs.map((n) => n.id)).toEqual(['r03'])
    expect((await judge([row(0, 'text', 'The meeting might be moved to'), row(0, 'time', '7:30 PM')])).satisfied).toBe(false)
    expect((await judge(fromTo)).say).toContain('7:30 PM')
    expect((await judge([row(0, 'text', 'The meeting has not moved'), row(0, 'time', '6:00 PM')])).satisfied).toBe(false)
    expect((await judge([row(0, 'text', 'Don’t forget the meeting moved to'), row(0, 'time', '6:00 PM')])).satisfied).toBe(true)
    expect((await judge(announcement, ['r01'])).needs.map((n) => n.id)).toEqual(['r01'])
  })

  it('needs dates to compare a promise and a delivery from different screenshots', async () => {
    const a = [row(0, 'text', 'Promised by'), row(0, 'time', '5:00 PM')], b = [row(0, 'text', 'Delivered at'), row(0, 'time', '7:30 PM')]
    const judge = (r: Region[]) => deviceEngine.judge(toDraft(r, new Set(), 'public', 'it arrived late'))
    const dated = (left: string, right: string) => judge(joinRegions([...a, row(1, 'date', left)], [...b, row(1, 'date', right)]))
    expect((await dated('24 Dec 2025', '2026-12-24')).satisfied).toBe(false)
    expect((await dated('03/04/2026', '03/04/2026')).satisfied).toBe(false)
    expect((await dated('24/12/2026', 'Dec 24, 2026')).satisfied).toBe(true)
    expect((await judge(joinRegions(a, b))).satisfied).toBe(false)
    expect((await judge(joinRegions([...a, row(1, 'date', '24 Dec')], [...b, row(1, 'date', '2026-12-24')]))).satisfied).toBe(true)
  })

  it('offers a cover for a repeated reference even though each copy is a clue of its own', async () => {
    const refs = joinRegions([row(0, 'order', 'HNC-48213')], [row(0, 'order', 'HNC-48213')])
    const found = (await deviceEngine.attack(toDraft(refs, new Set(), 'public', 'what was said')))
    const proposed = await suggestCovers(found, refs, new Set(['r00']), new Set(), async (mask) => deviceEngine.attack(toDraft(refs, mask, 'public', 'what was said')))
    expect(proposed.find((f) => acrossImages(f, refs))?.suggested).toBe('s0')
  })

  it('keeps the finished review when a suggestion probe fails', async () => {
    let calls = 0
    const flaky = { ...deviceEngine, attack: async (d: Parameters<typeof deviceEngine.attack>[0]) => { if (calls++) throw new Error('busy'); return deviceEngine.attack(d) } }
    const result = await review(pair, { engine: flaky, start: firstPass(pair, 'public') })
    expect(result.tradeoffs).toHaveLength(1)
    expect(result.tradeoffs[0]!.suggested).toBeUndefined()
  })

  it('isolates manual covers, keeps private words out of Gemini and rejects source changes', () => {
    const manual: Region = { ...row(0, 'manual', ''), id: 'm0', image: 2 }
    const regions = [...pair, manual]
    const mask = effective({ regions, hidden: new Set([...firstPass(pair, 'public'), manual.id]) })
    expect(mask.has('s0')).toBe(true)
    expect(mask.has('r00')).toBe(false)
    const draft = toDraft(regions, mask, 'public', 'the meeting time changed')
    expect(JSON.stringify(draft)).not.toContain('555-123')
    const engine = approvedEngine(draft)
    expect(() => engine.attack({ ...draft, items: draft.items.map((i) => ({ ...i, image: 1 })) })).toThrow(/Review/)
    expect(() => engine.attack(toDraft(regions, new Set(), 'public', draft.claim))).toThrow(/Review/)
  })
})

describe('two chats about the same thing', () => {
  const chat = (image: number, ...lines: string[]): DraftItem[] => lines.map((text, i) => ({ id: `c${image}${i}`, image, row: image * 100 + i, kind: 'text', text }))
  it('are linked by several unusual words', () => {
    const [link] = linkedFindings([...chat(1, 'the thermodynamics elective', 'is it CHE214'), ...chat(2, 'CHE214 is easier', 'thermodynamics was hard')])
    expect(link?.claim).toContain('CHE214'.toLowerCase())
    expect(link?.clues).toHaveLength(4)
  })
  it('are not linked by everyday words', () =>
    expect(linkedFindings([...chat(1, 'are you coming to dinner tomorrow', 'sorry running late'), ...chat(2, 'dinner was great', 'sorry about tomorrow')])).toEqual([]))
})
