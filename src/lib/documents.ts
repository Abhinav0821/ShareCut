import type { Segment, Word } from './model.ts'

export const DOCUMENTS = ['Aadhaar', 'PAN card', 'Passport', 'Other ID or document'] as const
export type DocumentType = typeof DOCUMENTS[number]

export function documentType(segments: Segment[]): DocumentType {
  const text = segments.flatMap((s) => s.words.map((w) => w.text)).join(' ')
  if (/aadhaar|uidai|unique identification authority/i.test(text)) return 'Aadhaar'
  if (/permanent account number|\bPAN card\b|\b[A-Z]{5}\d{4}[A-Z]\b/i.test(text)) return 'PAN card'
  if (/\bpassport\b|P<[A-Z]{3}/i.test(text)) return 'Passport'
  return 'Other ID or document'
}

const DATE = /\b\d{1,2}([/.-])\d{1,2}\1(?:\d{4}|\d{2})\b|\b\d{4}-\d{2}-\d{2}\b/g

/** Whether a line holds a long number, even if some of its digits were read as letters. Dates and years are none. */
export function holdsNumber(line: string): boolean {
  const groups = line.replace(DATE, ',').match(/[A-Z0-9|]*\d[A-Z0-9|]*(?:[\s/-]{1,3}[A-Z0-9|]*\d[A-Z0-9|]*)*/gi) ?? []
  return groups.some((g) => {
    if (/^(?:19|20)\d{2}(?:[\s/-]+(?:19|20)\d{2})?$/.test(g)) return false
    const digits = g.replace(/\D/g, '').length, all = g.replace(/[^A-Z0-9|]/gi, '').length
    return digits >= 7 || (digits >= 4 && all >= 10) || g.split(/[\s/-]+/).some((t) => /[A-Z]/i.test(t) && t.length >= 6 && t.replace(/\D/g, '').length >= 4)
  })
}

/** The last digit of an Aadhaar number and of a VID follows from the others (Verhoeff), so a misread digit shows. */
export function digitsAddUp(number: string): boolean {
  const order = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4]
  const times = (a: number, b: number) => (a < 5 ? (b < 5 ? (a + b) % 5 : 5 + ((a + b - 5) % 5)) : b < 5 ? 5 + ((a - 5 - b + 5) % 5) : (a - b + 5) % 5)
  let sum = 0
  ;[...number].reverse().forEach((d, i) => {
    let n = Number(d)
    for (let k = 0; k < i % 8; k++) n = order[n]!
    sum = times(sum, n)
  })
  return sum === 0
}

/** The last digits of an Aadhaar number, a VID, or both on one line. Nothing if any part of the line is another number. */
function aadhaarIn(line: string): { number?: string; vid?: string; unsure?: boolean } | undefined {
  let number: string | undefined, vid: string | undefined
  let unsure = false
  const rest = line
    .replace(/\b(?:VID|Virtual\s*ID)\s*[:.]?\s*((?:\d[\s-]?){15}\d)(?![\s-]?\d|[A-Z])/i, (_, n: string) => { vid = n.slice(-4); unsure ||= !digitsAddUp(n.replace(/\D/g, '')); return ' ' })
    .replace(/(?<![A-Z0-9]|\d[\s-])(?:(?:\d[\s-]?){8}|(?:[xX*•][\s-]?){8})(\d{4})(?![\s-]?\d|[A-Z])/i, (all: string, n: string) => { number = n; unsure ||= /^[\d\s-]+$/.test(all) && !digitsAddUp(all.replace(/\D/g, '')); return ' ' })
  if ((!number && !vid) || holdsNumber(rest) || /\bVID\b/i.test(rest)) return
  return { number, vid, unsure }
}

/** What is printed on every card says nothing about its owner. */
const PRINTED = /\b(?:proof of (?:identity|citizenship)|citizenship|should be used|verification|authentication|offline XML|QR code|uidai|help@|www\.|1947)\b/i

