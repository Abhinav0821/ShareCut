import { CLOCK, chatScreen, likelyBubbles, cleanSheet, edgesIn, inside, inkOnWhite, flatShapes, covers, type ChatScreen, type Pixels } from './chatscreen.ts'
import { everyday } from './common.ts'
import { FIRST_NAMES, detect } from './detect.ts'
import { union, type Box, type Region, type Segment, type Word } from './model.ts'
import { recheckMoney } from './money.ts'
import { layout, readImage, readLine } from './ocr.ts'
import { findPictures, overlaps, withPictures } from './pictures.ts'
import { lookOf } from './wallpaper.ts'

/** Where the words of a chat are. The finished copy is read back in the same places, without the artwork. */
const places = new WeakMap<HTMLCanvasElement, Box[]>()
/** What the reader made of the untouched picture, before anything was corrected. */
const firstReadings = new WeakMap<HTMLCanvasElement, Segment[]>()
export const firstReading = (image: HTMLCanvasElement) => firstReadings.get(image)

const grown = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + by * 2, h: b.h + by * 2 })
const textOf = (words: Word[]) => words.map((w) => w.text).join(' ')

/** Reads a copy that has the same size and layout as `original`. */
export async function readLike(original: HTMLCanvasElement, copy: HTMLCanvasElement): Promise<Segment[]> {
  const parts = places.get(original)
  if (!parts) return readImage(copy)
  const sheet = cleanSheet(copy, parts), read = await readImage(sheet)
  sheet.width = sheet.height = 0
  return read
}

/** Everything on a screenshot, as regions: words, pictures, contact details and whatever needs a look from the user. */
export async function screenRegions(image: HTMLCanvasElement, raw: Segment[]): Promise<Region[]> {
  const px = image.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, image.width, image.height)
  let chat = chatScreen(px, raw)
  if (!chat) {
    const shapes = likelyBubbles(px)
    if (shapes.length) {
      const sheet = cleanSheet(image, shapes)
      chat = chatScreen(px, [...raw.map((s) => ({ ...s, words: s.words.filter((w) => !shapes.some((b) => inside(w.box, b))) })).filter((s) => s.words.length), ...await readImage(sheet)])
      sheet.width = sheet.height = 0
    }
  }
  if (chat) return chatRegions(image, px, raw, chat)
  firstReadings.set(image, raw)
  const { words, pictures } = withPictures(image, detect(await recheckMoney(image, maskedDigits(px, raw))))
  if (!words.length && !pictures.length) return []
  const actions = await orderButtons(image, px, words, pictures)
  return customerPictures(px, [...words, ...pictures.filter((p) => !actions.some((b) => covers(b, p.box)))])
}

/** A wide, solid action button can have colourful edges around its lettering. */
async function orderButtons(image: HTMLCanvasElement, px: Pixels, words: Region[], pictures: Region[]): Promise<Box[]> {
  const action = /\b(?:reorder|repeat order)\b/i
  if (!pictures.some((p) => p.box.y > px.height * 0.8)) return []
  const buttons: Box[] = []
  for (const { box } of flatShapes(px)) {
    if (box.y < px.height * 0.8 || box.w < px.width * 0.65 || box.h > px.height * 0.1) continue
    const labels = words.filter((r) => inside(r.box, box))
    if (labels.some((r) => r.kind !== 'text' && r.kind !== 'unclear')) continue
    // Sparse OCR can skip the whole button. Read the button separately before excluding any picture.
    if (!labels.some((r) => action.test(r.text))) {
      const crop = document.createElement('canvas')
      crop.width = box.w
      crop.height = box.h
      const ctx = crop.getContext('2d')!
      ctx.putImageData(inkOnWhite(image.getContext('2d')!.getImageData(box.x, box.y, box.w, box.h)), 0, 0)
      const lines = await readImage(crop)
      crop.width = crop.height = 0
      if (!lines.some((s) => action.test(textOf(s.words)))) continue
    }
    buttons.push(grown(box, px.width / 50))
  }
  return buttons
}

