import { detect } from './detect.ts'
import type { Kind } from '../../shared/types.ts'
import type { Segment, Region } from './model.ts'
import { readLike } from './screen.ts'
import { MARGIN } from './chatscreen.ts'

const PLAIN = '#8d8794'

export const pad = (r: Region) => {
  const p = r.kind === 'picture' || r.kind === 'manual' ? 0 : Math.max(2, r.box.h * MARGIN)
  // OCR sometimes drops the isolated first-person pronoun before a solo-duty statement.
  if (r.kind === 'text' && /^am the only\b/i.test(r.text)) {
    return { x: r.box.x - r.box.h, y: r.box.y - p, w: r.box.w + r.box.h + p, h: r.box.h + 2 * p }
  }
  return { x: r.box.x - p, y: r.box.y - p, w: r.box.w + p * 2, h: r.box.h + p * 2 }
}

/** Paints opaque covers into a fresh bitmap. Re-encoding also drops EXIF, GPS and any other metadata. */
export function renderShared(image: HTMLCanvasElement, regions: Region[], hidden: ReadonlySet<string>, onlyVisible = false): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = image.width
  out.height = image.height
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#1b1220'
  if (onlyVisible) {
    // A keep-only export must also exclude pixels the OCR never recognized.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, out.width, out.height)
    for (const r of regions) {
      if (hidden.has(r.id) || r.kind === 'manual' || r.around) continue
      const { x, y, w, h } = r.box
      ctx.drawImage(image, x, y, w, h, x, y, w, h)
    }
  } else {
    ctx.drawImage(image, 0, 0)
    for (const r of regions) if (r.around && hidden.has(r.id)) paintBackground(ctx, image, r)
  }
  for (const r of regions) {
    if (!hidden.has(r.id) || r.around) continue
    const b = onlyVisible ? r.box : pad(r)
    ctx.fillRect(Math.floor(b.x), Math.floor(b.y), Math.ceil(b.w) + 1, Math.ceil(b.h) + 1)
  }
  return out
}

/** Replaces the artwork behind a chat with one plain colour. The messages stay as they are. */
export function paintBackground(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, { box, around = [] }: Region) {
  ctx.save()
  ctx.fillStyle = PLAIN
  ctx.fillRect(box.x, box.y, box.w, box.h)
  for (const b of around) {
    const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y))
    const w = Math.min(image.width - x, Math.ceil(b.w)), h = Math.min(image.height - y, Math.ceil(b.h))
    if (w <= 0 || h <= 0) continue
    ctx.drawImage(image, x, y, w, h, x, y, w, h)
    const side = Math.floor(Math.min(image.width * 0.05, w / 2, h / 2))
    if (side < 4) continue
    const from = image.getContext('2d', { willReadFrequently: true })!
    for (const right of [false, true]) {
      const at = from.getImageData(right ? x + w - side : x, y, side, h)
      for (const [row, start, end] of outsideCorners(at, right)) ctx.fillRect(x + (right ? w - end : start), y + row, end - start, 1)
    }
  }
  ctx.restore()
}

/**
 * Messages have round corners, and the artwork shows in them. For one side of a message, gives the stretches of each row,
 * counted from the outer edge, that lie outside the round corner and are not the message's own colour. A tail stays.
 */
export function outsideCorners({ width: side, height: h, data }: { width: number; height: number; data: Uint8ClampedArray }, right: boolean): [number, number, number][] {
  const pixel = (d: number, row: number) => (row * side + (right ? side - 1 - d : d)) * 4
  const own = pixel(Math.min(side - 1, Math.ceil(side * 0.2)), h >> 1)
  const out: [number, number, number][] = []
  for (let k = 0; k < side; k++) for (const row of [k, h - 1 - k]) {
    const reach = Math.ceil(side - Math.sqrt(side * side - (side - k) ** 2))
    let start = -1
    for (let d = 0; d <= reach; d++) {
      const other = d < reach && [0, 1, 2].some((c) => Math.abs(data[pixel(d, row) + c]! - data[own + c]!) > 14)
      if (other && start < 0) start = d
      if (!other && start >= 0) { out.push([row, start, d]); start = -1 }
    }
  }
  return out
}

export const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not create the image.'))), 'image/png'))

const digitsOf = (s: string) => s.replace(/[^\d.]/g, '')
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export interface ExportCheck {
  leaked: Region[]; lost: Region[]
  pixelsOnly?: boolean
  /** Private details that only this second reading noticed. */
  missed: Region[]
}

/** Identifying kinds worth hunting for a second copy of. "Total" appearing twice is not a leak. */
const TELLING: ReadonlySet<Kind> = new Set<Kind>(['name', 'phone', 'email', 'address', 'place', 'order', 'tracking', 'card', 'account', 'secret', 'username', 'link', 'ip'])

/**
 * Reads the finished picture again. A covered value counts as leaked if the same text can still be read
 * anywhere, which catches the classic miss: a name covered in one place and left in another.
 * OCR invents stray glyphs inside solid boxes, so matching the original value matters.
 */
