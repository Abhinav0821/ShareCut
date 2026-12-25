import { describe, expect, it } from 'vitest'
import type { Audience } from '../shared/types.ts'
import { chatScreen, likelyBubbles, type Pixels } from '../src/lib/chatscreen.ts'
import { asMoney, leftOut } from '../src/lib/claims.ts'
import { detect } from '../src/lib/detect.ts'
import { deviceEngine } from '../src/lib/engine.ts'
import { UNSURE_CURRENCY, firstPass, toDraft, type Box, type Region, type Word } from '../src/lib/model.ts'
import { sameWallpaper, lookOf } from '../src/lib/wallpaper.ts'
import { addsUp, agreeOnSign, billEdges, type Look } from '../src/lib/money.ts'
import { layout } from '../src/lib/ocr.ts'
import { compareExport, outsideCorners, pad } from '../src/lib/render.ts'
import { chatContacts, clearOf } from '../src/lib/screen.ts'
import { screen } from './core.test.ts'

const read = (...rows: string[]) => detect(screen(...rows))
const kindOf = (regions: Region[], text: string) => regions.find((r) => r.text.includes(text))?.kind
const cost = async (regions: Region[], hidden = new Set<string>(), audience: Audience = 'friends') => deviceEngine.judge(toDraft(regions, hidden, audience, 'what it cost'))

