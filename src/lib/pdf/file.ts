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
export function versionEnds(bytes: Uint8Array): number[] {
  const mark = [37, 37, 69, 79, 70] // %%EOF
  const ends: number[] = []
  for (let i = bytes.indexOf(37); i >= 0; i = bytes.indexOf(37, i + 1)) if (mark.every((b, k) => bytes[i + k] === b)) ends.push(i + 5)
  // A file arranged for the web has a mark after its first part, which is not a version.
  const web = new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('/Linearized')
  return ends.slice(web ? 1 : 0, -1).filter((end) => bytes.length - end > 200).reverse()
}

const words = (s: string) => s.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean)

/** Which of the old words have no partner in the new text when both are read in order (Myers' diff). Undefined when too much changed to say. */
function dropped(old: readonly string[], now: readonly string[], most = 2000): Set<number> | undefined {
  let from = 0, end = old.length, stop = now.length
  while (from < end && from < stop && old[from] === now[from]) from++
  while (end > from && stop > from && old[end - 1] === now[stop - 1]) { end--; stop-- }
  const n = end - from, m = stop - from, size = Math.min(n + m, most)
  const reach = new Int32Array(2 * size + 3), at = size + 1
  const trail: Int32Array[] = []
  for (let d = 0; d <= size; d++) {
    trail.push(reach.slice(at - d - 1, at + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && reach[at + k - 1]! < reach[at + k + 1]!) ? reach[at + k + 1]! : reach[at + k - 1]! + 1
      while (x < n && x - k < m && old[from + x] === now[from + x - k]) x++
      reach[at + k] = x
      if (x < n || x - k < m) continue
      const gone = new Set<number>()
      for (let e = d, j = k; e > 0; e--) {
        const row = trail[e]!, mid = e + 1
        const added = j === -e || (j !== e && row[mid + j - 1]! < row[mid + j + 1]!)
        if (added) j++
        else { j--; gone.add(from + row[mid + j]!) }
      }
      return gone
    }
  }
}

/**
 * What an earlier version said that the current one does not. Order counts: a rearranged account number is made of
 * the same digits, and two swapped amounts are both still on the page, but neither says what it said before.
 */
export function onlyBefore(before: readonly string[], now: readonly string[]): string[] {
  const lines = before.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const old = lines.map(words), current = now.flatMap(words)
  // Editors break lines and words in different places. A passage is still there if its letters are, from the start of a word to the end of one.
  const text = current.join(''), edges = new Set([0])
  let length = 0
  for (const w of current) edges.add(length += w.length)
  const still = (passage: readonly string[]) => {
    const s = passage.join('')
    for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + 1)) if (edges.has(i) && edges.has(i + s.length)) return true
    return false
  }
  const gone = dropped(old.flat(), current)
  const found = new Set<string>()
  let start = 0, reported = false
  old.forEach((line, i) => {
    const changed = !gone || line.some((_, k) => gone.has(start + k))
    start += line.length
    const lost = !still(line)
    if (lost) found.add(lines[i]!)
    // The line survives somewhere, but not after the line it used to follow.
    else if (changed && i > 0 && !reported && !still([...old[i - 1]!, ...line])) found.add(`${lines[i - 1]} ${lines[i]}`)
    reported = lost
  })
  return [...found]
}
