import { detect } from '../src/lib/detect.ts'
import { deviceEngine, geminiEngine } from '../src/lib/engine.ts'
import { firstPass, type Box, type Region, type Segment } from '../src/lib/model.ts'
import { negotiate } from '../src/lib/negotiate.ts'
import { readImage } from '../src/lib/ocr.ts'
import { findPictures } from '../src/lib/pictures.ts'
import { pad } from '../src/lib/render.ts'
import { cases, type Truth } from './cases.ts'

/** What a category-based redactor does: match well-known formats, cover them, ignore everything else. */
const FORMATS = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)\s?)?\d{2,5}[\s-]\d{3,5}(?:[\s-]\d{3,5})?/g, /\b(?:\d[ -]?){13,19}\b/g,
  /(?:ending in|[•*]{2,})\s*\d{4}/g, /\b(?:sk|pk|ghp)[-_]\w{12,}/g, /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, /\b\d{9,18}\b/g,
  /\b\d{1,5}\s+(?:[A-Z]\w+\s+){1,2}(?:Street|Road|Lane|Avenue|Drive|Court|Terrace)\b.*/g,
]
function formatBoxes(segments: Segment[]): Box[] {
  return segments.flatMap((s) => {
    const text = s.words.map((w) => w.text).join(' ')
    const hits = FORMATS.flatMap((re) => [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length] as const))
    let at = 0
    return s.words.filter((w) => { const a = at; at += w.text.length + 1; return hits.some(([x, y]) => a < y && a + w.text.length > x) })
      .map((w) => pad({ id: '', kind: 'text', text: '', row: 0, box: w.box }))
  })
}

/** Fraction of a ground-truth box hidden, sampled on a grid so overlapping covers are not double counted. */
function coverage(t: Truth, covers: Box[]) {
  let hit = 0
  for (let i = 0; i < 60; i++) {
    const x = t.box.x + ((i + 0.5) / 60) * t.box.w, y = t.box.y + t.box.h / 2
    if (covers.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) hit++
  }
  return hit / 60
}

const boxes = (regions: Region[], hidden: ReadonlySet<string>) => regions.filter((r) => hidden.has(r.id)).map(pad)

async function run(part: number, of: number, gemini: boolean, limit: number) {
  const out = []
  for (const c of cases().slice(0, limit).filter((_, i) => i % of === part)) {
    const segments = await readImage(c.image)
    const words = detect(segments)
    const regions = [...words, ...findPictures(c.image, words)]
    const first = firstPass(regions, c.audience)
    const final = await negotiate({ regions, audience: c.audience, claim: c.claim, engine: gemini ? geminiEngine : deviceEngine })
    const score = (covers: Box[]) => c.truth.filter((t) => t.role !== 'plain').map((t) => ({ text: t.text, role: t.role, covered: coverage(t, covers) }))
    out.push({ id: c.id, family: c.family, rounds: final.rounds.length, formats: score(formatBoxes(segments)), firstPass: score(boxes(regions, first)), sharecut: score(boxes(regions, final.hidden)) })
  }
  return out
}
Object.assign(window, { run })
export type Result = Awaited<ReturnType<typeof run>>[number]
