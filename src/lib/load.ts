const MAX_SIDE = 4000
const MAX_PIXELS = 9_000_000

export async function loadImage(file: Blob, pixels = MAX_PIXELS): Promise<HTMLCanvasElement> {
  // Some pickers give no type at all, so only a wrong one is refused; decoding has the last word.
  if (file.type && !file.type.startsWith('image/')) throw new Error('That file isn’t a picture. Try a PNG or JPG screenshot.')
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('This browser can’t open that picture. Try a PNG or JPG.') }
  const { width, height } = bitmap
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(pixels / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = '#fff' // transparent screenshots would otherwise hide text from the reader
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}