async function chatRegions(image: HTMLCanvasElement, px: Pixels, raw: Segment[], chat: ChatScreen): Promise<Region[]> {
  const { bubbles, photos, header, title, unreadHeader, artwork } = chat
  const elsewhere = raw.flatMap((s) => s.words).filter((w) =>
    (w.conf > 70 && /[\p{L}\p{N}]{2}/u.test(w.text)) && ![...bubbles, ...photos, ...(header ? [header] : []), ...(unreadHeader ? [unreadHeader] : [])].some((b) => inside(w.box, b)))
  const outside = elsewhere.map((w) => grown(w.box, w.box.h * 0.4))
  const parts = [...bubbles, ...(title ? [title] : []), ...outside]
  places.set(image, parts)
  const sheet = cleanSheet(image, parts)
  const read = await readImage(sheet)
  firstReadings.set(image, read)
  const words = read.flatMap((s) => s.words).filter((w, i, all) => {
    // The ticks after the time are read as stray letters.
    const before = all[i - 1]
    return !(w.conf < 60 && before && CLOCK.test(before.text) && Math.abs(before.box.y - w.box.y) < w.box.h) && !(w.conf < 35 && w.text.length < 3)
  })
  const named = title ? words.filter((w) => inside(w.box, title)) : []
  const body = words.filter((w) => !named.includes(w))
  const silent: Region[] = []
  // One or two characters are easily missed on a full page, so a message without words gets a look of its own.
  for (const b of bubbles) {
    const here = body.filter((w) => inside(w.box, b))
    const stamp = here.filter((w) => CLOCK.test(w.text) || /^[AP]M$/i.test(w.text))
    const content = here.filter((w) => !stamp.includes(w))
    const short = content.length === 1 && /^\d{1,2}$/.test(content[0]!.text)
    if (content.length && !short) continue
    const box = { x: b.x + image.width * 0.015, y: b.y + 5, w: (stamp.length ? Math.min(...stamp.map((w) => w.box.x)) - 4 : b.x + b.w) - b.x - image.width * 0.015, h: b.h - 10 }
    if (box.w < 8 || edgesIn(px, box) < 0.004) continue
    const found = await readAlone(sheet, box, short ? '0123456789' : '')
    if (short) body.splice(body.indexOf(content[0]!), 1)
    if (found.word) body.push(found.word)
    else silent.push({ id: '', kind: 'text', text: 'a message', row: 0, box: found.box, doubt: 'message' })
  }
  if (title && !named.some((w) => w.conf > 60)) {
    const { word } = await readAlone(sheet, title)
    if (word) named.push(word)
  }
  sheet.width = sheet.height = 0

  const regions = detect(await recheckMoney(image, maskedDigits(px, chatContacts(layout(body), textOf(named.filter((w) => w.conf > 60))))))
    .map((r): Region => (photos.some((p) => inside(r.box, p)) ? { ...r, kind: 'unclear' } : r))
  const add = (r: Omit<Region, 'id' | 'row'>, letter = 'r') => {
    const same = regions.filter((o) => o.id[0] === letter).length
    regions.push({ ...r, id: letter + same, row: letter === 'p' ? 4000 + same : Math.max(-1, ...regions.filter((o) => o.row < 4000).map((o) => o.row)) + 1 })
  }
  for (const s of silent) add(s)
  if (header) {
    const clear = named.filter((w) => w.conf > 60)
    add({ kind: 'name', text: textOf(clear) || 'the contact', box: header, ...(!clear.length && { doubt: 'contact' as const }) })
  } else if (unreadHeader) add({ kind: 'unclear', text: 'the contact', box: unreadHeader, doubt: 'contact' })

  const tile = image.width / 50
  const lines = bubbles.map((b) => ({ b, words: body.filter((w) => inside(w.box, b)) }))
  // Each message is searched by itself, so that a picture in it never runs together with the artwork next to it.
  // Outside the messages, only sent pictures count. Anything else there is the background.
  for (const at of lines) for (const found of inOnePiece(findPictures(image, regions, at.b).map((p) => p.box), at.words)) {
    if (photos.some((o) => overlaps(o, found))) continue
    const box = clearOf(within(grown(found, tile * 0.6), at.b), at.words.filter(real).map((w) => w.box), tile * 2.1)
    // What is left at the edge of a message is artwork that shows around it.
    if (Math.min(box.w, box.h) <= tile * 4) continue
    // What was read inside a picture is part of it, and must not come back when only the words are sent.
    regions.forEach((r, i) => { if (r.id[0] === 'r' && r.kind !== 'unclear' && inside(r.box, box)) regions[i] = { ...r, kind: 'unclear' } })
    add({ kind: 'picture', text: 'picture', box }, 'p')
  }
  for (const photo of photos) {
    // Include the rounded corners outside the detected straight edge, but keep captions readable.
    const margin = Math.ceil(image.width / 120)
    // Forwarded screenshots can have an avatar just outside the detected text block.
    // A second aligned screenshot may start above the first readable row of its quote.
    const above = photos.find((p) => p !== photo && Math.abs(p.x - photo.x) < tile &&
      Math.abs(p.w - photo.w) < tile * 2 && photo.y > p.y + p.h && photo.y - p.y - p.h < tile * 8)
    const expanded = grown(photo, margin)
    if (photo.x > image.width * 0.2 && photo.w > image.width * 0.45) {
      const left = Math.min(photo.x, tile * 4)
      expanded.x -= left
      expanded.w += left
    }
    if (above && !bubbles.some((b) => b.y >= above.y + above.h && b.y + b.h <= photo.y && b.h > tile * 2 && b.w > tile * 5)) {
      const top = above.y + above.h
      expanded.h += expanded.y - top
      expanded.y = top
    }
    const box = clearOf(expanded, body.filter((w) => real(w) && !inside(w.box, expanded)).map((w) => w.box), margin * 2)
    // OCR can also read part of the attachment outside its detected inner rectangle.
    regions.forEach((r, i) => {
      if (r.kind !== 'picture' && inside(r.box, box)) regions[i] = { ...r, kind: 'unclear' }
    })
    add({ kind: 'picture', text: 'picture', box }, 'p')
  }
  if (artwork) {
    const around = [...bubbles, ...photos, ...outside, ...(header ? [header] : []), ...(unreadHeader ? [unreadHeader] : [])]
    add({ kind: 'picture', text: 'background', box: { x: 0, y: 0, w: image.width, h: image.height }, around, look: lookOf(px, around) }, 'p')
  }
  return regions
}

