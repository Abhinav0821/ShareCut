import type { Pixels } from './chatscreen.ts'
import type { Box } from './model.ts'

/** The artwork behind a chat as a coarse grid of colours. Cells under a message are unknown. */
export interface Look { cols: number; cells: ([number, number, number] | null)[] }

const COLS = 48

export function lookOf({ width, height, data }: Pixels, around: readonly Box[]): Look {
  const size = width / COLS, rows = Math.floor(height / size), cells: Look['cells'] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) {
    const x = c * size, y = r * size
    if (around.some((b) => x < b.x + b.w + size && x + size > b.x - size && y < b.y + b.h + size && y + size > b.y - size)) { cells.push(null); continue }
    const sum: [number, number, number] = [0, 0, 0]
    let n = 0
    for (let v = Math.floor(y); v < y + size && v < height; v += 2) for (let u = Math.floor(x); u < x + size && u < width; u += 2, n++) {
      const at = (v * width + u) * 4
      for (const k of [0, 1, 2] as const) sum[k] += data[at + k]!
    }
    cells.push([sum[0] / n, sum[1] / n, sum[2] / n])
  }
  return { cols: COLS, cells }
}

/**
 * Whether two chats have the same picture behind them. It stays in one place on a phone, so the same spots are compared,
 * with a little room for a different crop. The plain pattern that every phone has says nothing and does not count.
 */
export function sameWallpaper(a: Look, b: Look): boolean {
  const height = (l: Look) => Math.floor(l.cells.length / l.cols)
  let best = 0
  for (let dy = -4; dy <= 4; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x: number[] = [], y: number[] = []
    for (let r = Math.max(0, -dy); r < Math.min(height(a), height(b) - dy); r++) for (let c = Math.max(0, -dx); c < Math.min(a.cols, b.cols - dx); c++) {
      const p = a.cells[r * a.cols + c], q = b.cells[(r + dy) * b.cols + c + dx]
      if (p && q) { x.push(...p); y.push(...q) }
    }
    if (x.length < 180) continue
    best = Math.max(best, likeness(x, y))
  }
  return best > 0.85
}

function likeness(x: number[], y: number[]): number {
  // Each colour by itself, or two chats would look alike because both are green.
  const means = (v: number[]) => [0, 1, 2].map((k) => v.reduce((s, n, i) => (i % 3 === k ? s + n : s), 0) / (v.length / 3))
  const mx = means(x), my = means(y)
  let xy = 0, xx = 0, yy = 0
  x.forEach((n, i) => { const p = n - mx[i % 3]!, q = y[i]! - my[i % 3]!; xy += p * q; xx += p * p; yy += q * q })
  // Seen from this far, a doodle pattern is one flat colour.
  if (Math.min(xx, yy) / x.length < 15 ** 2) return 0
  return xy / Math.sqrt(xx * yy)
}
