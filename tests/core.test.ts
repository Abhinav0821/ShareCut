import { describe, expect, it } from 'vitest'
import type { Draft, Finding } from '../shared/types.ts'
import { hasRawIdentifier } from '../shared/patterns.ts'
import { detect } from '../src/lib/detect.ts'
import { deviceEngine, type Engine } from '../src/lib/engine.ts'
import { firstPass, toDraft, type Region, type Word } from '../src/lib/model.ts'
import { negotiate } from '../src/lib/negotiate.ts'
import { layout } from '../src/lib/ocr.ts'
import { compareExport } from '../src/lib/render.ts'

/** Each string is a row; " | " marks a wide gap. */
export function screen(...rows: string[]) {
  const words: Word[] = rows.flatMap((row, r) => row.split(' | ').flatMap((part, p) => {
    let x = 40 + p * 500
    return part.split(' ').map((text) => {
      const box = { x, y: r * 50, w: text.length * 12, h: 24 }
      x += box.w + 8
      return { text, conf: 95, box }
    })
  }))
  return layout(words)
}
const kinds = (...rows: string[]) => detect(screen(...rows)).map((r) => [r.kind, r.text])
const ORDER = [
  'Harbour Noodle Co.', 'Elm Street branch', 'Order HNC-48213 | Delivered 8:42 PM', 'Total | $24.90',
  'Card charged | $24.90', 'Card charged | $24.90', 'Visa ending in 7716', 'Deliver to', 'Maya Fernandes',
  '48 Juniper Lane, Apt 3B', 'Portland, OR 97214', '(503) 555-0142', 'Note: leave at the blue gate',
]
const run = (regions: Region[], audience: 'support' | 'public', extra = {}) =>
  negotiate({ regions, audience, claim: 'I was charged twice', engine: deviceEngine, ...extra })
const textOf = (rs: Region[], ids: Iterable<string>) => [...ids].map((id) => rs.find((r) => r.id === id)!.text)

describe('detect', () => {
  it('labels the parts of an order', () => {
    const got = kinds(...ORDER)
    for (const want of [
      ['place', 'Elm Street branch'], ['order', 'HNC-48213'], ['time', '8:42 PM'], ['amount', '$24.90'], ['card', 'Visa ending in 7716'],
      ['name', 'Maya Fernandes'], ['address', '48 Juniper Lane, Apt 3B'], ['address', 'Portland, OR 97214'], ['phone', '(503) 555-0142'],
    ]) expect(got).toContainEqual(want)
  })
  it('puts every word in exactly one region', () => {
    const words = screen(...ORDER).flatMap((s) => s.words.map((w) => w.text)).sort()
    expect(detect(screen(...ORDER)).flatMap((r) => r.text.split(' ')).sort()).toEqual(words)
  })
  it.each([
    ['key: sk_live_9fQ2xT7bLm4Rz81K', 'secret'], ['file: /Users/noorhaddad/taxes/2026.pdf', 'username'], ['host: 10.24.8.117:8443', 'ip'],
    ['Mail noor@brightdesk.example now', 'email'], ['Pay 4242 4242 4242 4242 today', 'card'], ['Call +44 20 7946 0958 now', 'phone'],
    ['Name: Zubin Contractor', 'name'], ['Ref | 90318274455', 'order'], ['id 90318274455', 'account'],
  ])('%s → %s', (row, kind) => expect(kinds(row).map((k) => k[0])).toContain(kind))
  it('does not mistake dates, versions or prices for phone numbers', () => {
    expect(kinds('2026-12-18 14:07:33', 'Version 4.2.1', 'Total | 1,240.50').map((k) => k[0])).not.toContain('phone')
  })
})

describe('draft', () => {
  const regions = detect(screen(...ORDER))
  it('never contains covered text', () => {
    const sent = JSON.stringify(toDraft(regions, firstPass(regions, 'support'), 'support', 'x'))
    for (const s of ['Maya', 'Juniper', '97214', '555-0142', '7716']) expect(sent).not.toContain(s)
  })
  it('withholds the value of raw identifiers even when the user leaves them visible', () => {
    const r = detect(screen('Mail noor@brightdesk.example'))
    expect(hasRawIdentifier(JSON.stringify(toDraft(r, new Set(), 'public', 'x')))).toBe(false)
  })
})