describe('contact details', () => {
  it('protects payment addresses without a domain suffix', () => {
    const regions = read('payuser@okaxis', 'example@upi')
    expect(regions.map((r) => r.kind)).toEqual(['account', 'account'])
    expect(firstPass(regions, 'public').size).toBe(2)
    expect(JSON.stringify(toDraft(regions, new Set(), 'public', 'what was said'))).not.toContain('@')
  })
  it('protects the location below a delivery status and short order references', () => {
    const regions = read('Delivered', 'A-14, Pine Court, Sector 3, Hillview...', 'Order #12')
    expect(kindOf(regions, 'Pine Court')).toBe('address')
    expect(kindOf(regions, '#12')).toBe('order')
    expect(kindOf(read('Delivered', '12 Dec 2026, 9:30 PM'), '12 Dec')).toBe('date')
  })
  it('asks about a lowercase name in conversation and withholds it by default', () => {
    const regions = detect(chatContacts(screen('but with samreen', 'with friends', 'with the team')))
    const suspect = regions.find((r) => r.text === 'samreen')!
    expect(suspect).toMatchObject({ kind: 'name', doubt: 'contact' })
    expect(regions.filter((r) => r.doubt)).toHaveLength(1)
    expect(JSON.stringify(toDraft(regions, firstPass(regions, 'friends'), 'friends', 'what was said'))).not.toContain('samreen')
  })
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

describe('a payment that did not happen', () => {
  const ask = async (claim: string, ...rows: string[]) => deviceEngine.judge(toDraft(read(...rows), new Set(), 'public', claim))
  it.each([
    [['Paid to Cafe | ₹200.00', 'Status | Failed'], 'didn’t go through'],
    [['Transaction failed', 'Paid to Cafe | ₹200.00'], 'didn’t go through'],
    [['Payment of | ₹200.00', 'Payment not successful'], 'didn’t go through'],
    [["Payment didn't go through | ₹200.00"], 'didn’t go through'],
    [['Not yet paid | ₹200.00'], 'isn’t complete yet'],
    [['Payment processing | ₹200.00'], 'isn’t complete yet'],
    [['Payment on hold | ₹200.00'], 'isn’t complete yet'],
    [['Awaiting payment | ₹200.00'], 'isn’t complete yet'],
    [['Paid to Cafe | ₹200.00', 'Refunded on 12 Dec 2026'], 'was refunded'],
    [['Paid | ₹200.00', 'Refund | ₹200.00'], 'was refunded'],
  ])('%j is no proof', async (rows, why) => {
    for (const claim of ['I made a payment', 'what it cost']) expect(await ask(claim, ...rows)).toMatchObject({ satisfied: false, say: expect.stringContaining(why) })
  })
  it.each([
    [['Paid to Cafe | ₹200.00', 'Completed']],
    [['Paid to Cafe | ₹200.00', 'Payment initiated 9:01 PM', 'Payment successful']],
    [['Paid | ₹200.00', 'If your payment failed, contact support']],
    [['Paid | ₹200.00', 'Delivery failed']],
    [['Paid | ₹200.00', 'Refund | ₹20.00']],
    [['Payment processing fee | ₹5.00', 'Paid | ₹200.00']],
  ])('%j still is', async (rows) => expect((await ask('I made a payment', ...rows)).satisfied).toBe(true))
  it('reads a bill that is marked as paid on another line', async () => {
    expect(await ask('I made a payment', 'Bill total | ₹530', 'Payment', 'Paid via UPI')).toMatchObject({ satisfied: true, say: 'This bill is marked as paid: ₹530.' })
    expect((await ask('I made a payment', 'Bill total | ₹530', 'Paid via UPI', 'Transaction failed')).satisfied).toBe(false)
    expect((await ask('I made a payment', 'Bill total | ₹530', 'Payment mode: UPI')).satisfied).toBe(false)
  })
  it('belongs to the payment above it in a list', async () =>
    expect((await ask('I made a payment', 'Paid to Cafe | ₹200.00', 'Failed', 'Paid to Shop | ₹300.00')).say).toBe('I can read the payment of ₹300.00.'))
  it('counts a failed attempt as no second charge', async () =>
    expect((await ask('I was charged twice', 'Payment to Cafe | ₹200.00', 'Failed', 'Payment to Cafe | ₹200.00', 'Successful')).satisfied).toBe(false))
  it('says so when the copy covers the status', async () => {
    const regions = read('Paid to Cafe | ₹200.00', 'Transaction failed'), draft = (hidden: Set<string>) => toDraft(regions, hidden, 'public', 'I made a payment')
    const copy = draft(new Set(regions.filter((r) => /failed/.test(r.text)).map((r) => r.id))), { satisfied, reliedOn } = await deviceEngine.judge(copy)
    expect(satisfied).toBe(true)
    expect(leftOut(draft(new Set()), copy, reliedOn)).toContain('didn’t go through')
    expect(leftOut(draft(new Set()), draft(new Set()), reliedOn)).toBeUndefined()
  })
})

describe('everyday words', () => {
  it('never takes them for names or order numbers', () => {
    const chat = detect(chatContacts(screen('call back later', 'meet there at 5', 'ask about the fee', 'with pizza', 'tell mom', 'call karo')))
    expect(chat.filter((r) => r.kind === 'name')).toEqual([])
    expect(read('#travel', '#fitness goals', 'mid-2024 plan', 'covid-2019 rules').filter((r) => r.kind === 'order')).toEqual([])
    expect(kindOf(read('SC-48213'), 'SC')).toBe('order')
  })
  it('covers the whole of a flat address in a sentence', () => {
    expect(read('The address is Flat 12, Rose Court').find((r) => r.kind === 'address')?.text).toBe('Flat 12, Rose Court')
    expect(read('Come to B-204 Palm Heights today').find((r) => r.kind === 'address')?.text).toBe('B-204 Palm Heights')
  })
  it('follows a name through the whole chat', () => {
    const names = (title: string, ...rows: string[]) => detect(chatContacts(screen(...rows), title)).filter((r) => r.kind === 'name').map((r) => r.text)
    expect(names('Zubin Contractor', 'zubin come fast', 'the contractor is here')).toEqual(['zubin'])
    expect(names('Weekend meetup', 'the meetup moved')).toEqual([])
    expect(names('', 'spoke to zubeen', 'zubeen loved it', 'Zubeen!')).toEqual(['zubeen', 'zubeen', 'Zubeen!'])
    expect(names('', 'zubeen is coming')).toEqual(['zubeen'])
    expect(names('', 'me and zubeen')).toEqual(['zubeen'])
    expect(names('', 'zubeen ko bol do')).toEqual(['zubeen'])
    expect(names('', 'usko bol do', 'order from Swiggy', 'call Uber', 'thermodynamics is hard', 'mummy ne bola', 'dinner is late')).toEqual([])
  })
  it.each(['priya said yes', 'spoke to zubeen', 'from arjun', 'hi zubeen'])('finds the name in "%s"', (line) =>
    expect(detect(chatContacts(screen(line))).filter((r) => r.kind === 'name' && r.doubt === 'contact')).toHaveLength(1))
})

describe('the picture behind two chats', () => {
  const paper = (seed: number, soft = false) => {
    const width = 480, height = 960, data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const v = soft ? 225 + ((x + y) % 7 ? 0 : 20) : 128 + 90 * Math.sin((x + seed * 71) / (31 + seed * 9)) * Math.cos((y - seed * 53) / (47 + seed * 13))
      data.set([v, v * 0.8, 255 - v, 255], (y * width + x) * 4)
    }
    return { width, height, data }
  }
  const at = (y: number) => [{ x: 40, y, w: 300, h: 120 }]
  it('is noticed under different messages', () => expect(sameWallpaper(lookOf(paper(1), at(100)), lookOf(paper(1), at(500)))).toBe(true))
  it('is not the same as another one', () => expect(sameWallpaper(lookOf(paper(1), at(100)), lookOf(paper(2), at(100)))).toBe(false))
  it('does not count if every phone has it', () => expect(sameWallpaper(lookOf(paper(1, true), at(100)), lookOf(paper(1, true), at(500)))).toBe(false))
})

describe('what it cost', () => {
  it.each(['Not paid', 'Payment refunded', 'Payment pending', 'Payment failed', 'Payment reversed', 'Payment cancelled'])('rejects %s as payment evidence', async (label) => {
    const regions = read(label + ' | ₹200.00')
    const result = await deviceEngine.judge(toDraft(regions, new Set(), 'public', 'I made a payment'))
    expect(result.satisfied).toBe(false)
  })
  it('locates whole-number bill columns without treating quantities as prices', () => {
    expect(billEdges(screen('Item total | 512', 'Handling charge | +%9', 'Bill total | 530'))).toHaveLength(3)
    expect(billEdges(screen('8 credits', '2 items', '12:30 PM'))).toEqual([])
  })
  it('asks which bill matters when different files each show a total', async () => {
    const regions = read('Bill total | ₹530', 'Grand total | ₹618.40').map((r) => ({ ...r, image: r.row + 1 }))
    expect((await cost(regions)).satisfied).toBe(false)
    const chosen = regions.find((r) => r.text === '₹530')!
    const result = await deviceEngine.judge(toDraft(regions, new Set(), 'public', 'what it cost', new Set([chosen.id])))
    expect(result.say).toContain('₹530')
  })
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
  it('keeps the drawn contact cover off the clock and the first message', () => {
    const drawn = (b: Box) => pad({ id: '', kind: 'name', text: '', row: 0, box: b })
    // A picture beside the name read as one very tall word.
    const tall = words.map((w) => (w.text === 'Zubin' ? { ...w, box: { ...w.box, y: 80, h: 84 } } : w))
    const cover = drawn(chatScreen(px, layout(tall))!.header!)
    expect(cover.y + cover.h).toBeLessThanOrEqual(212)
    expect(cover.y).toBeLessThanOrEqual(70)
    expect(cover.y + cover.h).toBeGreaterThanOrEqual(164)
    const unread = drawn(chatScreen(px, layout(words.filter((w) => w.text !== 'Zubin')))!.unreadHeader!)
    expect(unread.y).toBeGreaterThanOrEqual(40)
    expect(unread.y + unread.h).toBeLessThanOrEqual(212.1)
    // A message scrolled up behind the bar does not leave the lower part of the picture open.
    const raised = messages.map((b, i): [Box, number] => [i ? b : { ...b, y: 165, h: 105 }, 240])
    const under = painted(800, 1000, [[{ x: 0, y: 0, w: 800, h: 160 }, 250], [{ x: 100, y: 70, w: 60, h: 60 }, 60], ...raised])
    const low = drawn(chatScreen(under, layout(words.filter((w) => w.text !== 'Zubin')))!.unreadHeader!)
    expect(low.y + low.h).toBeGreaterThan(205)
  })
  it('finds the artwork in the round corners of a message, and nothing else', () => {
    const side = 20, h = 60, data = new Uint8ClampedArray(side * h * 4)
    const round = (x: number, y: number) => { const k = Math.min(y, h - 1 - y); return k < side && x < side && (side - x) ** 2 + (side - k) ** 2 > side ** 2 }
    for (let y = 0; y < h; y++) for (let x = 0; x < side; x++) data.set(round(x, y) ? [30, 40, 90, 255] : [35, 38, 36, 255], (y * side + x) * 4)
    const cut = new Map(outsideCorners({ width: side, height: h, data }, false).map(([row, , end]) => [row, end]))
    for (let y = 0; y < h; y++) for (let x = 0; x < side; x++) expect(x < (cut.get(y) ?? 0)).toBe(round(x, y))
    // A square one, and one with a tail in the corner, lose nothing.
    expect(outsideCorners({ width: side, height: h, data: data.map((_, i) => (i % 4 === 3 ? 255 : 36)) }, true)).toEqual([])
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
