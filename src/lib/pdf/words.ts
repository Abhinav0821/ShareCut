import type { Box, Word } from '../model.ts'
import { union } from '../model.ts'

/**
 * What a PDF contains and what it shows are two different things. This file compares them: every word in
 * the file is looked for on the finished page, and a word that leaves no mark there is hidden, not gone.
 */

/** A run of text as pdf.js reports it. */
export interface TextRun { str: string; transform: number[]; width: number; fontName: string; hasEOL: boolean }
export interface FileWord extends Word {
  /** Which run it came from. Words of one run cannot cover each other. */
  run: number
  level: boolean
  /** Words with the same line number are read as one line. */
  line: number
}
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
export type Hiding = 'box' | 'invisible' | 'cropped' | 'picture' | 'scan' | 'overlap'
export interface HiddenWord { word: FileWord; how: Hiding }

const multiply = (m: number[], n: number[]) => [
  m[0]! * n[0]! + m[2]! * n[1]!, m[1]! * n[0]! + m[3]! * n[1]!,
  m[0]! * n[2]! + m[2]! * n[3]!, m[1]! * n[2]! + m[3]! * n[3]!,
  m[0]! * n[4]! + m[2]! * n[5]! + m[4]!, m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
]
const readable = (s: string) => /[\p{L}\p{N}#@$€£₹]/u.test(s)

/** Cuts runs into words with a box each, in page pixels. `measure` gives the relative width of a string in the run's typeface. */
export function wordsOf(runs: readonly TextRun[], viewport: number[], scale: number, measure: (s: string, font: string) => number = (s) => s.length): FileWord[] {
  const out: FileWord[] = []
  let line = 0
  let last: { x: number; y: number; angle: number; h: number; open: boolean } | undefined
  runs.forEach((r, run) => {
    const [a, b, c, d, e, f] = multiply(viewport, r.transform) as [number, number, number, number, number, number]
    const angle = Math.atan2(b, a), h = Math.hypot(c, d), length = r.width * scale
    if (!r.str || !h) { if (r.hasEOL) { line++; last = undefined } return }
    const cos = Math.cos(angle), sin = Math.sin(angle)
    // Text can be drawn letter by letter. A run that starts where the last one stopped carries on the same word.
    const sameLine = last && Math.abs(last.angle - angle) < 0.02 && Math.abs((f - last.y) * cos - (e - last.x) * sin) < h * 0.4
    if (last && !sameLine) line++
    const joined = sameLine && last!.open && Math.abs((e - last!.x) * cos + (f - last!.y) * sin) < h * 0.12
    const total = measure(r.str, r.fontName) || 1
    let first = true
    for (const m of r.str.matchAll(/\S+/g)) {
      const from = (measure(r.str.slice(0, m.index), r.fontName) / total) * length
      const to = (measure(r.str.slice(0, m.index + m[0].length), r.fontName) / total) * length
      const corners = [[from, -0.24], [to, -0.24], [from, 0.8], [to, 0.8]].map(([along, up]) => [
        e + along! * cos + up! * h * sin, f + along! * sin - up! * h * cos,
      ])
      const xs = corners.map((p) => p[0]!), ys = corners.map((p) => p[1]!)
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
      const before = out.at(-1)
      if (first && m.index === 0 && joined && before) {
        before.text += m[0]
        before.box = union([before.box, box])
      } else out.push({ text: m[0], conf: 99, box, run, level: Math.abs(sin) < 0.02 && cos > 0, line })
      first = false
    }
    last = { x: e + length * cos, y: f + length * sin, angle, h, open: !/\s$/.test(r.str) }
    if (r.hasEOL) { line++; last = undefined }
  })
  return out.filter((w) => readable(w.text))
}

/** Marks each pixel that the page's text is responsible for. */
export function inkOf(shown: Pixels, without: Pixels): Uint8Array {
  const ink = new Uint8Array(shown.width * shown.height)
  const a = shown.data, b = without.data
  for (let i = 0, p = 0; p < ink.length; i += 4, p++) {
    if (Math.abs(a[i]! - b[i]!) > 16 || Math.abs(a[i + 1]! - b[i + 1]!) > 16 || Math.abs(a[i + 2]! - b[i + 2]!) > 16) ink[p] = 1
  }
  return ink
}

const within = (b: Box, p: { width: number; height: number }) => ({
  x0: Math.max(0, Math.floor(b.x)), y0: Math.max(0, Math.floor(b.y)),
  x1: Math.min(p.width, Math.ceil(b.x + b.w)), y1: Math.min(p.height, Math.ceil(b.y + b.h)),
})

/** Share of the word's length and height where its letters can be seen. */
function presence(w: FileWord, ink: Uint8Array, page: Pixels) {
  const { x0, y0, x1, y1 } = within(w.box, page)
  if (x1 <= x0 || y1 <= y0) return { along: 0, across: 0 }
  const cols = new Uint8Array(x1 - x0), rows = new Uint8Array(y1 - y0)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink[y * page.width + x]) { cols[x - x0] = 1; rows[y - y0] = 1 }
  const share = (v: Uint8Array) => v.reduce((n, x) => n + x, 0) / v.length
  return w.box.h > w.box.w * 1.6 && !w.level ? { along: share(rows), across: share(cols) } : { along: share(cols), across: share(rows) }
}