/** First names that are also words, so in small letters they say nothing. */
const ALSO_WORDS = /^(?:will|jan|mark|grace|victor|jack|may|jean|sam|dev|suman|harsh|yash)$/
const BEFORE_NAME = /^(?:with|ask|asked|tell|told|call|called|text|texted|message|meet|met|contact|hi|hey|hello)$/i
const AFTER_NAME = /^(?:said|says|told|asked|called|texted|replied|didn['’]?t|isn['’]?t|wasn['’]?t)$/i

/**
 * People write names in small letters in a chat. A known first name is one wherever it stands. Another word that is not
 * an everyday one may be a name if it stands where names do. Either way it is covered and the user is asked.
 */
export function chatContacts(segments: Segment[], title = ''): Segment[] {
  const plain = (w?: Word) => (w?.text ?? '').replace(/['’]s\b/, '').replace(/[^\p{L}]/gu, '')
  const known = new Set(title.split(/\s+/).filter((w) => /^\p{Lu}\p{Ll}/u.test(w)).map((w) => w.toLowerCase().replace(/[^\p{L}]/gu, '')).filter((w) => w.length > 2 && !everyday(w) && !ALSO_WORDS.test(w)))
  const name = (w: Word, i: number, all: Word[]): boolean => {
    if (w.doubt || !/^\p{L}{3,}(?:['’]s)?[,.!?]*$/u.test(w.text)) return false
    const word = plain(w), bare = word.toLowerCase(), small = word === bare
    if (known.has(bare)) return true
    if (FIRST_NAMES.has(bare)) return small && !ALSO_WORDS.test(bare)
    // A capital at the start of a message says nothing, and all capitals is shouting.
    if (w.conf <= 60 || everyday(bare) || (!small && (i === 0 || !/^\p{Lu}\p{Ll}+$/u.test(word)))) return false
    const before = plain(all[i - 1]), after = plain(all[i + 1]), later = plain(all[i + 2])
    return BEFORE_NAME.test(before) || AFTER_NAME.test(all[i + 1]?.text ?? '') || /^ne$/i.test(after) ||
      (/^to$/i.test(before) && /^(?:spoke|spoken|talk|talked|talking|speak|speaking)$/i.test(plain(all[i - 2]))) ||
      (/^and$/i.test(before) && /^(?:me|i|you|he|she|him|her)$/i.test(plain(all[i - 2]))) || (/^and$/i.test(after) && /^(?:me|i)$/i.test(later)) ||
      (/^(?:is|was|will)$/i.test(after) && /^(?:coming|going|here|asking|waiting|sick|late|calling|sleeping|leaving|joining|angry|upset|busy|come|bring|join|call|tell)$/i.test(later)) ||
      (/^(?:ko|se)$/i.test(after) && /^(?:bol|bolo|bata|batao|puch|pucho|poocho|call|bhej|bhejo|de|dedo|bula|bulao|baat|mil|milna|mila)/i.test(later))
  }
  // Once a word is known to be a name, it is one in every message.
  for (const { words } of segments) words.forEach((w, i) => { if (name(w, i, words)) known.add(plain(w).toLowerCase()) })
  return segments.map((s) => ({ ...s, words: s.words.map((w, i): Word => (name(w, i, s.words) ? { ...w, doubt: 'contact' } : w)) }))
}

/** Dots that hide part of a number are often not read at all. What is left is two short numbers with something drawn between them. */
export function maskedDigits(px: Pixels, segments: Segment[]): Segment[] {
  const words = segments.flatMap((s) => s.words), dots: Word[] = []
  for (const row of new Set(segments.map((s) => s.row))) {
    const line = segments.filter((s) => s.row === row).flatMap((s) => s.words)
    line.forEach((a, i) => {
      const b = line[i + 1], h = a.box.h, x = a.box.x + a.box.w
      if (!b || !/^\+?\d{1,6}$/.test(a.text) || !/^\d{1,5}$/.test(b.text)) return
      const gap: Box = { x: x + h * 0.1, y: a.box.y, w: b.box.x - x - h * 0.2, h }
      if (gap.w < h * 1.2 || gap.w > h * 9 || edgesIn(px, gap) < 0.02) return
      const n = Math.max(2, Math.min(10, Math.round(gap.w / (h * 0.6))))
      dots.push({ text: '•'.repeat(Math.max(n, 8 - a.text.length - b.text.length)), conf: 90, box: gap })
    })
  }
  return dots.length ? layout([...words, ...dots]) : segments
}

const real = (w: Word) => w.conf > 80 && w.text.length > 1
/** Bits of a photo look like letters and split it up. Pieces with no real words between them belong together. */
function inOnePiece(boxes: Box[], words: Word[]): Box[] {
  const out = [...boxes]
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const both = union([out[i]!, out[j]!])
    if (words.some((w) => real(w) && inside(w.box, both))) continue
    out[i] = both
    out.splice(j, 1)
    j = i
  }
  return out
}

const within = (a: Box, b: Box): Box => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y)
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y }
}

/** Cuts one line out as tightly as its ink allows and reads it alone, twice as large. */
async function readAlone(sheet: HTMLCanvasElement, b: Box, only = ''): Promise<{ word?: Word; box: Box }> {
  const x0 = Math.max(0, Math.round(b.x)), y0 = Math.max(0, Math.round(b.y)), w = Math.round(b.w), h = Math.round(b.h)
  const { data } = sheet.getContext('2d', { willReadFrequently: true })!.getImageData(x0, y0, w, h)
  let left = w, right = -1, top = h, bottom = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4]! < 120) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y) }
  if (right < left) return { box: b }
  const box = { x: x0 + left, y: y0 + top, w: right - left + 1, h: bottom - top + 1 }
  const line = document.createElement('canvas'), scale = 48 / Math.min(48, Math.max(16, box.h)), pad = 24
  line.width = box.w * scale + pad * 2; line.height = box.h * scale + pad * 2
  const ctx = line.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, line.width, line.height)
  ctx.drawImage(sheet, box.x, box.y, box.w, box.h, pad, pad, box.w * scale, box.h * scale)
  const { text, conf } = await readLine(line, only)
  return conf > 50 && /[\p{L}\p{N}]/u.test(text) ? { word: { text: text.replace(/\s+/g, ' '), conf, box }, box } : { box }
}

