import type { Segment } from './model.ts'

export const DOCUMENTS = ['Aadhaar', 'PAN card', 'Passport', 'Other ID or document'] as const
export type DocumentType = typeof DOCUMENTS[number]

export function documentType(segments: Segment[]): DocumentType {
  const text = segments.flatMap((s) => s.words.map((w) => w.text)).join(' ')
  if (/aadhaar|uidai|unique identification authority/i.test(text)) return 'Aadhaar'
  if (/permanent account number|\bPAN card\b|\b[A-Z]{5}\d{4}[A-Z]\b/i.test(text)) return 'PAN card'
  if (/\bpassport\b|P<[A-Z]{3}/i.test(text)) return 'Passport'
  return 'Other ID or document'
}

export function documentFields(segments: Segment[], type: DocumentType) {
  const rows = new Map<number, string[]>()
  for (const s of segments) {
    const words = rows.get(s.row) ?? []
    words.push(...s.words.map((word) => word.text))
    rows.set(s.row, words)
  }
  const fields: { id: number; text: string; label: string }[] = []
  for (const [id, words] of rows) {
    const line = words.join(' ')
    // A machine-readable line is never an exportable field, even if OCR splits it.
    if (/<{2,}|^[A-Z0-9]<[A-Z]{3}|[A-Z0-9<]{25,}/.test(line.replace(/\s/g, ''))) continue
    const number = line.match(/(?:\d{4}|[xX*•]{4})[ -]?(?:\d{4}|[xX*•]{4})[ -]?(\d{4})\b/)
    const pan = line.match(/\b[A-Z]{5}\d{4}[A-Z]\b/i)
    const passport = line.match(/\b(?:passport\s*(?:no\.?|number|#)?\s*[:#]?\s*)([A-Z0-9-]{5,})\b/i)
    if (type === 'Aadhaar' && number) {
      fields.push({ id, text: 'Aadhaar ending in ' + number[1], label: 'Last four digits' })
    } else if (type === 'PAN card' && pan) {
      fields.push({ id, text: 'PAN ending in ' + pan[0].slice(-4), label: 'Partial PAN' })
    } else if (type === 'Passport' && passport && /[0-9]/.test(passport[1]!)) {
      fields.push({ id, text: 'Passport ending in ' + passport[1]!.slice(-4), label: 'Partial passport number' })
    } else {
      const label = /expir|valid (?:until|to)|date of expiration/i.test(line) ? 'Expiry' :
        /birth|\bdob\b/i.test(line) ? 'Date of birth' : /address/i.test(line) ? 'Address' :
        /\bname\b/i.test(line) ? 'Name' : 'Text'
      fields.push({ id, text: line, label })
    }
  }
  return fields
}

/** Only report whether a code was found. The payload is never displayed, retained or sent. */
export async function hasCode(image: HTMLCanvasElement): Promise<boolean> {
  const { BinaryBitmap, HybridBinarizer, MultiFormatReader, RGBLuminanceSource, NotFoundException } = await import('@zxing/library')
  const { width, height } = image
  const pixels = image.getContext('2d')!.getImageData(0, 0, width, height).data
  const gray = new Uint8ClampedArray(width * height)
  for (let i = 0; i < gray.length; i++) {
    const offset = i * 4
    gray[i] = (pixels[offset]! + pixels[offset + 1]! * 2 + pixels[offset + 2]!) / 4
  }
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, width, height)))
  try {
    new MultiFormatReader().decode(bitmap)
    return true
  } catch (e) {
    if (e instanceof NotFoundException) return false
    throw e
  }
}

/** The document export is a new text-only image. No source pixels are copied. */
export function documentCopy(lines: string[]) {
  const image = document.createElement('canvas')
  const ctx = image.getContext('2d')!
  ctx.font = '32px Arial'
  const width = Math.max(780, ...lines.map((line) => ctx.measureText(line).width + 96))
  if (width > 4000 || lines.length > 40) throw new Error('Choose fewer or shorter fields.')
  image.width = Math.ceil(width)
  image.height = 130 + lines.length * 62
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, image.width, image.height)
  ctx.fillStyle = '#22142a'
  ctx.font = 'bold 26px Arial'
  ctx.fillText('Redacted copy for sharing', 48, 52)
  ctx.font = '32px Arial'
  lines.forEach((line, i) => ctx.fillText(line, 48, 112 + i * 62))
  return image
}
