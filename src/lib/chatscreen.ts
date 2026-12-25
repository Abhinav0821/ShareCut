import { union, type Box, type Segment, type Word } from './model.ts'

/** The parts of a chat screenshot, found from its shapes and not from its words. */
export interface ChatScreen {
  bubbles: Box[]
  /** Pictures that somebody sent. The artwork behind the messages is not one of them. */
  photos: Box[]
  /** The strip with the contact's name, when there is one. */
  header?: Box
  /** Only the words in that strip. */
  title?: Box
  /** Something is up there, but no name could be read. */
  unreadHeader?: Box
  /** The background has artwork that the user may want to hide. */
  artwork: boolean
}
export interface Pixels { width: number; height: number; data: Uint8ClampedArray }

export const inside = (inner: Box, outer: Box, slack = 0) => {
  const x = inner.x + inner.w / 2, y = inner.y + inner.h / 2
  return x > outer.x - slack && x < outer.x + outer.w + slack && y > outer.y - slack && y < outer.y + outer.h + slack
}
export const CLOCK = /^\D{0,2}\d{1,2}[:.]\d{2}\s?(?:[AP]M)?\D{0,3}$/i

interface Shape { box: Box; colour: [number, number, number] }

/** Areas of one flat colour with straight sides. Text inside them does not matter, and patterned artwork has none. */
export function flatShapes({ width, height, data }: Pixels): Shape[] {
  const g = Math.max(3, Math.round(width / 300)), cols = Math.floor(width / g), rows = Math.floor(height / g)
  const colour = new Int32Array(cols * rows).fill(-1)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let lo = 765, hi = 0, R = 0, G = 0, B = 0
    for (const [dx, dy] of [[0, 0], [g - 1, 0], [0, g - 1], [g - 1, g - 1], [g >> 1, g >> 1]] as const) {
      const i = ((r * g + dy) * width + c * g + dx) * 4, sum = data[i]! + data[i + 1]! + data[i + 2]!
      lo = Math.min(lo, sum); hi = Math.max(hi, sum); R += data[i]!; G += data[i + 1]!; B += data[i + 2]!
    }
    if (hi - lo <= 9) colour[r * cols + c] = (Math.round(R / 5) << 16) | (Math.round(G / 5) << 8) | Math.round(B / 5)
  }
  const near = (a: number, b: number, by: number) => Math.abs((a >> 16) - (b >> 16)) <= by && Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) <= by && Math.abs((a & 255) - (b & 255)) <= by
  const seen = new Uint8Array(cols * rows), out: Shape[] = []
  const left = new Int32Array(rows), right = new Int32Array(rows)
  for (let start = 0; start < colour.length; start++) {
    if (seen[start] || colour[start]! < 0) continue
    const seed = colour[start]!, stack = [start]
    let n = 0, top = rows, bottom = 0
    left.fill(cols); right.fill(-1)
    seen[start] = 1
    while (stack.length) {
      const k = stack.pop()!, c = k % cols, r = (k / cols) | 0
      n++; top = Math.min(top, r); bottom = Math.max(bottom, r)
      left[r] = Math.min(left[r]!, c); right[r] = Math.max(right[r]!, c)
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = c + dc, nr = r + dr, q = nr * cols + nc
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || seen[q] || colour[q]! < 0) continue
        if (!near(colour[q]!, colour[k]!, 3) || !near(colour[q]!, seed, 30)) continue
        seen[q] = 1
        stack.push(q)
      }
    }
    const tall = bottom - top + 1
    if (n < 60 || tall * g < Math.max(26, width * 0.045)) continue
    // Corners are round and WhatsApp's have a tail, so the sides are measured in the middle.
    const from = top + Math.floor(tall * 0.3), to = bottom - Math.floor(tall * 0.3)
    const mid = Array.from({ length: to - from + 1 }, (_, i) => from + i)
    const median = (side: Int32Array) => mid.map((r) => side[r]!).sort((a, b) => a - b)[mid.length >> 1]!
    const l = median(left), rt = median(right)
    const straight = (side: Int32Array, at: number) => mid.filter((r) => Math.abs(side[r]! - at) <= 1).length / mid.length
    if (rt - l < cols * 0.09 || straight(left, l) < 0.75 || straight(right, rt) < 0.75) continue
    out.push({ box: { x: l * g, y: top * g, w: (rt - l + 1) * g, h: tall * g }, colour: [seed >> 16, (seed >> 8) & 255, seed & 255] })
  }
  return out
}

