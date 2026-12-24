/** Writing PDFs byte by byte, and finding older versions inside them. Neither needs a library. */

const encode = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255)

export function assemble(objects: (string | [dict: string, stream: Uint8Array])[], trailer = ''): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [encode('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')]
  let at = parts[0]!.length
  const push = (p: Uint8Array) => { parts.push(p); at += p.length }
  const offsets = objects.map((o, i) => {
    const start = at
    push(encode(`${i + 1} 0 obj\n`))
    if (typeof o === 'string') push(encode(o))
    else { push(encode(`<<${o[0]}/Length ${o[1].length}>>\nstream\n`)); push(o[1]); push(encode('\nendstream')) }
    push(encode('\nendobj\n'))
    return start
  })
  const xref = at
  push(encode(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${xref}\n%%EOF\n`))
  const out = new Uint8Array(at)
  let to = 0
  for (const p of parts) { out.set(p, to); to += p.length }
  return out
}

/** A finished page: a JPEG, its size in pixels, and the size of the paper in points. */
export interface FlatPage { jpeg: Uint8Array; width: number; height: number; paper: { w: number; h: number } }

/** The shared copy. Each page is one picture. There is no text, author, date or history to leave behind. */
export function writePictures(pages: readonly FlatPage[]): Uint8Array<ArrayBuffer> {
  const n = (x: number) => String(Math.round(x * 100) / 100)
  return assemble([
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`,
    ...pages.flatMap((p, i): (string | [string, Uint8Array])[] => [
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n(p.paper.w)} ${n(p.paper.h)}]/Contents ${4 + i * 3} 0 R/Resources<</XObject<</P ${5 + i * 3} 0 R>>>>>>`,
      ['', encode(`q ${n(p.paper.w)} 0 0 ${n(p.paper.h)} 0 0 cm /P Do Q`)],
      [`/Type/XObject/Subtype/Image/Width ${p.width}/Height ${p.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, p.jpeg],
    ]),
  ])
}

/**
 * Editors often save changes at the end of a PDF and leave the old file in front of them.
 * Every "%%EOF" that is not the last may be the end of a complete earlier version. Newest first.
 */
export function earlierVersions(bytes: Uint8Array<ArrayBuffer>, most = 3): Uint8Array<ArrayBuffer>[] {
  const mark = [37, 37, 69, 79, 70] // %%EOF
  const ends: number[] = []
  for (let i = bytes.indexOf(37); i >= 0 && i < bytes.length; i = bytes.indexOf(37, i + 1)) if (mark.every((b, k) => bytes[i + k] === b)) ends.push(i + 5)
  return ends.slice(0, -1).filter((end) => bytes.length - end > 200).slice(-most).reverse().map((end) => bytes.slice(0, end))
}

/** Lines of an earlier version whose words are not in the current one. */
export function onlyBefore(before: readonly string[], now: readonly string[]): string[] {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const left = new Set(now.flatMap(words))
  return [...new Set(before.map((s) => s.replace(/\s+/g, ' ').trim()))].filter((s) => words(s).some((w) => w.length > 1 && !left.has(w)))
}