/** The range and average of brightness in a box of the page. */
export function shade(b: Box, page: Pixels) {
  const { x0, y0, x1, y1 } = within(b, page)
  let low = 255, high = 0, sum = 0, n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * page.width + x) * 4
    const l = page.data[i]! * 0.3 + page.data[i + 1]! * 0.59 + page.data[i + 2]! * 0.11
    if (l < low) low = l
    if (l > high) high = l
    sum += l; n++
  }
  return n ? { spread: high - low, mean: sum / n } : { spread: 0, mean: 255 }
}

/** Moves the sides of a word out to the gap next to it, so that a cover never leaves half a letter showing. */
function snap(w: FileWord, ink: Uint8Array, page: Pixels): Box {
  if (!w.level) return w.box
  const { x0, y0, x1, y1 } = within(w.box, page)
  const inked = (x: number) => { for (let y = y0; y < y1; y++) if (ink[y * page.width + x]) return true; return false }
  const reach = Math.ceil(w.box.h * 0.5)
  let left = x0, right = x1
  while (left > 0 && x0 - left < reach && inked(left - 1)) left--
  while (right < page.width && right - x1 < reach && inked(right)) right++
  return { ...w.box, x: Math.min(w.box.x, left), w: Math.max(w.box.x + w.box.w, right) - Math.min(w.box.x, left) }
}

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/**
 * Finds text that the page draws outside its own edges, where cropping has hidden it. pdf.js leaves such text
 * out of its listing, so everything drawn is compared with everything listed. Both come in the same order.
 */
export function offPage(drawn: readonly string[], listed: string): string[] {
  const all = letters(listed.normalize('NFKC'))
  const found: string[] = []
  let at = 0, open = false
  for (const piece of drawn) {
    const said = letters(piece.normalize('NFKC'))
    if (!said) { if (open && /\s/.test(piece)) found[found.length - 1] += ' '; continue }
    if (all.startsWith(said, at)) { at += said.length; open = false; continue }
    if (open) found[found.length - 1] += piece
    else found.push(piece)
    open = true
  }
  // If the two do not line up, a difference proves nothing.
  return at >= all.length * 0.95 ? found.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => letters(s).length > 1) : []
}

/** Quarter turns that would make most of the page's text upright. */
export function turnFor(runs: readonly TextRun[], viewport: number[]): 0 | 90 | 180 | 270 {
  const turns = new Map<number, number>()
  let total = 0
  for (const r of runs) {
    const [a, b] = multiply(viewport, r.transform) as [number, number]
    const size = r.str.trim().length
    const quarter = (Math.round(Math.atan2(b, a) / (Math.PI / 2)) + 4) % 4
    turns.set(quarter, (turns.get(quarter) ?? 0) + size)
    total += size
  }
  for (const [quarter, size] of turns) if (quarter && size > total * 0.7) return ((4 - quarter) * 90) as 90 | 180 | 270
  return 0
}

/** 1 for the same letters, 0 for nothing in common. */
export function alike(a: string, b: string): number {
  const x = letters(a), y = letters(b)
  if (!x || !y) return x === y ? 1 : 0
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const row = [i]
    for (let j = 1; j <= y.length; j++) row[j] = Math.min(row[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1))
    prev = row
  }
  return 1 - prev[y.length]! / Math.max(x.length, y.length)
}

const shared = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
/** How much of `a` lies inside `b`. */
const inside = (a: Box, b: Box) => shared(a, b) / Math.max(1, a.w * a.h)

const STAMP = /^(?:confidential|draft|copy|sample|specimen|original|duplicate|void|paid|internal|do|not|for|use|only|private)$/i