const alike = (a: Shape['colour'], b: Shape['colour'], by = 14) => a.every((v, i) => Math.abs(v - b[i]!) <= by)
export const covers = (a: Box, b: Box) => b.x >= a.x - 4 && b.y >= a.y - 4 && b.x + b.w <= a.x + a.w + 4 && b.y + b.h <= a.y + a.h + 4

/** Long straight vertical edges at the margins where messages begin or end. Artwork has none exactly there. */
function edgeRuns({ width, height, data }: Pixels, x: number, taken: Box[], least: number): [number, number][] {
  const runs: [number, number][] = []
  const mean = (from: number, y: number) => {
    let R = 0, G = 0, B = 0
    for (let k = 0; k < 4; k++) { const i = (y * width + Math.min(width - 1, Math.max(0, from + k))) * 4; R += data[i]!; G += data[i + 1]!; B += data[i + 2]! }
    return [R / 4, G / 4, B / 4]
  }
  let start = -1, last = -1, hits = 0
  const close = () => { if (start >= 0 && last - start >= least && hits / ((last - start) / 2 + 1) > 0.72) runs.push([start, last]); start = -1; hits = 0 }
  for (let y = 0; y < height; y += 2) {
    if (taken.some((b) => y >= b.y - 6 && y <= b.y + b.h + 6 && x > b.x - 12 && x < b.x + b.w + 12)) { close(); continue }
    const a = mean(x - 7, y), b = mean(x + 4, y)
    if (Math.max(...a.map((v, i) => Math.abs(v - b[i]!))) > 14) { if (start < 0) start = y; last = y; hits++ }
    else if (start >= 0 && y - last > 14) close()
  }
  close()
  return runs
}

/** Shapes that could be messages: flat, and with room left on one side. A card or the page itself has none. */
function messageShapes(px: Pixels) {
  const w = px.width
  const shapes = flatShapes(px).filter(({ box }) => { const l = box.x, r = w - box.x - box.w; return box.w < w * 0.9 && Math.abs(l - r) > w * 0.06 && Math.min(l, r) < w * 0.2 })
  return { shapes, outer: shapes.filter((s) => !shapes.some((o) => o !== s && o.box.w * o.box.h > s.box.w * s.box.h && covers(o.box, s.box))) }
}

/** Busy artwork can hide the times from the reader. These shapes are then worth reading by themselves. */
export function likelyBubbles(px: Pixels): Box[] {
  const { outer } = messageShapes(px), boxes = outer.map((s) => s.box)
  const lined = boxes.filter((b) => boxes.some((o) => o !== b && (Math.abs(o.x - b.x) <= 6 || Math.abs(o.x + o.w - b.x - b.w) <= 6)))
  return lined.length >= 3 ? lined : []
}

/** Finds the layout of a chat, or nothing when the picture is not one. */
export function chatScreen(px: Pixels, segments: readonly Segment[]): ChatScreen | undefined {
  const { width: w, height: h } = px
  const words = segments.flatMap((s) => s.words)
  const times = words.filter((x) => CLOCK.test(x.text)).map((x) => x.box)
  const { shapes, outer } = messageShapes(px)
  const timed = outer.filter((s) => times.some((t) => inside(t, s.box)))
  const said = outer.filter((s) => timed.some((t) => alike(t.colour, s.colour)))
  if (timed.length < 2 || said.length < 3) return
  const bubbles = said.map((s) => s.box)

  const near = (values: number[]) => values.filter((v, i) => values.findIndex((o) => Math.abs(o - v) <= 6) === i)
  const starts = near(bubbles.filter((b) => b.x < w * 0.2).map((b) => b.x)), ends = near(bubbles.filter((b) => b.x + b.w > w * 0.8).map((b) => b.x + b.w))
  const least = w * 0.12, photos: Box[] = []
  // Something flat that is no message: a document, a scan or a white picture.
  for (const s of outer) if (!said.includes(s) && s.box.h > w * 0.12 && s.box.w > w * 0.25) photos.push(s.box)
  // The same inside a message, unless it is only the darker block of a quoted reply.
  for (const s of shapes) if (!outer.includes(s) && s.box.h > w * 0.22 && s.box.w > w * 0.25 && said.some((o) => covers(o.box, s.box) && !alike(o.colour, s.colour, 60))) photos.push(s.box)
  for (const [margin, side] of [...starts.map((x) => [x, 1] as const), ...ends.map((x) => [x, -1] as const)]) {
    for (const [from, to] of edgeRuns(px, margin, bubbles, least)) {
      let far = margin + side * w * 0.72
      for (let x = margin + side * w * 0.25; side > 0 ? x < w * 0.95 : x > w * 0.05; x += side * 3) {
        if (edgeRuns(px, Math.round(x), bubbles, (to - from) * 0.8).some(([a, b]) => Math.min(b, to) - Math.max(a, from) > (to - from) * 0.8)) { far = x; break }
      }
      // The corners are round, so the straight side begins a little below the top.
      photos.push({ x: Math.min(margin, far) - 4, y: from - 14, w: Math.abs(far - margin) + 8, h: to - from + 18 })
    }
  }
  const merged: Box[] = []
  for (const p of photos.filter((b) => b.y > h * 0.09)) {
    const i = merged.findIndex((m) => m.x < p.x + p.w && p.x < m.x + m.w && m.y < p.y + p.h + 40 && p.y < m.y + m.h + 40)
    if (i < 0) merged.push(p); else merged[i] = union([merged[i]!, p])
  }

  const first = Math.min(...bubbles.map((b) => b.y), ...merged.map((b) => b.y))
  const strip = contactStrip(px, words, bubbles, Math.min(first, h * 0.16))
  return { bubbles, photos: merged, ...strip, artwork: hasArtwork(px, [...bubbles, ...merged], first) }
}

