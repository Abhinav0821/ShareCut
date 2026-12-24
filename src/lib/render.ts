import type { Kind } from '../../shared/types.ts'
import type { Segment, Region } from './model.ts'
import { readImage } from './ocr.ts'

export const pad = (r: Region) => {
  const p = r.kind === 'picture' || r.kind === 'manual' ? 0 : Math.max(2, r.box.h * 0.22)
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
      if (hidden.has(r.id) || r.kind === 'manual') continue
      const { x, y, w, h } = r.box
      ctx.drawImage(image, x, y, w, h, x, y, w, h)
    }
  } else {
    ctx.drawImage(image, 0, 0)
  }
  for (const r of regions) {
    if (!hidden.has(r.id)) continue
    const b = onlyVisible ? r.box : pad(r)
    ctx.fillRect(Math.floor(b.x), Math.floor(b.y), Math.ceil(b.w) + 1, Math.ceil(b.h) + 1)
  }
  return out
}

export const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not create the image.'))), 'image/png'))

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export interface ExportCheck { leaked: Region[]; lost: Region[] }

/** Identifying kinds worth hunting for a second copy of. "Total" appearing twice is not a leak. */
const TELLING: ReadonlySet<Kind> = new Set<Kind>(['name', 'phone', 'email', 'address', 'place', 'order', 'tracking', 'card', 'account', 'secret', 'username', 'link', 'ip'])

/**
 * Reads the finished picture again. A covered value counts as leaked if the same text can still be read
 * anywhere, which catches the classic miss: a name covered in one place and left in another.
 * OCR invents stray glyphs inside solid boxes, so matching the original value matters.
 */
export function compareExport(
  after: Segment[], regions: Region[], hidden: ReadonlySet<string>, evidence: string[], allRegions = regions,
): ExportCheck {
  const rows = new Map<number, string>()
  for (const s of after) rows.set(s.row, (rows.get(s.row) ?? '') + norm(s.words.map((w) => w.text).join('')))
  const legible = [...rows.values()]
  const words = after.flatMap((s) => s.words)
  const at = (r: Region) => words.filter((w) => {
    const cx = w.box.x + w.box.w / 2, cy = w.box.y + w.box.h / 2
    return cx > r.box.x - 4 && cx < r.box.x + r.box.w + 4 && cy > r.box.y - 4 && cy < r.box.y + r.box.h + 4
  }).map((w) => w.text).join(' ')
  const matches = (r: Region) => {
    const value = at(r)
    if (r.kind === 'amount' || r.kind === 'date' || r.kind === 'time') {
      const clean = (s: string) => s.toLowerCase().replace(/\s/g, '')
      return clean(value) === clean(r.text)
    }
    return !!norm(r.text) && norm(value) === norm(r.text)
  }
  return {
    leaked: allRegions.filter((r) => hidden.has(r.id) && TELLING.has(r.kind) && norm(r.text).length >= 4 && legible.some((t) => t.includes(norm(r.text)))),
    lost: regions.filter((r) => evidence.includes(r.id) && (hidden.has(r.id) || !matches(r))),
  }
}

export async function checkExport(
  shared: HTMLCanvasElement, regions: Region[], hidden: ReadonlySet<string>, evidence: string[], allRegions = regions,
) {
  return compareExport(await readImage(shared), regions, hidden, evidence, allRegions)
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