export function compareExport(
  after: Segment[], regions: Region[], hidden: ReadonlySet<string>, evidence: string[], allRegions = regions, before?: Segment[],
): ExportCheck {
  const rows = new Map<number, string>()
  for (const s of after) rows.set(s.row, (rows.get(s.row) ?? '') + norm(s.words.map((w) => w.text).join('')))
  const legible = [...rows.values()]
  const at = (r: Region, words = after.flatMap((s) => s.words)) => words.filter((w) => {
    const cx = w.box.x + w.box.w / 2, cy = w.box.y + w.box.h / 2
    return cx > r.box.x - 4 && cx < r.box.x + r.box.w + 4 && cy > r.box.y - 4 && cy < r.box.y + r.box.h + 4
  }).map((w) => w.text).join(' ')
  const matches = (r: Region) => {
    const value = at(r)
    // The reader has no rupee sign, so an amount is compared by its digits. The sign itself was never painted over.
    if (r.kind === 'amount') return digitsOf(value) === digitsOf(r.text) && !!digitsOf(value)
    if (r.kind === 'date' || r.kind === 'time') {
      const clean = (s: string) => s.toLowerCase().replace(/\s/g, '')
      return clean(value) === clean(r.text)
    }
    return !!norm(r.text) && norm(value) === norm(r.text)
  }
  // OCR can stumble over small print. Reading the same as on the untouched page shows that nothing was lost.
  const unchanged = (r: Region) => {
    if (!before) return false
    const value = norm(at(r))
    return !!value && value === norm(at(r, before.flatMap((s) => s.words)))
  }
  return {
    missed: missedIn(after, regions, hidden),
    leaked: allRegions.filter((r) => hidden.has(r.id) && TELLING.has(r.kind) && norm(r.text).length >= 4 && legible.some((t) => t.includes(norm(r.text)))),
    lost: regions.filter((r) => evidence.includes(r.id) && (hidden.has(r.id) || !(matches(r) || unchanged(r)))),
  }
}

/** Looks at the finished copy with fresh eyes: contact details that are readable there and that no region accounts for. */
function missedIn(after: Segment[], regions: Region[], hidden: ReadonlySet<string>): Region[] {
  const over = (a: Region['box'], b: Region['box']) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const covers = regions.filter((r) => hidden.has(r.id) && !r.around).map(pad)
  // Whatever seems to be written on or against a cover is only the edge of that cover.
  const clear = after.map((s) => ({ ...s, words: s.words.filter((w) => w.conf > 60 && !covers.some((c) => over(c, w.box))) })).filter((s) => s.words.length)
  return detect(clear).filter((r) => ['name', 'phone', 'email', 'address', 'card', 'account', 'secret'].includes(r.kind) && norm(r.text).length >= 4 &&
    // Shown on purpose, or already known to be something of that sort.
    !regions.some((o) => !hidden.has(o.id) && !o.around && over(o.box, r.box) && (o.kind !== 'text' || norm(o.text) === norm(r.text))))
}

const readings = new WeakMap<HTMLCanvasElement, { key: string; after: Segment[] }>()
/** Draws a page as it will be shared and reads it. A page whose covers have not changed is not read again. */
export async function readCopy(image: HTMLCanvasElement, regions: Region[], hidden: ReadonlySet<string>, onlyVisible = false): Promise<Segment[]> {
  const key = JSON.stringify([onlyVisible, regions.map((r) => [hidden.has(r.id), r.kind, r.box])])
  const known = readings.get(image)
  if (known?.key === key) return known.after
  const copy = renderShared(image, regions, hidden, onlyVisible)
  const after = await readLike(image, copy)
  copy.width = copy.height = 0
  readings.set(image, { key, after })
  return after
}

/** A cropped message can be too short for OCR. Check the actual pixels against the source. */
export function samePixels(original: HTMLCanvasElement, copy: HTMLCanvasElement, region: Region): boolean {
  const { x, y, w, h } = region.box
  const left = Math.floor(x), top = Math.floor(y)
  const width = Math.ceil(x + w) - left, height = Math.ceil(y + h) - top
  if (width <= 0 || height <= 0 || left < 0 || top < 0 || left + width > original.width || top + height > original.height) return false
  const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(left, top, width, height).data
  const before = pixels(original), after = pixels(copy)
  return before.every((v, i) => v === after[i])
}

/** A finished page of a PDF as a JPEG. The canvas is let go at once, because ten of them are too much for a phone. */
export async function toJpeg(c: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.92))
  c.width = c.height = 0
  if (!blob) throw new Error('This browser could not create the page.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** One PNG keeps the reviewed pair together and preserves each screenshot's native pixels. */
export function stackPictures(first: HTMLCanvasElement, second: HTMLCanvasElement) {
  const result = document.createElement('canvas')
  result.width = Math.max(first.width, second.width)
  result.height = first.height + second.height + 16
  const ctx = result.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, result.width, result.height)
  ctx.drawImage(first, Math.floor((result.width - first.width) / 2), 0)
  ctx.fillStyle = '#22142a'
  ctx.fillRect(0, first.height, result.width, 16)
  ctx.drawImage(second, Math.floor((result.width - second.width) / 2), first.height + 16)
  return result
}