/** The share of its height that a cover is drawn beyond its box, as in `pad`. */
export const MARGIN = 0.22
/** How far down the contact bar reaches, as a share of the width. A message can start above that, scrolled up behind the bar. */
const BAR = 0.265

/** The name at the top, with room for the picture next to it. Only a strip with buttons or a picture counts as one. */
function contactStrip(px: Pixels, words: Word[], bubbles: Box[], below: number): Pick<ChatScreen, 'header' | 'title' | 'unreadHeader'> | undefined {
  const { width: w } = px
  const clear = words.filter((x) => x.conf > 55 && /\p{L}{2}|\d{4}/u.test(x.text) && !CLOCK.test(x.text) && x.box.y + x.box.h / 2 < below && !bubbles.some((b) => inside(x.box, b)))
  // The clock and the battery share a line of their own at the very top.
  const status = words.find((x) => CLOCK.test(x.text) && x.box.y < w * 0.13 && x.box.x < w * 0.3)
  const under = clear.filter((x) => !status || x.box.y > status.box.y + status.box.h)
  if (!under.length) {
    // Between the clock and the first message there is a picture or a name that the reader missed.
    const top = status ? status.box.y + status.box.h + 6 : 0
    const strip = { x: 0, y: top, w: w * 0.68, h: below - top - 6 }
    if (strip.h <= w * 0.07 || edgesIn(px, strip) <= 0.004) return
    // Covers are drawn with a margin, which must not reach the clock or the first message either.
    const inner = Math.max(strip.h, w * BAR - top) / (1 + MARGIN * 2)
    return { unreadHeader: { ...strip, y: top + inner * MARGIN, h: inner } }
  }
  const top = under.reduce((a, b) => (b.box.y < a.box.y ? b : a))
  const line = under.filter((x) => Math.abs(x.box.y - top.box.y) < top.box.h * 0.9)
  // A picture read as one tall letter must not make the whole strip grow with it.
  const size = Math.min(w * 0.05, Math.max(...line.map((x) => x.box.h)))
  const title = union(line.map((x) => x.box))
  const lower = under.filter((x) => x.box.y > title.y + size * 0.5 && x.box.y < title.y + size * 3 && x.box.h < size * 1.1)
  const all = union([title, ...lower.map((x) => x.box)])
  const beside = edgesIn(px, { x: Math.max(0, title.x - size * 5), y: title.y - size, w: size * 4.4, h: size * 3 })
  const buttons = edgesIn(px, { x: Math.max(title.x + title.w + size, w * 0.7), y: title.y - size, w: w * 0.28, h: size * 3 })
  if (beside < 0.012 && buttons < 0.012) return
  const centred = Math.abs(title.x + title.w / 2 - w / 2) < w * 0.06 && title.x > w * 0.25
  const x = Math.max(0, centred ? Math.min(all.x, w / 2 - size * 3) - size * 0.4 : all.x - size * 5)
  const y = Math.max(status ? status.box.y + status.box.h + 2 : 0, all.y - size * (centred ? 5 : 1.4))
  const right = centred ? Math.max(all.x + all.w, w / 2 + size * 3) + size * 0.4 : all.x + all.w + size * 0.4
  const pad = size * 0.35, end = all.y + all.h
  // The margin around the cover stops at the first message, but never uncovers what was read.
  const next = Math.max(w * BAR, Math.min(...bubbles.filter((b) => b.y >= end + size * 0.4).map((b) => b.y)))
  const tall = Math.max(end + size * 0.5, all.y + size * 2.3) - y
  return {
    header: { x, y, w: Math.min(w, right) - x, h: Math.max(end - y, Math.min(tall, (next - 2 - y) / (1 + MARGIN))) },
    title: { x: all.x - pad, y: all.y - pad, w: all.w + pad * 2, h: all.h + pad * 2 },
  }
}