/** Pulls the edge of a picture's cover back from the words next to it. Only the margin around the picture is given up. */
export function clearOf(box: Box, words: readonly Box[], margin: number): Box {
  let { x, y, w, h } = box
  for (const t of words) {
    if (!overlaps({ x, y, w, h }, t)) continue
    if (t.y > y && y + h - t.y <= margin) h = t.y - y - 1
    else if (t.y + t.h < y + h && t.y + t.h - y <= margin) { h -= t.y + t.h + 1 - y; y = t.y + t.h + 1 }
    else if (t.x > x && x + w - t.x <= margin) w = t.x - x - 1
    else if (t.x + t.w < x + w && t.x + t.w - x <= margin) { w -= t.x + t.w + 1 - x; x = t.x + t.w + 1 }
  }
  return { x, y, w, h }
}

/** A customer's picture is often grey or a plain figure, so it is looked for next to the name instead of by its colours. */
export function customerPictures(px: Pixels, regions: Region[]): Region[] {
  const added: Region[] = [], doubts = new Set<Region>()
  const pictures = regions.filter((r) => r.kind === 'picture')
  // The shapes in a picture are easily taken for a letter or two.
  const stray = (r: Region) => r.kind === 'unclear' || (r.kind === 'text' && r.text.length <= 3)
  for (const way of regions.filter((r) => r.kind === 'phone')) {
    const name = regions.find((r) => r.kind === 'name' && Math.abs(r.box.x - way.box.x) < way.box.h * 1.5 && r.box.y < way.box.y && way.box.y - r.box.y - r.box.h < way.box.h * 2)
    const block = name ? union([name.box, way.box]) : { ...way.box, y: way.box.y - way.box.h * 2, h: way.box.h * 3 }
    const tall = Math.max(block.h, way.box.h * 2.4)
    const beside: Box = { x: Math.max(0, block.x - tall * 2), y: Math.max(0, block.y - tall * 0.35), w: 0, h: tall * 1.7 }
    beside.w = block.x - way.box.h * 0.3 - beside.x
    if (beside.w < tall * 0.4 || regions.some((r) => r.kind !== 'picture' && !stray(r) && overlaps(r.box, beside))) continue
    const known = [...pictures, ...added].some((p) => overlaps(p.box, beside))
    const at = known ? undefined : contents(px, beside)
    // About as tall as it is wide, and as tall as the two lines beside it. A small icon is neither.
    if (at && at.w > tall * 0.55 && at.h > tall * 0.55 && at.w / at.h > 0.7 && at.w / at.h < 1.4) added.push({ id: '', kind: 'picture', text: 'picture', row: 0, box: grown(at, 3) })
    // A person's picture and number, but no name that could be read.
    if (!name && (known || at) && edgesIn(px, { x: way.box.x, y: block.y, w: way.box.w * 1.5, h: way.box.h * 1.7 }) > 0.02 &&
      !regions.some((r) => !stray(r) && r.kind !== 'picture' && r !== way && overlaps(r.box, { x: way.box.x, y: block.y, w: way.box.w * 1.5, h: way.box.h * 1.7 }))) doubts.add(way)
  }
  const words = regions.map((r): Region => {
    if (stray(r) && added.some((p) => inside(r.box, p.box))) return { ...r, kind: 'unclear' }
    if (!doubts.has(r)) return r
    const h = r.box.h
    return { ...r, doubt: 'contact', box: union([r.box, { x: r.box.x, y: Math.max(0, r.box.y - h * 2.1), w: Math.min(px.width - r.box.x, r.box.w * 2.2), h }]) }
  })
  return [...words, ...added.map((r, i) => ({ ...r, id: `p${pictures.length + i}`, row: 4000 + pictures.length + i }))]
}

