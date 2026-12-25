import { describe, expect, it } from 'vitest'
import type { Audience } from '../shared/types.ts'
import { chatScreen, likelyBubbles, type Pixels } from '../src/lib/chatscreen.ts'
import { asMoney } from '../src/lib/claims.ts'
import { detect } from '../src/lib/detect.ts'
import { deviceEngine } from '../src/lib/engine.ts'
import { UNSURE_CURRENCY, firstPass, toDraft, type Box, type Region, type Word } from '../src/lib/model.ts'
import { addsUp, agreeOnSign, type Look } from '../src/lib/money.ts'
import { layout } from '../src/lib/ocr.ts'
import { compareExport } from '../src/lib/render.ts'
import { clearOf } from '../src/lib/screen.ts'
import { screen } from './core.test.ts'

const read = (...rows: string[]) => detect(screen(...rows))
const kindOf = (regions: Region[], text: string) => regions.find((r) => r.text.includes(text))?.kind
const cost = async (regions: Region[], hidden = new Set<string>(), audience: Audience = 'friends') => deviceEngine.judge(toDraft(regions, hidden, audience, 'what it cost'))

describe('contact details', () => {
  it.each(['987654XXXX', '98****3210', '98••••••10', '+91 98*** ***21', '98765 XXXXX', '98xxxxxx10'])('treats %s as a phone number', (n) => {
    const regions = read('Zubin Contractor', n)
    expect(['phone', 'card']).toContain(kindOf(regions, n))
    expect(kindOf(regions, 'Zubin')).toBe('name')
  })
  it('leaves sizes, quantities and prices alone', () => {
    for (const text of ['2 x Farmer pizza', 'Screen 1920x1080', 'Model 12XX', 'Rated 4.5', '$1,200.00'])
      expect(read(text).some((r) => r.kind === 'phone'), text).toBe(false)
  })
  it('does not take a heading above a number for a person', () => {
    for (const label of ['Customer Care', 'Phone Number', 'Help Desk']) expect(read(label, '98765 43210').some((r) => r.kind === 'name'), label).toBe(false)
  })
  it.each(['support', 'office', 'friends', 'work', 'public'] as const)('covers names first for %s', (audience) => {
    const regions = read('Zubin Contractor', '987654XXXX'), hidden = firstPass(regions, audience)
    expect(regions.every((r) => hidden.has(r.id))).toBe(true)
  })
})

describe('what it cost', () => {
  const bill = ['Item total | ₹1908.00', 'GST (govt. taxes) | ₹53.10', 'Delivery partner fee | ₹50.00', 'Grand total | ₹2011.10', 'Paid | ₹2076.09']
  it('prefers what was paid to any total', async () => expect((await cost(read(...bill))).say).toBe('The amount paid is ₹2,076.09.'))
  it('then a grand total, and never an item total before it', async () => {
    expect((await cost(read(...bill.slice(0, 4)))).say).toContain('₹2,011.10')
    expect((await cost(read(...bill.slice(0, 3), 'Payment pending | ₹2011.10', 'Total | ₹2011.10'))).say).toContain('₹2,011.10')
  })
  it('does not fall back to an item when the amount paid is covered', async () => {
    const regions = read(...bill), paid = regions.find((r) => r.text === '₹2076.09')!
    expect(await cost(regions, new Set([paid.id]))).toMatchObject({ satisfied: false, needs: [{ id: paid.id }] })
  })
  it('uses the total when a cost was paid in parts', async () =>
    expect((await cost(read('Paid by card | ₹500.00', 'Paid by wallet | ₹1576.09', 'Grand total | ₹2076.09'))).say).toContain('₹2,076.09'))
  it('says so when the currency could not be read', async () => {
    const regions = read('Item total | 1908.00', 'Paid | 2076.09').map((r) => (r.kind === 'amount' ? { ...r, doubt: 'currency' as const } : r))
    expect((await cost(regions)).say).toBe('The amount paid is 2,076.09 · Check currency')
  })
  it('groups digits as the currency does', () => {
    expect(['₹107600.50', '$107600.50', '$2,076.09', '₹239', `2076.09 ${UNSURE_CURRENCY}`].map(asMoney)).toEqual(['₹1,07,600.50', '$107,600.50', '$2,076.09', '₹239', '2,076.09 · Check currency'])
  })
})

