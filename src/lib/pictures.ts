import { findCodes } from './codes.ts'
import type { Box, Region } from './model.ts'

/** Finds photo-like areas (avatars, maps, thumbnails) that OCR cannot read and therefore cannot vouch for. With an `area`, only inside it. */
export function findPictures(image: HTMLCanvasElement, regions: Region[], area?: Box): Region[] {
  const T = Math.max(12, Math.round(image.width / 50))
  const cols = Math.floor(image.width / T), rows = Math.floor(image.height / T)
  if (cols < 2 || rows < 2) return []
  const px = image.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, image.width, image.height).data
  const busy = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const box = { x: c * T, y: r * T, w: T, h: T }
    if (area && (box.x < area.x || box.y < area.y || box.x + T > area.x + area.w || box.y + T > area.y + area.h)) continue
    if (regions.some((g) => overlaps(box, g.box))) continue
    const colours = new Set<number>()
    for (let y = 0; y < T; y += 2) for (let x = 0; x < T; x += 2) {
      const i = ((r * T + y) * image.width + c * T + x) * 4
      const R = px[i]!, G = px[i + 1]!, B = px[i + 2]!
      // Greys are ignored so antialiased text and shadows do not count as pictures.
      if (Math.max(R, G, B) - Math.min(R, G, B) > 18) colours.add(((R >> 4) << 8) | ((G >> 4) << 4) | (B >> 4))
    }
    if (colours.size >= 7) busy[r * cols + c] = 1
  }
  const found: Region[] = []
  for (let i = 0; i < busy.length; i++) {
    if (!busy[i]) continue
    let n = 0, x0 = cols, x1 = 0, y0 = rows, y1 = 0
    const stack = [i]
    busy[i] = 0
    while (stack.length) {
      const k = stack.pop()!, c = k % cols, r = (k / cols) | 0
      n++; x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r)
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = c + dc, nr = r + dr, q = nr * cols + nc
        if (nc >= 0 && nr >= 0 && nc < cols && nr < rows && busy[q]) { busy[q] = 0; stack.push(q) }
      }
    }
    if (n < 4) continue
    const x = Math.max(0, (x0 - 0.5) * T), y = Math.max(0, (y0 - 0.5) * T)
    found.push({
      id: `p${found.length}`, kind: 'picture', text: 'picture', row: 4000 + found.length,
      box: { x, y, w: Math.min(image.width - x, (x1 - x0 + 2) * T), h: Math.min(image.height - y, (y1 - y0 + 2) * T) },
    })
  }
  return found
}

/** The words of a page together with its pictures and codes. What OCR read inside a code is noise. */
export function withPictures(image: HTMLCanvasElement, words: Region[]): { words: Region[]; pictures: Region[] } {
  const codes = findCodes(image.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, image.width, image.height))
  const kept = words.filter(({ box: b }) => !codes.some((c) => b.x + b.w / 2 > c.x && b.x + b.w / 2 < c.x + c.w && b.y + b.h / 2 > c.y && b.y + b.h / 2 < c.y + c.h))
  const pictures = findPictures(image, kept).filter((p) => !codes.some((c) => c.x <= p.box.x && c.y <= p.box.y && c.x + c.w >= p.box.x + p.box.w && c.y + c.h >= p.box.y + p.box.h))
  const at = (i: number) => ({ id: `p${i}`, row: 4000 + i })
  return { words: kept, pictures: [...pictures, ...codes.map((box): Region => ({ id: '', row: 0, kind: 'picture', text: 'picture', box }))].map((p, i) => ({ ...p, ...at(i) })) }
}

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
