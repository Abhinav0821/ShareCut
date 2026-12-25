import { charactersIn, inkOf, likeness, SIGNS, type Sign } from './currency.ts'
import { inkOnWhite } from './chatscreen.ts'
import { withoutGrid } from './grid.ts'
import { union, type Segment, type Word } from './model.ts'
import { readLine } from './ocr.ts'

const AMOUNT = /^([-−+]?)([^\d\s,.#(+−-]{0,2})(-?\d[\d,]*(?:\.\d{1,2})?)$/
/** What the reader makes of a currency sign that it does not know. */
const LOOKS_LIKE_SIGN = /^(?:[$€£¥₹%&?*§=~<«{]|[FRZXTE])$/i
const BILL_ROW = /\b(?:mrp|(?:item|bill|grand|sub|order|final|net|amount)\s*total|total|paid|amount due|discount|charges?|fees?|tax(?:es)?|gst|vat|subtotal)\b/i

/** Whole-rupee bills may have no decimal prices to locate the amount column. */
export function billEdges(segments: Segment[]): number[] {
  const edges: number[] = []
  for (const seg of segments) {
    const last = seg.words.at(-1)
    if (!last || !AMOUNT.test(last.text)) continue
    const row = segments.filter((s) => s.row === seg.row).flatMap((s) => s.words)
    if (row.at(-1) === last && BILL_ROW.test(row.slice(0, -1).map((w) => w.text).join(' '))) {
      edges.push(last.box.x + last.box.w)
    }
  }
  return edges
}
const has = (s: string): s is Sign => (SIGNS as readonly string[]).includes(s)
const valueOf = (s: string) => Number(s.replace(/[^\d.]/g, ''))

export interface Look { /** How close the sign comes to any known one, from 0 to 1. */ like: number; from: Word; minus: string; word: Word; digits: string; read: string; sign?: Sign; sure: boolean; hasSign: boolean; /** The first character may be a sign that was taken for a digit. */ blurred?: boolean }

/** A sign that every amount on the page agrees on is better evidence than any one of them. */
export function agreeOnSign(looks: Look[]): Sign | undefined {
  const votes = new Map<Sign, number>()
  for (const l of looks) if (l.sure && l.sign) votes.set(l.sign, (votes.get(l.sign) ?? 0) + 1)
  if (votes.size === 1) return [...votes.keys()][0]
  if (votes.size) return
  // No shape was clear. The reader is trusted only where it is reliable, and it takes a rupee sign for a yen or dollar sign.
  const read = new Set(looks.filter((l) => l.hasSign).map((l) => l.read))
  const one = [...read][0]
  return read.size === 1 && one && has(one) && one !== '¥' && looks.every((l) => !l.hasSign || (l.like > 0.45 && l.from.conf > (one === '$' ? 90 : 80))) ? (one as Sign) : undefined
}

/** True if the amounts right above it add up to this one, as on a bill. */
export function addsUp(amounts: readonly { value: number; less?: boolean }[], index: number): boolean {
  let sum = 0
  for (let i = index - 1; i >= 0; i--) {
    sum += amounts[i]!.less ? -amounts[i]!.value : amounts[i]!.value
    if (index - i > 1 && Math.abs(sum - amounts[index]!.value) < 0.005) return true
  }
  return false
}

function lineOf(image: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(1, Math.min(4, 60 / h)), c = document.createElement('canvas')
  c.width = Math.round(w * scale); c.height = Math.round(h * scale)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, x, y, w, h, 0, 0, c.width, c.height)
  return { canvas: c, area: ctx.getImageData(0, 0, c.width, c.height), scale }
}

/** Looks at every amount again, closely: which sign it has, and whether its digits were read well. */
export async function recheckMoney(page: HTMLCanvasElement, segments: Segment[]): Promise<Segment[]> {
  // The border of a table would count as another character.
  const image = withoutGrid(page)
  const looks: Look[] = [], gone = new Set<Word>()
  const words = segments.flatMap((s) => s.words)
  const edges = words.filter((w) => /^[$€£¥₹]?\d[\d,]*\.\d{2}$/.test(w.text)).map((w) => w.box.x + w.box.w)
  edges.push(...billEdges(segments))
  let rereads = 12
  for (const seg of segments) for (const [i, word] of seg.words.entries()) {
    const m = AMOUNT.exec(word.text)
    if (!m) continue
    let [, minus, read, digits] = m as unknown as [string, string, string, string]
    const h = word.box.h, inColumn = edges.some((e) => Math.abs(e - word.box.x - word.box.w) < h * 0.5)
    const before = seg.words[i - 1]
    // A sign can be read as a word of its own.
    if (!read && before && LOOKS_LIKE_SIGN.test(before.text) && word.box.x - before.box.x - before.box.w < h * 0.6) { read = before.text; gone.add(before) }
    const plain = !read && inColumn && /^\d{1,6}$/.test(digits)
    if (!(plain || /\.\d{2}$/.test(digits) || has(read) || (read && LOOKS_LIKE_SIGN.test(read) && inColumn))) { if (before) gone.delete(before); continue }
    const box = gone.has(before!) ? union([before!.box, word.box]) : word.box
    // The sign may be missing from what was read, so the look starts a little to the left. Another word must not come into it.
    const room = before && !gone.has(before) ? Math.max(0, box.x - before.box.x - before.box.w - 2) : h * 1.2
    const x = Math.max(0, box.x - Math.min(h * 1.2, room)), y = Math.max(0, box.y - h * 0.25)
    const w = Math.min(image.width - x, box.x + box.w - x + h * 0.2), tall = Math.min(image.height - y, h * 1.5)
    if (w < 6 || tall < 6) continue
    const { canvas, area, scale } = lineOf(image, x, y, w, tall), ink = inkOf(area)
    const chars = charactersIn(ink, canvas.width, canvas.height).filter((c) => c.h > h * scale * 0.45)
    const first = chars[0], look: Look = { like: 0, from: word, minus, word: { ...word, box }, digits, read, sure: false, hasSign: !!read }
    if (first && chars.length > 1) {
      const { sign, digit } = likeness(ink, canvas.width, first)
      const [best, next] = SIGNS.map((s) => [s, sign[s]] as const).sort((a, b) => b[1] - a[1])
      const single = first.w < first.h * 1.05 && first.x > 0
      look.sure = single && best![1] > 0.68 && best![1] - next![1] > 0.12 && best![1] > digit + 0.08
      look.sign = best![0]
      look.like = best![1]
      const count = digits.replace(/\D/g, '').length
      if (word.rupee && !read) {
        look.sure = look.hasSign = true
        look.sign = '₹'
        if (word.rupee === 'inside' && count > 1) look.digits = digits.replace(/^\d,?/, '')
      }
      // The first character is no digit, although the reader took it for one. The others show that this font can be judged.
      const odd = !word.rupee && !look.sure && !read && chars.length >= count && digit < 0.5 && chars.slice(1).some((c) => c.w < c.h * 1.05 && likeness(ink, canvas.width, c).digit > 0.65)
      look.blurred = !look.sure && !read && digit < 0.5
      if (odd) {
        look.hasSign = true
        if (chars.length === count) look.digits = digits.replace(/^\d,?/, '')
      } else if (look.sure) look.hasSign = true
      else if (single && digit > 0.62 && digit > best![1] + 0.05 && !has(read)) look.hasSign = chars.length > count
      else look.hasSign = look.hasSign || chars.length > count
      // A sign that touches the first digit can't be cut off for another look.
      if ((word.conf < 80 || odd) && !(word.rupee && chars.length < count) && rereads-- > 0) {
        // Digits only, without the sign that confused the first reading.
        const from = look.hasSign ? Math.max(0, chars[1]!.x - 4) : 0
        const pad = 14, line = document.createElement('canvas')
        line.width = canvas.width - from + pad * 2; line.height = canvas.height + pad * 2
        const ctx = line.getContext('2d')!
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, line.width, line.height)
        ctx.putImageData(inkOnWhite(canvas.getContext('2d')!.getImageData(from, 0, canvas.width - from, canvas.height)), pad, pad)
        const again = await readLine(line, '0123456789.,')
        const clean = again.text.replace(/\s/g, '')
        if (/^\d[\d,]*(?:\.\d{2})?$/.test(clean)) {
          if (clean === look.digits) look.word.conf = Math.max(look.word.conf, 85)
          else if (again.conf > 80 && (odd || again.conf > word.conf + 10)) { look.digits = clean; look.word.conf = again.conf }
        }
      }
    }
    // A bare number in the column of prices counts only if its sign is really there.
    if (plain && !look.sure && !look.hasSign) continue
    looks.push(look)
  }
  if (!looks.length) return segments
  const agreed = agreeOnSign(looks), votes = looks.filter((l) => l.sure).length
  const bill = looks.map((l) => {
    const row = segments.find((s) => s.words.includes(l.from))!.row
    const label = segments.filter((s) => s.row === row).flatMap((s) => s.words).map((w) => w.text).join(' ')
    return { value: valueOf(l.digits), less: /\b(?:discount|coupon|promo|saved|savings|off)\b|-\s?[$€£¥₹\d]/i.test(label) }
  })
  // A smudged sign can run into the first digit. The bill itself shows whether that digit belongs there.
  const without = (l: Look) => l.digits.replace(/^\d,?/, '')
  const shorter = bill.map((b, i) => (looks[i]!.blurred && !looks[i]!.hasSign && /^\d/.test(without(looks[i]!)) ? { ...b, value: valueOf(without(looks[i]!)) } : b))
  if (!bill.some((_, i) => addsUp(bill, i)) && shorter.some((b, i) => b.value > 0 && addsUp(shorter, i))) looks.forEach((l, i) => {
    if (shorter[i] !== bill[i]) Object.assign(l, { digits: without(l), hasSign: true })
    bill[i] = shorter[i]!
  })
  const fresh = new Map<Look, Word>(looks.map((l, i) => {
    const sign = l.sure ? l.sign : l.hasSign && (l.like > 0.45 || votes > 1) ? agreed : undefined
    const doubt = l.hasSign && !sign ? 'currency' as const : l.word.conf < 55 && !addsUp(bill, i) ? 'amount' as const : undefined
    return [l, { ...l.word, text: l.minus + (sign ?? '') + l.digits, conf: Math.max(l.word.conf, 60), ...(doubt && { doubt }) }]
  }))
  return segments.map((s) => ({
    ...s, words: s.words.filter((w) => !gone.has(w)).map((w) => { const l = looks.find((k) => k.from === w); return l ? fresh.get(l)! : w }),
  }))
}
