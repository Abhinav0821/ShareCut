import { union, type Box } from './model.ts'

interface Pixels { width: number; height: number; data: Uint8ClampedArray }
interface Eye { x: number; y: number; unit: number; hits: number }

/**
 * QR codes and barcodes. They are black and white like text, so the search for pictures passes over them, and OCR sees
 * noise at best. Yet a payment code holds an account and a parcel code an order. They only need finding, not reading.
 */
export function findCodes(px: Pixels): Box[] {
  const dark = darkOf(px)
  const out: Box[] = []
  for (const b of [...squares(dark, px.width, px.height), ...bars(dark, px.width, px.height)]) {
    const i = out.findIndex((o) => o.x < b.x + b.w && b.x < o.x + o.w && o.y < b.y + b.h && b.y < o.y + o.h)
    if (i < 0) out.push(b)
    else out[i] = union([out[i]!, b])
  }
  return out
}

function darkOf({ width, height, data }: Pixels): Uint8Array {
  const dark = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < dark.length; i++, p += 4) dark[i] = data[p]! * 3 + data[p + 1]! * 6 + data[p + 2]! < 1200 ? 1 : 0
  return dark
}

/** The corner mark of a QR code is dark, light, dark, light, dark in the proportion 1:1:3:1:1, across and down. */
const markUnit = (r: readonly number[]) => {
  const unit = (r[0]! + r[1]! + r[2]! + r[3]! + r[4]!) / 7
  return unit >= 1.5 && [0, 1, 3, 4].every((i) => Math.abs(r[i]! - unit) <= Math.max(1, unit * 0.55)) && Math.abs(r[2]! - unit * 3) <= Math.max(1.5, unit * 0.9) ? unit : 0
}

function squares(dark: Uint8Array, w: number, h: number): Box[] {
  const eyes: Eye[] = []
  const down = (x: number, y: number) => {
    const count = (from: number, step: number, value: number) => { let n = 0; for (let k = from; k >= 0 && k < h && dark[k * w + x] === value; k += step) n++; return n }
    const up = count(y, -1, 1), below = count(y + 1, 1, 1)
    const a = count(y - up, -1, 0), b = count(y - up - a, -1, 1), c = count(y + below + 1, 1, 0), d = count(y + below + 1 + c, 1, 1)
    const unit = markUnit([b, a, up + below, c, d])
    return unit && { unit, y: y - up + 1 + (up + below) / 2 }
  }
  for (let y = 0; y < h; y += 2) {
    const runs: number[] = []
    let start = 0
    for (let x = 1; x <= w; x++) {
      if (x < w && dark[y * w + x] === dark[y * w + x - 1]) continue
      runs.push(x - start)
      start = x
      if (runs.length < 5 || !dark[y * w + x - 1]) continue
      const last = runs.slice(-5), across = markUnit(last)
      if (!across) continue
      const cx = Math.round(x - last[4]! - last[3]! - last[2]! / 2), found = down(cx, y)
      if (!found || Math.abs(found.unit - across) > across * 0.35 + 0.5) continue
      const unit = (across + found.unit) / 2, near = eyes.find((e) => Math.hypot(e.x - cx, e.y - found.y) < unit * 2)
      if (near) near.hits++
      else eyes.push({ x: cx, y: found.y, unit, hits: 1 })
    }
  }
  const marks = eyes.filter((e) => e.hits > 1).slice(0, 60), out: Box[] = []
  // Three marks of one size make a right angle with two equal sides.
  for (const a of marks) for (const b of marks) for (const c of marks) {
    if (a === b || a === c || marks.indexOf(b) >= marks.indexOf(c)) continue
    const units = [a.unit, b.unit, c.unit], unit = (a.unit + b.unit + c.unit) / 3
    if (Math.max(...units) > Math.min(...units) * 1.4) continue
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - a.x, vy = c.y - a.y, p = Math.hypot(ux, uy), q = Math.hypot(vx, vy)
    if (p < unit * 11 || p > unit * 175 || Math.abs(p - q) > p * 0.12 || Math.abs(ux * vx + uy * vy) > p * q * 0.15) continue
    // Outside the two sides that join the marks there is a clear margin.
    const clear = ([[ux, uy, vx, vy, q], [vx, vy, ux, uy, p]] as const).every(([sx, sy, ox, oy, long]) => {
      let light = 0
      for (let i = 0; i < 40; i++) {
        const x = Math.round(a.x + (sx * i) / 39 - (ox / long) * unit * 4.5), y = Math.round(a.y + (sy * i) / 39 - (oy / long) * unit * 4.5)
        if (x < 0 || y < 0 || x >= w || y >= h || !dark[y * w + x]) light++
      }
      return light >= 36
    })
    if (!clear) continue
    const xs = [a.x, b.x, c.x, b.x + c.x - a.x], ys = [a.y, b.y, c.y, b.y + c.y - a.y], edge = unit * 5
    out.push(boxOf(Math.min(...xs) - edge, Math.min(...ys) - edge, Math.max(...xs) + edge, Math.max(...ys) + edge, w, h))
  }
  return out
}

/** Many thin upright lines that look the same a little further down. Letters never do that for so long. */
function bars(dark: Uint8Array, w: number, h: number): Box[] {
  const tall = Math.max(12, Math.round(w / 90)), step = Math.max(4, Math.round(tall / 2)), gap = Math.max(6, w * 0.02)
  const out: { x0: number; x1: number; y0: number; y1: number }[] = []
  for (let y = 0; y + tall < h; y += step) {
    let from = 0, turns = 0, last = 0, widths = new Map<number, number>()
    const close = (to: number) => {
      // Stripes and checks have one width. A barcode mixes several.
      if (turns >= 40 && Math.max(...[...widths].map(([k, n]) => n + (widths.get(k + 1) ?? 0) * (k > 5 ? 1 : 0))) < turns * 0.75) {
        let same = 0
        for (let x = from; x < to; x++) if (dark[y * w + x] === dark[(y + (tall >> 1)) * w + x] && dark[y * w + x] === dark[(y + tall) * w + x]) same++
        if (same / (to - from) > 0.93) {
          const above = out.find((b) => b.y1 >= y - 1 && b.x0 < to && from < b.x1)
          if (above) { above.x0 = Math.min(above.x0, from); above.x1 = Math.max(above.x1, to); above.y1 = y + tall } else out.push({ x0: from, x1: to, y0: y, y1: y + tall })
        }
      }
      turns = 0
      widths = new Map()
    }
    for (let x = 1; x < w; x++) {
      if (dark[y * w + x] === dark[y * w + x - 1]) continue
      if (x - last > gap) { close(last); from = x }
      else widths.set(x - last, (widths.get(x - last) ?? 0) + 1)
      turns++
      last = x
    }
    close(last)
  }
  return out.map((b) => boxOf(b.x0 - gap / 2, b.y0 - step, b.x1 + gap / 2, b.y1 + step, w, h))
}

const boxOf = (x0: number, y0: number, x1: number, y1: number, w: number, h: number): Box => {
  const x = Math.max(0, x0), y = Math.max(0, y0)
  return { x, y, w: Math.min(w, x1) - x, h: Math.min(h, y1) - y }
}