describe('negotiate', () => {
  const regions = detect(screen(...ORDER))
  it('support: keeps both charges and the order number, removes the clues', async () => {
    const out = await run(regions, 'support')
    expect(out.verdict.satisfied).toBe(true)
    const covered = textOf(regions, out.hidden)
    expect(covered).toEqual(expect.arrayContaining(['Elm Street branch', '8:42 PM', 'Maya Fernandes']))
    expect(covered).not.toContain('HNC-48213')
    expect(covered).not.toContain('$24.90')
    expect(out.tradeoffs.map((t) => t.category)).toEqual(['account_takeover'])
  })
  it('public: the order number goes too and nothing is left to infer', async () => {
    const out = await run(regions, 'public')
    expect(textOf(regions, out.hidden)).toContain('HNC-48213')
    expect(out.verdict.satisfied).toBe(true)
    expect(out.tradeoffs).toEqual([])
  })
  it('objects when one charge is covered, even though the total still matches', async () => {
    const charge = regions.filter((r) => r.text === '$24.90').at(-1)!
    const hidden = new Set([...firstPass(regions, 'public'), charge.id])
    const v = await deviceEngine.judge(toDraft(regions, hidden, 'public', 'I was charged twice'))
    expect(v.satisfied).toBe(false)
    expect(v.needs.map((n) => n.id)).toEqual([charge.id])
  })
  it('respects regions the user locked', async () => {
    const place = regions.find((r) => r.kind === 'place')!
    expect((await run(regions, 'public', { locked: new Set([place.id]) })).hidden.has(place.id)).toBe(false)
  })

  const fake = (attack: (d: Draft) => Finding[], needs: string[] = []): Engine => ({
    name: 'gemini', attack: async (d) => attack(d),
    judge: async () => ({ satisfied: !needs.length, say: '', reliedOn: [], needs: needs.map((id) => ({ id, why: 'please' })) }),
  })
  it('never uncovers a guarded region for a referee; it asks the user', async () => {
    const phone = regions.find((r) => r.kind === 'phone')!
    const out = await run(regions, 'public', { engine: fake(() => [], [phone.id]) })
    expect(out.hidden.has(phone.id)).toBe(true)
    expect(out.requests).toEqual([{ id: phone.id, why: 'please' }])
  })
  it('covers only the clue that matters when a referee names a red herring', async () => {
    const [herring, real] = [regions.find((r) => r.text === 'Harbour Noodle Co.')!, regions.find((r) => r.kind === 'time')!]
    const out = await run(regions, 'public', {
      engine: fake((d) => d.items.find((i) => i.id === real.id)!.text ? [{ category: 'routine', claim: 'x', confidence: 0.9, clues: [herring.id, real.id] }] : []),
    })
    expect(out.hidden.has(real.id)).toBe(true)
    expect(out.hidden.has(herring.id)).toBe(false)
  })
  it('terminates when a referee never gives up, and ignores invented ids', async () => {
    const out = await run(regions, 'public', { engine: fake((d) => [
      { category: 'identity', claim: 'x', confidence: 1, clues: ['r999'] },
      { category: 'health', claim: 'y', confidence: 1, clues: d.items.filter((i) => i.text).map((i) => i.id).slice(0, 1) },
    ]) })
    expect(out.rounds.length).toBeLessThanOrEqual(4)
  })
})

describe('export check', () => {
  const segs = screen('Phone 5035550142', 'Paid 24.90')
  const regions = detect(segs)
  it('reports text that survived under a cover, and evidence that vanished', () => {
    const phone = regions.find((r) => r.text.includes('5035550142'))!
    expect(compareExport(segs, regions, new Set([phone.id]), []).leaked).toHaveLength(1)
    expect(compareExport([], regions, new Set([phone.id]), [regions.at(-1)!.id])).toMatchObject({ leaked: [], lost: [regions.at(-1)] })
  })
})