/** Sorts the file's words into those a reader can see and those that are only in the file. `read` is what OCR made of the page. */
export function sift(words: readonly FileWord[], shown: Pixels, without: Pixels, read: readonly Word[]): { visible: Word[]; hidden: HiddenWord[] } {
  const ink = inkOf(shown, without)
  const readAt = (b: Box) => read.filter((r) => inside(r.box, b) > 0.5 || inside(b, r.box) > 0.5)
  const agreement = (w: FileWord) => {
    const there = readAt(w.box)
    return Math.max(alike(w.text, there.map((r) => r.text).join('')), ...there.map((r) => alike(w.text, r.text)), 0)
  }
  const seen: FileWord[] = [], unseen: FileWord[] = [], missed: FileWord[] = [], hidden: HiddenWord[] = []
  const page = { x: 0, y: 0, w: shown.width, h: shown.height }
  for (const w of words) {
    if (inside(w.box, page) < 0.4) { hidden.push({ word: w, how: 'cropped' }); continue }
    const { along, across } = presence(w, ink, shown)
    if (along > 0.4 && across > 0.22) seen.push(w)
    else unseen.push(w)
  }

  // A scan is often a picture with an unseen copy of its words on top, for searching. Those words are in plain sight.
  const doubled = new Set(unseen.filter((w) => agreement(w) >= 0.6))
  const scanned = doubled.size >= 5 && doubled.size >= unseen.length * 0.3
  for (const w of unseen) {
    if (doubled.has(w)) continue
    const { spread, mean } = shade(w.box, shown)
    if (spread < 48) hidden.push({ word: w, how: mean < 130 ? 'box' : 'invisible' })
    else if (!scanned) hidden.push({ word: w, how: 'picture' })
    // The scanner's own reading knows of words here that OCR did not make out, and there is something to see.
    else if (!readAt(w.box).length) missed.push(w)
  }

  // Ink belongs to the whole area. When different runs overlap, only a reading of
  // the rendered page can tell us which spelling is safe to use in a draft.
  const buried = new Set<FileWord>()
  const confirmed = (candidate: FileWord) => {
    const there = readAt(candidate.box)
    const text = candidate.text.normalize('NFKC')
    return there.some((r) => r.text.normalize('NFKC') === text) ||
      there.map((r) => r.text).join('').normalize('NFKC') === text
  }
  for (const w of seen) {
    const overlaps = seen.filter((o) => o !== w && o.run !== w.run &&
      (inside(w.box, o.box) > 0.4 || inside(o.box, w.box) > 0.4))
    if (!overlaps.length) continue
    const different = overlaps.filter((o) => o.text !== w.text)
    if (!different.length) {
      if (overlaps.some((o) => o.run < w.run)) buried.add(w)
      continue
    }
    if (confirmed(w)) continue
    buried.add(w)
    // A watermark runs across many small words. They can't cover it, and a plain stamp gives nothing away.
    const across = different.filter((o) => o.box.w * o.box.h < w.box.w * w.box.h * 0.4)
    const covered = across.reduce((n, o) => n + shared(w.box, o.box), 0) / (w.box.w * w.box.h)
    if (across.length === different.length && covered < 0.4) { if (!STAMP.test(w.text)) hidden.push({ word: w, how: 'overlap' }); continue }
    hidden.push({ word: w, how: different.some(confirmed) ? 'box' : 'overlap' })
  }

  const exact = seen.filter((w) => !buried.has(w))
  // Some files map their letters wrongly, so that copied text is nonsense. Then only the picture can be trusted.
  const compared = exact.map((w) => ({ w, there: readAt(w.box).filter((r) => r.conf > 70) })).filter(({ w, there }) => letters(w.text).length > 2 && there.length)
  const wrong = new Set(compared.filter(({ w }) => agreement(w) < 0.34).map(({ w }) => w))
  const garbled = compared.length >= 5 && wrong.size > compared.length / 2
  const trusted = garbled ? [] : exact.filter((w) => !(wrong.has(w) && letters(w.text).length > 4))
  const visible = trusted.map((w): Word => ({ text: w.text, conf: 99, box: snap(w, ink, shown) }))
  // OCR also reads logos and scans. Where the file has its own words, faint guesses are only specks and lines.
  const extra = read.filter((r) => !trusted.some((w) => inside(r.box, w.box) > 0.3 || inside(w.box, r.box) > 0.5) && (trusted.length < 5 || r.conf >= 40))
  return { visible: [...visible, ...missed.map((w): Word => ({ text: w.text, conf: 99, box: w.box })), ...extra], hidden }
}

/** Finds places where a picture shows something once the shapes drawn on top of it are taken away. */
export function underCovers(shown: Pixels, bare: Pixels): Box[] {
  const T = 8, cols = Math.floor(shown.width / T), rows = Math.floor(shown.height / T)
  const marked = new Uint8Array(cols * rows)
  // A solid box is flat, and the page below it is not the same colour.
  const flat = new Uint8Array(cols * rows), differs = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const b = { x: c * T, y: r * T, w: T, h: T }
    const top = shade(b, shown), below = shade(b, bare)
    flat[r * cols + c] = top.spread < 14 ? 1 : 0
    differs[r * cols + c] = Math.abs(top.mean - below.mean) > 24 || below.spread > 60 ? 1 : 0
  }
  for (let i = 0; i < marked.length; i++) marked[i] = flat[i]! && differs[i]! ? 1 : 0
  const found: Box[] = []
  for (let i = 0; i < marked.length; i++) {
    if (!marked[i]) continue
    let n = 0, x0 = cols, x1 = 0, y0 = rows, y1 = 0
    const stack = [i]
    marked[i] = 0
    while (stack.length) {
      const k = stack.pop()!, c = k % cols, r = (k / cols) | 0
      n++; x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r)
      for (const q of [c > 0 ? k - 1 : -1, c < cols - 1 ? k + 1 : -1, k - cols, k + cols]) if (q >= 0 && q < marked.length && marked[q]) { marked[q] = 0; stack.push(q) }
    }
    const box = { x: x0 * T, y: y0 * T, w: (x1 - x0 + 1) * T, h: (y1 - y0 + 1) * T }
    if (n >= 6 && box.w >= 24 && box.h >= 8 && shade(box, bare).spread > 60) found.push(box)
  }
  return found.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 12)
}
