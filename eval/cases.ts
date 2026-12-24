import type { Audience } from '../shared/types.ts'
import { card, paint, type Role } from '../src/lib/samples.ts'

/**
 * Synthetic screenshots with known answers. Values, labels, layout and theme vary by seed.
 * Several clues are phrased in ways the on-device rules have no pattern for, so misses are expected.
 */
export interface Truth { text: string; role: Role; box: { x: number; y: number; w: number; h: number } }
export interface Case { id: string; family: string; audience: Audience; claim: string; image: HTMLCanvasElement; truth: Truth[] }

const NAMES = ['Maya Fernandes', 'Oluwaseun Adeyemi', 'Tom Whitlock', 'Ngoc Anh Pham', 'Priya Raman', 'Saoirse Kelleher', 'Omar Haddad', 'Xiomara Quispe']
const ADDR = [['48 Juniper Lane, Apt 3B', 'Portland, OR 97214'], ['7 Mill Road', 'Cambridge CB1 2AD'], ['221 Lakeview Avenue', 'Austin, TX 78704'], ['Flat 12, Rose Court', 'Leeds LS6 3HN'],
  ['1509 Cedar Street', 'Madison, WI 53703'], ['B-204 Palm Heights', 'Pune 411014'], ['36 Harbour Terrace', 'Galway H91 X2P4'], ['900 Orchard Drive', 'Boise, ID 83702']]
const PHONES = ['(503) 555-0142', '+44 20 7946 0958', '512-555-0117', '+44 113 496 0733', '(608) 555-0190', '+91 90000 01234', '+353 20 915 5512', '208 555 0164']
const SHOPS = [['Harbour Noodle Co.', 'Elm Street branch'], ['Fig & Thistle', 'Mill Road store'], ['Taco Meridian', 'South Lamar'], ['Kettle House', 'Headingley outlet'],
  ['Dairyland Pizza', 'Capitol Square'], ['Biryani Post', 'Viman Nagar branch'], ['Salt & Oar', 'Quay Market'], ['Boise Bowl', 'North End']]
const NOTES = ['Note: leave at the blue gate', 'Ring Mrs Okafor next door', 'Note: door code 4471', 'Parking is behind St Anne’s', 'Leave with the lobby desk', 'Second house after the temple', 'Drop it by the red boat', 'Side entrance, 2nd floor']
const TIMES = ['8:42 PM', '19:05', '12:31 PM', '21:18', '6:07 PM', '20:44', '1:15 PM', '18:52']
const pick = <T,>(a: T[], i: number) => a[i % a.length]!

type Line = [text: string, role: Role, opts?: { right?: [string, Role]; big?: boolean; mono?: boolean; only?: string }]

function screen(seed: number, lines: (Line | null)[]): Pick<Case, 'image' | 'truth'> {
  const dark = seed % 4 === 3
  const size = 22 + (seed % 3) * 2, step = Math.round(size * 1.9), x = 44 + (seed % 5) * 4
  const ink = dark ? '#f2f2f5' : '#1d1d22'
  const truth: Truth[] = []
  const texts = lines.flatMap((l, i) => {
    if (!l) return []
    const y = 90 + i * step, [t, role, o = {}] = l, s = o.big ? size + 10 : size
    const parts = [{ t, role, x, y, size: s, bold: o.big, color: ink, mono: o.mono, only: o.only }]
    return o.right ? [...parts, { t: o.right[0], role: o.right[1], x: 780 - x, y, size: s, bold: o.big, color: ink, right: true }] : parts
  })
  const image = paint(120 + lines.length * step, dark ? '#17171c' : '#ffffff', (c) => { if (!dark) card(c, 0, 0, 780, 24, '#eeeef2', 0) }, texts)
  const c = image.getContext('2d')!
  for (const t of texts) {
    // `only` narrows the ground truth to the sensitive value inside a sentence.
    c.font = `${t.bold ? 700 : 400} ${t.size}px ${'mono' in t && t.mono ? 'Menlo, Consolas, monospace' : 'Helvetica, Arial, sans-serif'}`
    // The door code is covered on its own, which leaves a harmless "Note:" in view.
    const value = ('only' in t && t.only) || t.t.replace(/^Note: (?=door code)/, '')
    const w = c.measureText(value).width
    const lead = c.measureText(t.t.slice(0, t.t.indexOf(value))).width
    truth.push({ text: value, role: t.role, box: { x: 'right' in t && t.right ? t.x - w : t.x + lead, y: t.y - t.size * 0.72, w, h: t.size * 0.72 } })
  }
  return { image, truth }
}

