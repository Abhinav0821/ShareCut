interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/**
 * The borders of a table confuse the reader so much that it can skip every cell, and what it skips is never covered.
 * Erases long thin lines from the pixels if there are both upright and level ones. Returns whether there were.
 */
export function eraseGrid({ width: w, height: h, data }: Pixels): boolean {
  const light = new Uint8Array(w * h)
  for (let i = 0, p = 0; i < light.length; i++, p += 4) light[i] = (data[p]! * 3 + data[p + 1]! * 6 + data[p + 2]!) / 10
  const reach = Math.max(4, Math.round(w / 250) + 1)
  const lines = (along: number, across: number, step: number, side: number, least: number) => {
    const found: [number, number, number][] = []
    for (let a = reach; a < across - reach; a++) {
      let from = -1, last = -1
      const close = () => { if (from >= 0 && last - from >= least) found.push([a, from, last]); from = -1 }
      for (let k = 0; k < along; k++) {
        const i = a * side + k * step, v = light[i]!, one = light[i - side * reach]!, two = light[i + side * reach]!
        // Darker or lighter than what is on both sides of it, by a little for pale borders.
        if ((v < one - 18 && v < two - 18) || (v > one + 18 && v > two + 18)) { if (from < 0) from = k; last = k } else if (k - last > 3) close()
      }
      close()
    }
    return found
  }
  // Taller than the stem of any letter, and longer than an underlined word.
  const level = lines(w, h, 1, w, w * 0.25)
  if (!level.length) return false
  const upright = lines(h, w, w, 1, Math.max(50, w * 0.075))
  if (!upright.length) return false
  // Level lines go first, so that nothing is left of the places where lines cross. A corner
  // has a line on one side, so it is not counted above and the upright ones are taken a little further.
  const paint = (i: number, from: number) => { for (let c = 0; c < 3; c++) data[i * 4 + c] = data[from * 4 + c]! }
  for (const [y, from, to] of level) for (let x = from; x <= to; x++) paint(y * w + x, (y - reach) * w + x)
  for (const [x, from, to] of upright) for (let y = Math.max(0, from - reach); y <= Math.min(h - 1, to + reach); y++) paint(y * w + x, y * w + x - reach)
  return true
}

/** The same picture without the lines of a table, for reading only. Without such lines it is the picture itself. */
export function withoutGrid(image: HTMLCanvasElement): HTMLCanvasElement {
  const pixels = image.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, image.width, image.height)
  if (!eraseGrid(pixels)) return image
  const plain = document.createElement('canvas')
  plain.width = image.width
  plain.height = image.height
  plain.getContext('2d', { willReadFrequently: true })!.putImageData(pixels, 0, 0)
  return plain
}
