import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
import { describe, expect, it } from 'vitest'
import { findCodes } from '../src/lib/codes.ts'
import { detect } from '../src/lib/detect.ts'
import { layout } from '../src/lib/ocr.ts'
import { sift, type Pixels } from '../src/lib/pdf/words.ts'

const W = 800, H = 700
function page(dark: (x: number, y: number) => boolean) {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(dark(x, y) ? [20, 20, 24, 255] : [250, 250, 250, 255], (y * W + x) * 4)
  return { width: W, height: H, data }
}
const matrix = new QRCodeWriter().encode('upi://pay?pa=someone@okbank&pn=Someone', BarcodeFormat.QR_CODE, 0, 0, new Map())
const n = matrix.getWidth()
const qr = (x: number, y: number, size: number, turn = 0) => (px: number, py: number) => {
  const c = size / 2, dx = px - x - c, dy = py - y - c
  const u = Math.floor(((dx * Math.cos(turn) + dy * Math.sin(turn) + c) / size) * n), v = Math.floor(((-dx * Math.sin(turn) + dy * Math.cos(turn) + c) / size) * n)
  return u >= 0 && v >= 0 && u < n && v < n && matrix.get(u, v)
}

describe('codes', () => {
  it.each([['upright', 0, 300], ['small', 0, 120], ['tilted', 0.12, 300], ['upside down', Math.PI, 300]])('finds a QR code that is %s, whole', (_, turn, size) => {
    const [found, ...more] = findCodes(page(qr(200, 150, size, turn)))
    expect(more).toEqual([])
    const dark = qr(200, 150, size, turn)
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) if (dark(x, y)) expect(x >= found!.x && x <= found!.x + found!.w && y >= found!.y && y <= found!.y + found!.h).toBe(true)
    expect(found!.w).toBeLessThan(size * 1.6)
  })
  it('finds a barcode', () => {
    const lines = Array.from({ length: 200 }, (_, i) => (i * 7919 + (i >> 2) * 31) % 5 < 2)
    const [found] = findCodes(page((x, y) => x >= 150 && x < 550 && y >= 300 && y < 380 && lines[(x - 150) >> 1]!))
    expect(found!.y).toBeLessThanOrEqual(300)
    expect(found!.y + found!.h).toBeGreaterThanOrEqual(378)
    expect(found!.h).toBeLessThan(120)
  })
  it('leaves tables, checks and rows of small marks alone', () => {
    expect(findCodes(page((x, y) => x % 60 < 2 || y % 24 < 2))).toEqual([])
    expect(findCodes(page((x, y) => ((x >> 4) + (y >> 4)) % 2 === 0))).toEqual([])
    expect(findCodes(page((x, y) => y % 30 < 14 && ((x >> 1) * 73 + (y >> 1) * 151) % 7 < 3))).toEqual([])
  })
})

const kinds = (...lines: string[]) => detect(layout(lines.flatMap((line, y) => {
  let x = 10
  return line.split(' | ').flatMap((cell) => {
    const words = cell.split(' ').map((text) => { const w = { text, conf: 95, box: { x, y: y * 40, w: text.length * 10, h: 20 } }; x += text.length * 10 + 8; return w })
    x += 80
    return words
  })
}))).filter((r) => r.kind !== 'text').map((r) => `${r.kind}: ${r.text}`)

describe('what documents hold', () => {
  it('covers a profile address, printed with or without https', () => {
    expect(kinds('linkedin.com/in/someone-else')).toEqual(['username: linkedin.com/in/someone-else'])
    expect(kinds('See netflix.com/browse for more')).toEqual([])
  })
  it('knows the longer labels of forms', () => {
    expect(kinds('Full name | Leena Varghese', 'Served by: Tara', 'Employee benefits | Health cover')).toEqual(['name: Leena Varghese', 'name: Tara'])
    expect(kinds('नाम: अनन्या शर्मा', 'पता: १२ गांधी मार्ग')).toEqual(['name: अनन्या शर्मा', 'address: १२ गांधी मार्ग'])
  })
  it('does not call an account number below an address an address', () =>
    expect(kinds('Address | 14 Lotus Court, Sector 9', 'Paid into account | 5021 7788 1043 662')).toEqual(['address: 14 Lotus Court, Sector 9', 'account: 5021 7788 1043 662']))
})

describe('watermarks', () => {
  const word = (text: string, x: number, y: number, w: number, h: number, run: number) => ({ text, conf: 99, box: { x, y, w, h }, run, line: run, level: h < 100 })
  const small = [0, 1, 2, 3].map((i) => word(`word${i}`, 100 + i * 100, 100 + i * 100, 60, 20, i))
  const shown = page((x, y) => (x + y) % 3 === 0) as Pixels, blank = page(() => false) as Pixels
  const read = small.map(({ text, box }) => ({ text, conf: 95, box }))
  const hidden = (text: string) => sift([...small, word(text, 80, 80, 420, 420, 9)], shown, blank, read).hidden.map((h) => [h.word.text, h.how])
  it('is not a cover that hides something', () => expect(hidden('CONFIDENTIAL')).toEqual([]))
  it('is mentioned when it says more than a stamp does', () => expect(hidden('Varghese')).toEqual([['Varghese', 'overlap']]))
})
