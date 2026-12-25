import type { Worker } from 'tesseract.js'
import { withoutGrid } from './grid.ts'
import { looksHindi, mergeHindi } from './hindi.ts'
import { union, type Segment, type Word } from './model.ts'

let onProgress: (p: number) => void = () => {}
type Language = 'eng' | 'hin'
const ready: Partial<Record<Language, Promise<Worker>>> = {}

/** The engine, its worker and language data are all served from this origin. */
function worker(language: Language = 'eng'): Promise<Worker> {
  const made = ready[language] ??= import('tesseract.js').then(({ createWorker }) =>
    createWorker(language, 1, {
      workerPath: `${location.origin}/ocr/worker.min.js`,
      corePath: `${location.origin}/ocr`,
      langPath: `${location.origin}/ocr`,
      workerBlobURL: false,
      logger: (m) => { if (m.status === 'recognizing text' && language === 'eng') onProgress(m.progress) },
    }),
  ).then(async (w) => {
    // Sparse layout: screenshots are scattered labels and values, not paragraphs.
    await w.setParameters({ tessedit_pageseg_mode: '11' as never })
    return w
  })
  made.catch(() => { delete ready[language] })
  return made
}

/** One reading at a time, because the page settings belong to the shared worker. */
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work)
  turn = next.catch(() => {})
  return next
}

export const warmUp = () => void worker().catch(() => {})

/** Groups loose words into visual rows, then splits a row wherever there is a wide gap. */
export function layout(words: Word[]): Segment[] {
  const rows: Word[][] = []
  for (const w of [...words].sort((a, b) => a.box.y + a.box.h / 2 - (b.box.y + b.box.h / 2))) {
    const mid = w.box.y + w.box.h / 2
    const row = rows.findLast((r) => {
      const b = union(r.map((x) => x.box))
      return mid > b.y && mid < b.y + b.h && Math.min(w.box.h, b.h) / Math.max(w.box.h, b.h) > 0.35
    })
    if (row) row.push(w)
    else rows.push([w])
  }
  return rows.flatMap((r, row) => {
    r.sort((a, b) => a.box.x - b.box.x)
    const height = [...r].sort((a, b) => a.box.h - b.box.h)[r.length >> 1]!.box.h
    const groups: Word[][] = [[]]
    r.forEach((w, i) => {
      const prev = r[i - 1]
      if (prev && w.box.x - (prev.box.x + prev.box.w) > height * 1.6) groups.push([])
      groups.at(-1)!.push(w)
    })
    return groups.map((g) => ({ row, words: g, box: union(g.map((w) => w.box)) }))
  })
}

/** `hindi` can decide from the English reading that a second one is not wanted. */
export async function readImage(image: HTMLCanvasElement, progress: (p: number) => void = () => {}, hindi: (english: Segment[]) => boolean = () => true): Promise<Segment[]> {
  // Tesseract wants roughly 30px capitals; small screenshots are enlarged for reading only.
  const scale = image.width < 1100 ? Math.min(3, 1300 / image.width) : 1
  const plain = withoutGrid(image)
  let source = plain
  if (scale > 1) {
    source = document.createElement('canvas')
    source.width = Math.round(image.width * scale)
    source.height = Math.round(image.height * scale)
    source.getContext('2d')!.drawImage(plain, 0, 0, source.width, source.height)
  }
  const read = async (language: Language) => {
    const { data } = await inTurn(async () => {
      const w = await worker(language)
      onProgress = progress
      return w.recognize(source, {}, { blocks: true, text: false })
    })
    return (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words)
      .filter((x) => x.text.trim() && /[\p{L}\p{N}#@$€£₹•*]/u.test(x.text))
      .map((x): Word => ({
        text: x.text.trim(), conf: x.confidence,
        box: { x: x.bbox.x0 / scale, y: x.bbox.y0 / scale, w: (x.bbox.x1 - x.bbox.x0) / scale, h: (x.bbox.y1 - x.bbox.y0) / scale },
      }))
  }
  const words = await read('eng')
  const pixels = plain.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, plain.width, plain.height)
  if (!looksHindi(pixels, words) || !hindi(layout(words))) return layout(words)
  // Without the Hindi data the English reading still stands.
  return layout(mergeHindi(words, await read('hin').catch(() => [])))
}

/** Reads one short line by itself, which works for text that is too small or too short to be found on a whole page. */
export const readLine = (line: HTMLCanvasElement, only = '') => inTurn(async () => {
  const w = await worker()
  onProgress = () => {}
  try {
    await w.setParameters({ tessedit_pageseg_mode: '7' as never, tessedit_char_whitelist: only })
    const { data } = await w.recognize(line)
    return { text: data.text.trim(), conf: data.confidence }
  } finally {
    await w.setParameters({ tessedit_pageseg_mode: '11' as never, tessedit_char_whitelist: '' })
  }
})