/** The readable part of a line. Another script comes back as scraps of Latin letters that the reader itself doubts. */
function legible(words: Word[]): string {
  let from = 0, to = words.length
  while (from < to && words[from]!.conf < 45) from++
  while (to > from && words[to - 1]!.conf < 45) to--
  const kept = words.slice(from, to), text = kept.map((w) => w.text).join(' ')
  const sure = kept.reduce((sum, w) => sum + w.conf, 0) / (kept.length || 1)
  return sure >= 70 && (/\p{L}{3}|\d{2}/u.test(text) || /^[MF]$/.test(text)) ? text : ''
}

export function documentFields(segments: Segment[], type: DocumentType) {
  const rows = new Map<number, string[]>(), read = new Map<number, Word[]>()
  for (const s of segments) {
    const words = rows.get(s.row) ?? []
    words.push(...s.words.map((word) => word.text))
    rows.set(s.row, words)
    read.set(s.row, [...(read.get(s.row) ?? []), ...s.words])
  }
  const fields: { id: number; text: string; label: string }[] = []
  const seen = new Set<string>()
  for (const [id, words] of rows) {
    const line = words.join(' ')
    // A machine-readable line is never an exportable field, even if OCR splits it.
    if (/<{2,}|^[A-Z0-9]<[A-Z]{3}|[A-Z0-9<]{25,}/.test(line.replace(/\s/g, ''))) continue
    // Placeholders say nothing, and a partly hidden number is only offered as its last four digits.
    if (/\b[xX]{3,}\b/.test(line) && !/\d/.test(line)) continue
    const add = (text: string, label: string) => {
      const key = text.toLowerCase()
      if (!seen.has(key)) fields.push({ id: fields.length && fields.some((f) => f.id === id) ? id + 0.5 : id, text, label })
      seen.add(key)
    }
    if (type === 'Aadhaar') {
      const found = aadhaarIn(line)
      if (found) {
        const check = found.unsure ? ' · Check them, a digit may be misread' : ''
        if (found.number) add('Aadhaar ending in ' + found.number, 'Last four digits' + check)
        if (found.vid) add('VID ending in ' + found.vid, 'Partial VID' + check)
        continue
      }
      // A piece of a number that was read in parts.
      if (/^[\d\s-]+$/.test(line)) continue
    }
    if (/\b[xX]{3,}\b/.test(line) || /\bVID\b/i.test(line)) continue
    const pan = line.match(/\b[A-Z]{5}\d{4}[A-Z]\b/i)
    const passport = line.match(/\bpassport\s*(?:no\.?|number|#)?\s*[:#]?\s*([A-Z0-9-]{5,})\b/i) ?? line.match(/^([A-Z]\d{7})$/)
    if (type === 'PAN card' && pan) add('PAN ending in ' + pan[0].slice(-4), 'Partial PAN')
    else if (type === 'Passport' && passport && /\d/.test(passport[1]!)) add('Passport ending in ' + passport[1]!.slice(-4), 'Partial passport number')
    else if (holdsNumber(line)) {
      // One misread digit must not turn a whole number into ordinary text. With a label, its end is enough.
      const labelled = line.match(/^([\p{L}][\p{L}\s./]{2,30}?)[\s:.#-]+([A-Z0-9][A-Z0-9\s/-]*)$/iu)
      const end = labelled?.[2]!.replace(/[^A-Z0-9]/gi, '').slice(-4)
      if (labelled && end && /^\d{4}$/.test(end) && !/aadhaa?r|uid/i.test(line)) add(`${labelled[1]!.trim()} ending in ${end}`, 'Partial number')
    } else {
      const clean = legible(read.get(id)!)
      if (!clean || (type === 'Aadhaar' && (PRINTED.test(clean) || /^[\d\s-]+$/.test(clean)))) continue
      const label = /expir|valid (?:until|to)|date of expiration/i.test(clean) ? 'Expiry' :
        /birth|\bdob\b/i.test(new RegExp(DATE.source).test(clean) ? line : clean) ? 'Date of birth' : /address/i.test(clean) ? 'Address' :
        /\bname\b/i.test(clean) ? 'Name' : 'Text'
      // Both languages stand on one line of an ID, and only the English label can be read.
      const born = label === 'Date of birth' ? clean.match(/\b(?:DOB|date of birth|year of birth)\b.*$/i)?.[0] ?? `DOB: ${clean.match(DATE)?.[0] ?? clean}` : undefined
      add(born ?? clean, label)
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