/** The share of points where the picture changes sharply. */
export function edgesIn({ width, height, data }: Pixels, b: Box): number {
  let hits = 0, n = 0
  for (let y = Math.max(0, Math.floor(b.y)); y < Math.min(height - 2, b.y + b.h); y += 2) for (let x = Math.max(0, Math.floor(b.x)); x < Math.min(width - 2, b.x + b.w); x += 2) {
    const i = (y * width + x) * 4, r = i + 8, d = i + width * 8
    n++
    if (Math.abs(data[i + 1]! - data[r + 1]!) + Math.abs(data[i + 1]! - data[d + 1]!) > 42) hits++
  }
  return n ? hits / n : 0
}

function hasArtwork(px: Pixels, taken: Box[], from: number): boolean {
  const { width, height, data } = px, tones = new Map<number, number>()
  let n = 0
  for (let y = Math.floor(from); y < height * 0.92; y += 7) for (let x = 3; x < width; x += 7) {
    if (taken.some((b) => x > b.x - 24 && x < b.x + b.w + 24 && y > b.y - 12 && y < b.y + b.h + 12)) continue
    const i = (y * width + x) * 4, tone = ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3)
    tones.set(tone, (tones.get(tone) ?? 0) + 1); n++
  }
  // One or two shades make a plain background, even with a faint gradient.
  const common = [...tones.values()].sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0)
  return n > 50 && common / n < 0.9
}

/** Only the messages and the title, dark on white, in their places. Artwork that looks like letters is gone. */
export function cleanSheet(image: HTMLCanvasElement, parts: readonly Box[]): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = image.width
  out.height = image.height
  const from = image.getContext('2d', { willReadFrequently: true })!, to = out.getContext('2d', { willReadFrequently: true })!
  to.fillStyle = '#fff'
  to.fillRect(0, 0, out.width, out.height)
  for (const b of parts) {
    const x = Math.max(0, Math.round(b.x + 3)), y = Math.max(0, Math.round(b.y + 3))
    const w = Math.min(image.width - x, Math.round(b.w - 6)), h = Math.min(image.height - y, Math.round(b.h - 6))
    if (w < 5 || h < 5) continue
    to.putImageData(inkOnWhite(from.getImageData(x, y, w, h)), x, y)
    // Round corners let the artwork through, and its bits look like letters.
    const r = Math.min(h * 0.4, image.width * 0.035)
    for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) {
      to.beginPath(); to.moveTo(cx - dx, cy - dy); to.lineTo(cx + dx * r, cy - dy); to.lineTo(cx - dx, cy + dy * r); to.fill()
    }
  }
  return out
}

/** Text becomes dark on white, whatever its colours were. The commonest shade is taken for the background. */
export function inkOnWhite(area: ImageData): ImageData {
  const { data } = area, counts = new Uint32Array(256), light = new Uint8Array(data.length / 4)
  for (let i = 0; i < light.length; i++) { const v = (data[i * 4]! * 3 + data[i * 4 + 1]! * 6 + data[i * 4 + 2]!) / 10; light[i] = v; counts[light[i]!]!++ }
  let back = 0
  for (let v = 0; v < 256; v++) if (counts[v]! > counts[back]!) back = v
  let most = 1
  for (let v = 0, left = light.length * 0.004; v < 256; v++) { // ignore a few stray points
    const far = 255 - v, count = (back + far < 256 ? counts[back + far]! : 0) + (back - far >= 0 ? counts[back - far]! : 0)
    left -= count
    if (left < 0) { most = Math.max(40, far); break }
  }
  for (let i = 0; i < light.length; i++) {
    const v = 255 - Math.min(255, (Math.abs(light[i]! - back) / most) * 255)
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v
    data[i * 4 + 3] = 255
  }
  return area
}
