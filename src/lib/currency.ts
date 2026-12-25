import type { Box } from './model.ts'

export const SIGNS = ['₹', '$', '€', '£', '¥'] as const
export type Sign = (typeof SIGNS)[number]
const FONTS = ['system-ui, sans-serif', 'Arial, sans-serif', 'Verdana, sans-serif', 'Georgia, serif', 'monospace']
const N = 24

/** A character's shape in a square of its own, softened a little so that fonts need not match exactly. */
interface Shape { at: Float32Array; wide: number }

function shapeOf(ink: Float32Array, width: number, b: Box): Shape {
  const at = new Float32Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const x0 = b.x + (x / N) * b.w, x1 = b.x + ((x + 1) / N) * b.w, y0 = b.y + (y / N) * b.h, y1 = b.y + ((y + 1) / N) * b.h
    let sum = 0, n = 0
    for (let v = Math.floor(y0); v < Math.max(y1, Math.floor(y0) + 1); v++) for (let u = Math.floor(x0); u < Math.max(x1, Math.floor(x0) + 1); u++) { sum += ink[v * width + u] ?? 0; n++ }
    at[y * N + x] = sum / n
  }
  const soft = new Float32Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sum = 0, n = 0
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const q = at[(y + v) * N + x + u]
      if (x + u < 0 || x + u >= N || q === undefined) continue
      const weight = u && v ? 1 : u || v ? 2 : 4
      sum += q * weight; n += weight
    }
    soft[y * N + x] = sum / n
  }
  const mean = soft.reduce((a, b) => a + b, 0) / soft.length
  const size = Math.sqrt(soft.reduce((a, v) => a + (v - mean) ** 2, 0)) || 1
  return { at: soft.map((v) => (v - mean) / size), wide: b.w / b.h }
}

/** How strongly each pixel differs from the background, from 0 to 1. */
export function inkOf({ data }: ImageData): Float32Array {
  const counts = new Map<number, number>(), light = new Float32Array(data.length / 4)
  for (let i = 0; i < light.length; i++) {
    light[i] = data[i * 4]! * 0.3 + data[i * 4 + 1]! * 0.6 + data[i * 4 + 2]! * 0.1
    const k = light[i]! >> 2
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const back = [...counts].sort((a, b) => b[1] - a[1])[0]![0] * 4 + 2
  let most = 30
  for (const v of light) most = Math.max(most, Math.abs(v - back))
  return light.map((v) => { const d = Math.abs(v - back) / most; return d < 0.18 ? 0 : d })
}

/** Separate characters from left to right. */
export function charactersIn(ink: Float32Array, width: number, height: number): Box[] {
  const out: Box[] = []
  let from = -1
  for (let x = 0; x <= width; x++) {
    let on = false
    if (x < width) for (let y = 0; y < height; y++) if (ink[y * width + x]! > 0.35) { on = true; break }
    if (on && from < 0) from = x
    if (on || from < 0) continue
    let top = height, bottom = -1
    for (let y = 0; y < height; y++) for (let u = from; u < x; u++) if (ink[y * width + u]! > 0.35) { top = Math.min(top, y); bottom = y; break }
    out.push({ x: from, y: top, w: x - from, h: bottom - top + 1 })
    from = -1
  }
  return out
}

let known: { char: string; shape: Shape }[] | undefined
function templates() {
  if (known) return known
  const c = document.createElement('canvas')
  c.width = 120; c.height = 120
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  known = []
  for (const family of FONTS) for (const weight of [400, 700]) for (const char of [...SIGNS, ...'0123456789']) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 120, 120)
    ctx.fillStyle = '#000'; ctx.font = `${weight} 72px ${family}`
    ctx.fillText(char, 24, 88)
    const ink = inkOf(ctx.getImageData(0, 0, 120, 120)), parts = charactersIn(ink, 120, 120)
    if (parts.length === 1) known.push({ char, shape: shapeOf(ink, 120, parts[0]!) })
  }
  return known
}

/** How much the character looks like each currency sign and like a digit, from 0 to 1. */
export function likeness(ink: Float32Array, width: number, box: Box): { sign: Record<Sign, number>; digit: number } {
  const shape = shapeOf(ink, width, box)
  const best = new Map<string, number>()
  for (const t of templates()) {
    let dot = 0
    for (let i = 0; i < N * N; i++) dot += t.shape.at[i]! * shape.at[i]!
    const score = dot - Math.min(0.3, Math.abs(Math.log(t.shape.wide / shape.wide)) * 0.25)
    best.set(t.char, Math.max(best.get(t.char) ?? -1, score))
  }
  return { sign: Object.fromEntries(SIGNS.map((s) => [s, best.get(s) ?? -1])) as Record<Sign, number>, digit: Math.max(...[...'0123456789'].map((d) => best.get(d) ?? -1)) }
}
