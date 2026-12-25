import { describe, expect, it } from 'vitest'
import { detect } from '../src/lib/detect.ts'
import { eraseGrid } from '../src/lib/grid.ts'
import { isHindi, looksHindi, mergeHindi, plainDigits } from '../src/lib/hindi.ts'
import type { Word } from '../src/lib/model.ts'
import { layout } from '../src/lib/ocr.ts'

const word = (text: string, conf: number, x = 0, y = 0, w = 100, h = 30): Word => ({ text, conf, box: { x, y, w, h } })
function kinds(...lines: string[]) {
  const words = lines.flatMap((line, row) => {
    let x = 0
    return line.split(' | ').flatMap((part) => { x += 80; return part.split(' ').map((t) => { const w = word(t, 95, x, row * 50, t.length * 10, 20); x += t.length * 10 + 8; return w }) })
  })
  return detect(layout(words)).filter((r) => r.kind !== 'text').map((r) => `${r.kind}: ${r.text}`)
}
function picture(width: number, height: number, dark: (x: number, y: number) => boolean) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(dark(x, y) ? [30, 30, 30, 255] : [250, 250, 250, 255], (y * width + x) * 4)
  return { width, height, data }
}

describe('reading Hindi', () => {
  // A line across the word, letters below it, and a vowel sign above.
  const hindi = (x: number, y: number) => (y >= 12 && y < 16) || (y >= 16 && y < 38 && x % 25 < 4) || (y < 12 && x > 40 && x < 48)
  it('is tried when the letters hang from a line, in either colour', () => {
    expect(looksHindi(picture(100, 40, hindi), [word('TTT', 30, 0, 0, 100, 40)])).toBe(true)
    expect(looksHindi(picture(100, 40, (x, y) => !hindi(x, y)), [word('TTT', 30, 0, 0, 100, 40)])).toBe(true)
  })
  it('is not tried for clear English, table borders or underlined words', () => {
    expect(looksHindi(picture(100, 40, hindi), [word('Total', 95, 0, 0, 100, 40)])).toBe(false)
    expect(looksHindi(picture(100, 40, (x, y) => y < 3 || (y > 12 && x % 25 < 4)), [word('Hi', 30, 0, 0, 100, 40)])).toBe(false)
    expect(looksHindi(picture(100, 40, (x, y) => y > 35 || x % 25 < 4), [word('Hi', 30, 0, 0, 100, 40)])).toBe(false)
  })
  it('replaces nonsense and keeps clear English', () => {
    const got = mergeHindi([word('YIdT', 19, 0), word('Rohit', 96, 200), word('98290', 96, 400)], [word('पता', 91, 0), word('रोहत', 60, 200), word('८२', 0, 400)])
    expect(got.map((w) => w.text).sort()).toEqual(['98290', 'Rohit', 'पता'])
  })
  it('keeps an English label that a Hindi word ran into', () =>
    expect(mergeHindi([word('DOB:', 93, 60, 0, 40)], [word('तिथि/008:', 95, 0)]).map((w) => w.text)).toContain('DOB:'))
  it('keeps a word it could not read well, so that it is covered', () => {
    const [w] = mergeHindi([word('YIT', 5)], [word('अनन्या', 32)])
    expect(w!.text).toBe('अनन्या')
    expect(detect(layout([{ ...w!, text: 'भुगतान' }]))[0]!.kind).toBe('unclear')
  })
  it('knows a rupee sign that was read as a digit from one that was left out', () => {
    const rupee = (x: number) => mergeHindi([word('318,500.00', 58, 100, 0, 200, 40)], [word('₹8,500.00', 0, x, 0, 200, 40)])[0]!.rupee
    expect([rupee(100), rupee(75)]).toEqual(['inside', 'before'])
  })
  it('writes digits the usual way', () => {
    expect(plainDigits('₹१८,५००')).toBe('₹18,500')
    expect([isHindi('१२'), isHindi('नाम:'), isHindi('Name'), isHindi('₹500')]).toEqual([true, true, false, false])
  })
})

describe('Hindi details', () => {
  it('follows labels', () => expect(kinds('नाम | वैदेही पंडित', 'खाता संख्या | 3309 8812 7745', 'मोबाइल नंबर | 98290 44115', 'पिता का नाम: वासुदेव')).toEqual(['name: वैदेही पंडित', 'phone: 3309 8812 7745', 'phone: 98290 44115', 'name: वासुदेव']))
  it('finds names in a sentence by a list, a title or a surname', () =>
    expect(kinds('ठीक है, राहुल को बता देना', 'कल श्रीमती वैदेही आएंगी', 'वैदेही शर्मा का फोन था')).toEqual(['name: राहुल', 'name: वैदेही', 'name: वैदेही शर्मा']))
  it('finds an address, and leaves ordinary messages alone', () => {
    expect(kinds('मकान 14, शांति नगर, लखनऊ')).toEqual(['address: मकान 14, शांति नगर, लखनऊ'])
    expect(kinds('घर का पता भेजो', 'मुझे पता है', 'कल की मीटिंग शाम को है', 'रोड पर 2 लोग हैं')).toEqual([])
  })
})

describe('bordered tables', () => {
  it('can bring a label and a name together', () => {
    expect(kinds('Customer Priyanka Nair')).toEqual(['name: Priyanka Nair'])
    expect(kinds('Customer Priyanka Nair TT]')).toEqual(['name: Priyanka Nair'])
    expect(kinds('Customer Care Number', 'Customer Service Desk')).toEqual([])
  })
  const W = 800, letters = (x: number, y: number) => x > 40 && x < 160 && y > 40 && y < 60 && x % 12 < 3
  it('lose their lines and keep their letters', () => {
    const px = picture(W, 300, (x, y) => ((y === 20 || y === 100 || y === 180) && x > 10 && x < 700) || ((x === 10 || x === 300 || x === 700) && y >= 20 && y <= 180) || letters(x, y))
    expect(eraseGrid(px)).toBe(true)
    expect([...px.data]).toEqual([...picture(W, 300, letters).data])
  })
  it('are not seen in ordinary pages', () => {
    expect(eraseGrid(picture(W, 300, (x, y) => letters(x, y) || (y === 100 && x > 10 && x < 700)))).toBe(false)
    expect(eraseGrid(picture(W, 300, letters))).toBe(false)
  })
})