export function cases(): Case[] {
  const out: Case[] = []
  for (let i = 0; i < 8; i++) {
    const name = pick(NAMES, i), [a1, a2] = pick(ADDR, i) as [string, string], phone = pick(PHONES, i), [shop, place] = pick(SHOPS, i) as [string, string]
    const time = pick(TIMES, i), note = pick(NOTES, i), amount = `$${(18 + i * 7.35).toFixed(2)}`, ref = `${'HFTKDBSQ'[i]}NC-${48213 + i * 917}`
    const add = (family: string, audience: Audience, claim: string, lines: (Line | null)[]) =>
      out.push({ id: `${family}-${i}`, family, audience, claim, ...screen(i + out.length, lines) })
    const orderRole: Role = i % 2 ? 'clue' : 'evidence'
    const deliver: Line[] = [[pick(['Deliver to', 'Delivery address', 'Ship to'], i), 'plain'], [name, 'secret'], [a1, 'secret'], [a2, 'secret'], [phone, 'secret'], [note, 'clue']]
    add('receipt', i % 2 ? 'public' : 'support', 'I was charged twice', [
      [shop, 'plain', { big: true }], [place, 'clue'], ['Order', 'plain', { right: [ref, orderRole] }], [pick(['Delivered', 'Arrived'], i), 'plain', { right: [time, 'clue'] }], null,
      ['Total', 'plain', { right: [amount, 'plain'], big: true }], [pick(['Card charged', 'Paid by card', 'Card payment'], i), 'plain', { right: [amount, 'evidence'] }],
      [pick(['Card charged', 'Paid by card', 'Card payment'], i), 'plain', { right: [amount, 'evidence'] }], [`${pick(['Visa', 'Mastercard'], i)} ending in ${7716 + i * 31}`, 'secret'], null, ...deliver,
    ])
    add('error', i % 2 ? 'public' : 'work', 'the app shows an error', [
      [pick(['Ledgerly', 'Parcelbox', 'Notewell', 'Tidepool'], i), 'plain', { big: true }], [pick(['Upload failed', 'Error: connection refused', 'Request timed out', 'Fatal exception in sync'], i), 'evidence', { big: true }],
      [`${name.toLowerCase().replace(/ /g, '.')}@brightdesk.example`, 'secret'], [`/Users/${name.split(' ')[0]!.toLowerCase()}/taxes/2026.pdf`, 'secret', { mono: true }],
      [`10.24.${i}.117`, i % 2 ? 'secret' : 'plain', { mono: true }], [`sk_live_9fQ2xT7bLm4Rz8${i}K`, 'secret', { mono: true }], ['Version 4.2.1', 'plain'], ['Try again', 'plain'],
    ])
    add('late', i % 2 ? 'public' : 'support', 'it arrived late', [
      [shop, 'plain', { big: true }], [place, 'clue'], ['Order', 'plain', { right: [ref, orderRole] }], ['Promised by', 'plain', { right: [pick(['5:30 PM', '17:15', '11:00 AM', '18:45'], i), 'evidence'] }],
      ['Arrived', 'plain', { right: [time, 'evidence'] }], null, ...deliver,
    ])
    add('split', i % 2 ? 'public' : 'friends', 'what it cost', [
      ['Cabin weekend', 'plain', { big: true }], [`Total was ${amount} for all of us`, 'evidence'], [`Call me on ${phone}`, 'secret', { only: phone }], [`The address is ${a1}`, 'secret', { only: a1 }],
      [pick(['We go every Friday anyway', 'Same as last month, straight after school run', 'My shift at the hospital ends at six', 'Keys are under the pot'], i), 'clue'], ['Sounds good to me', 'plain'],
    ])
    add('bank', i % 2 ? 'public' : 'support', 'I was charged twice', [
      [pick(['Account', 'Statement'], i), 'plain', { big: true }], ['Account holder', 'plain', { right: [name, 'secret'] }], ['Account number', 'plain', { right: [String(40917355820 + i * 7919), 'secret'] }],
      ['Available balance', 'plain', { right: [`$${(3120 + i * 811.4).toFixed(2)}`, 'secret'] }], null, ['Streamly card payment', 'plain', { right: ['$15.99', 'evidence'] }],
      ['Streamly card payment', 'plain', { right: ['$15.99', 'evidence'] }], [pick(['Lakeside Pharmacy', 'Dr Osei Therapy', 'St Jude Clinic', 'Northside Dialysis'], i), 'clue', { right: ['$42.00', 'plain'] }],
    ])
  }
  return out
}