describe('currency signs', () => {
  const box = { x: 0, y: 0, w: 10, h: 10 }
  const look = (sign: Look['sign'], sure: boolean, readAs = '', conf = 90): Look => {
    const word: Word = { text: '1', conf, box }
    return { from: word, word, minus: '', digits: '1', read: readAs, sign, sure, hasSign: true, like: 0.6 }
  }
  it('lets clear signs settle the unclear ones', () => expect(agreeOnSign([look('₹', true), look('₹', true), look('¥', false, '¥')])).toBe('₹'))
  it('stays open when signs disagree, or when only a yen sign was read', () => {
    expect(agreeOnSign([look('₹', true), look('$', true)])).toBeUndefined()
    expect(agreeOnSign([look('¥', false, '¥'), look('¥', false, '¥')])).toBeUndefined()
    expect(agreeOnSign([look('$', false, '$', 35)])).toBeUndefined()
  })
  it('checks a bill by adding it up', () => {
    const v = (...n: number[]) => n.map((value) => ({ value: Math.abs(value), less: value < 0 }))
    expect(addsUp(v(1239, 669, 1908, 53.1, 50, 50, 14.99, 2076.09), 7)).toBe(true)
    expect(addsUp(v(100, -20, 80), 2)).toBe(true)
    expect(addsUp(v(100, 20, 2076.09), 2)).toBe(false)
  })
})

/** Paints flat boxes on artwork made of small bits. */
function painted(width: number, height: number, boxes: [Box, number][], art = true): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const inside = boxes.findLast(([b]) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h)
    const v = inside ? inside[1] : art ? ((x >> 2) * 73 + (y >> 2) * 151) % 200 : 90
    data.set([v, v, v, 255], (y * width + x) * 4)
  }
  return { width, height, data }
}
const at = (text: string, x: number, y: number): Word => ({ text, conf: 95, box: { x, y, w: text.length * 12, h: 20 } })

describe('chat layout', () => {
  const messages: Box[] = [{ x: 30, y: 200, w: 300, h: 70 }, { x: 420, y: 290, w: 350, h: 70 }, { x: 30, y: 380, w: 120, h: 70 }, { x: 420, y: 700, w: 350, h: 70 }]
  const words = [at('9:41', 40, 20), at('Zubin', 200, 90), at('8:18PM', 230, 240), at('8:18PM', 660, 330), at('8:19PM', 70, 420)]
  const px = painted(800, 1000, [[{ x: 0, y: 0, w: 800, h: 160 }, 250], [{ x: 100, y: 70, w: 60, h: 60 }, 60], ...messages.map((b): [Box, number] => [b, 240])])
  it('finds the messages, the contact and the artwork', () => {
    const got = chatScreen(px, layout(words))!
    expect(got.bubbles).toHaveLength(4)
    expect(got.artwork).toBe(true)
    // The cover for the contact takes in the picture beside the name.
    expect(got.header!.x).toBeLessThanOrEqual(100)
    expect(got.header!.y + got.header!.h).toBeGreaterThan(110)
    expect(got.header!.y + got.header!.h).toBeLessThan(200)
  })
  it('notices a contact area whose name could not be read', () => {
    const got = chatScreen(px, layout(words.filter((w) => w.text !== 'Zubin')))!
    expect(got.header).toBeUndefined()
    expect(got.unreadHeader).toBeDefined()
  })
  it('finds shapes worth reading when artwork hid the times', () => {
    expect(chatScreen(px, layout(words.slice(0, 2)))).toBeUndefined()
    expect(likelyBubbles(px)).toHaveLength(4)
  })
  it('does not take a page of cards for a chat', () => {
    const cards = painted(800, 1000, [0, 1, 2].map((i) => [{ x: 30, y: 100 + i * 200, w: 740, h: 150 }, 240]), false)
    expect(chatScreen(cards, layout([at('8:18PM', 100, 150), at('8:19PM', 100, 350)]))).toBeUndefined()
  })
  it('pulls a picture back from the words beside it, but only by its margin', () => {
    const photo = { x: 0, y: 0, w: 200, h: 200 }
    expect(clearOf(photo, [{ x: 20, y: 185, w: 80, h: 30 }], 30).h).toBe(184)
    expect(clearOf(photo, [{ x: 20, y: 100, w: 80, h: 30 }], 30)).toEqual(photo)
  })
  it('never covers the artwork by itself, and tells no reviewer about it', () => {
    const wall: Region = { id: 'p0', kind: 'picture', text: 'background', row: 4000, box: { x: 0, y: 0, w: 1, h: 1 }, around: [] }
    expect(firstPass([wall], 'public').size).toBe(0)
    expect(toDraft([wall], new Set(), 'public', 'what was said').items).toEqual([])
  })
})

describe('second look at the finished copy', () => {
  it('reports contact details that the first reading took for something else', () => {
    const seen = screen('Total | $24.90', '(503) 555-0142'), regions = read('Total | $24.90')
    expect(compareExport(seen, regions, new Set(), []).missed.map((r) => r.kind)).toEqual(['phone'])
    const all = read('Total | $24.90', '(503) 555-0142')
    expect(compareExport(seen, all, new Set(), []).missed).toEqual([])
  })
  it('compares an amount by its digits, because the reader does not know every sign', () => {
    const regions = read('Paid | ₹2076.09'), id = regions.find((r) => r.kind === 'amount')!.id
    expect(compareExport(screen('Paid | ¥2076.09'), regions, new Set(), [id]).lost).toEqual([])
    expect(compareExport(screen('Paid | ₹2076.90'), regions, new Set(), [id]).lost).toHaveLength(1)
  })
})