/** The bounds of whatever stands out from the background in an area. */
function contents({ width, height, data }: Pixels, b: Box): Box | undefined {
  const counts = new Map<number, number>()
  const x0 = Math.floor(b.x), y0 = Math.floor(b.y), x1 = Math.min(width, Math.ceil(b.x + b.w)), y1 = Math.min(height, Math.ceil(b.y + b.h))
  const light = (x: number, y: number) => { const i = (y * width + x) * 4; return (data[i]! * 3 + data[i + 1]! * 6 + data[i + 2]!) / 10 }
  for (let y = y0; y < y1; y += 2) { const k = Math.round(light(x1 - 1, y) / 4); counts.set(k, (counts.get(k) ?? 0) + 1) }
  const back = [...counts].sort((a, c) => c[1] - a[1])[0]?.[0]
  if (back === undefined) return
  const on = (n: number, all: number) => n > Math.max(2, all * 0.06)
  const column = (x: number) => { let n = 0; for (let y = y0; y < y1; y += 2) if (Math.abs(light(x, y) - back * 4) > 16) n++; return n }
  let right = x1 - 1
  while (right > x0 && !on(column(right), (y1 - y0) / 2)) right--
  let left = right
  while (left > x0 && on(column(left - 1), (y1 - y0) / 2)) left--
  if (right - left < 8) return
  let top = y1, bottom = y0
  for (let y = y0; y < y1; y++) {
    let n = 0
    for (let x = left; x <= right; x += 2) if (Math.abs(light(x, y) - back * 4) > 16) n++
    if (on(n, (right - left) / 2)) { top = Math.min(top, y); bottom = Math.max(bottom, y) }
  }
  return bottom > top ? { x: left, y: top, w: right - left + 1, h: bottom - top + 1 } : undefined
}
