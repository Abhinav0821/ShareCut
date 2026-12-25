import type { PDFDocumentProxy, PDFPageProxy, TextItem } from 'pdfjs-dist/types/src/display/api.js'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { type Box, type Segment, type Word } from '../model.ts'
import { plainDigits } from '../hindi.ts'
import { recheckMoney } from '../money.ts'
import { layout, readImage } from '../ocr.ts'
import { onlyBefore, versionEnds } from './file.ts'
import { gather, inspectField, type Leak, type PdfReport, type Scope } from './report.ts'
import { offPage, sift, turnFor, underCovers, wordsOf, type Pixels, type TextRun } from './words.ts'

export const MAX_PAGES = 10
/** How far back, and how many pages, earlier versions are compared. */
const MAX_VERSIONS = 3
const MAX_COMPARED = 200
const MAX_BYTES = 60 * 1024 * 1024

/** The file needs a password, or the last one was wrong. */
export class LockedPdf extends Error { constructor(readonly wrong: boolean) { super('This PDF is locked.') } }
/** More pages than can be checked at once. The user picks where to start. */
export class LongPdf extends Error { constructor(readonly pages: number) { super('This PDF is long.') } }

export interface PdfPage {
  image: HTMLCanvasElement
  segments: Segment[]
  /** What OCR made of the untouched page, to compare the finished copy with. */
  read: Segment[]
  paper: { w: number; h: number }
}
export interface OpenedPdf { pages: PdfPage[]; first: number; total: number; report: PdfReport }

export const isPdf = async (file: Blob) =>
  file.type === 'application/pdf' || /\.pdf$/i.test((file as File).name ?? '') ||
  (!file.type.startsWith('image/') && (await file.slice(0, 1024).text()).includes('%PDF-'))

/** pdf.js and its worker come from this origin, and only when somebody opens a PDF. */
const library = async () => {
  const js = await import('pdfjs-dist/legacy/build/pdf.mjs')
  js.GlobalWorkerOptions.workerSrc = workerUrl
  return js
}

async function load(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  const js = await library()
  const at = (dir: string) => `${location.origin}/pdf/${dir}/`
  const task = js.getDocument({
    data: bytes.slice(), password, verbosity: 0, enableXfa: false,
    cMapUrl: at('cmaps'), standardFontDataUrl: at('standard_fonts'), wasmUrl: at('wasm'), iccUrl: at('iccs'),
  })
  try { return await task.promise } catch (e) {
    void task.destroy()
    if ((e as Error).name === 'PasswordException') throw new LockedPdf((e as { code?: number }).code === js.PasswordResponses.INCORRECT_PASSWORD)
    throw new Error('This PDF can’t be opened. It may be damaged.')
  }
}

/** Large enough to read small print, small enough for ten pages to fit in a phone's memory. */
function scaleFor(page: PDFPageProxy, pages: number, rotation: number) {
  const { width, height } = page.getViewport({ scale: 1, rotation })
  return Math.min(1600 / width, 4, 4000 / Math.max(width, height), Math.sqrt(28_000_000 / pages / (width * height)), Math.sqrt(4_500_000 / (width * height)))
}

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}
/** Safari holds on to a canvas until it is told otherwise. */
export const release = (c: HTMLCanvasElement) => { c.width = c.height = 0 }

const measurer = () => {
  const ctx = canvasOf(1, 1).getContext('2d')!
  return (s: string, family: string) => { ctx.font = `100px ${family}`; return ctx.measureText(s).width }
}

async function readPage(doc: PDFDocumentProxy, number: number, index: number, pages: number, progress: (n: number) => void): Promise<{ page: PdfPage; leaks: Leak[]; links: string[] }> {
  const js = await library()
  const page = await doc.getPage(number)
  const content = await page.getTextContent()
  const runs = content.items.filter((i): i is TextItem => 'str' in i) as TextRun[]
  // A page of sideways text is turned upright, for the reader's sake and for OCR's.
  const rotation = (page.rotate + turnFor(runs, page.getViewport({ scale: 1 }).transform)) % 360
  const scale = scaleFor(page, pages, rotation)
  const viewport = page.getViewport({ scale, rotation })
  const width = Math.max(1, Math.round(viewport.width)), height = Math.max(1, Math.round(viewport.height))
  const { OPS } = js
  const TEXT = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])
  const FILL = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.rawFillPath])
  const PICTURE = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup])
  let pictures = false, shapes = false
  const draw = async (keep: (fn: number, args: unknown[] | null) => boolean, annotations = true) => {
    const canvas = canvasOf(width, height)
    const canvasContext = canvas.getContext('2d', { willReadFrequently: true })!
    await page.render({
      canvas: null, canvasContext, viewport, annotationMode: annotations ? js.AnnotationMode.ENABLE : js.AnnotationMode.DISABLE,
      operationsFilter: (i, list) => keep(list.fnArray[i]!, list.argsArray[i] as unknown[] | null),
    }).promise
    return canvas
  }
  const pixels = (c: HTMLCanvasElement): Pixels => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height)
  const isFill = (fn: number, args: unknown[] | null) => FILL.has(fn) || fn === OPS.shadingFill || (fn === OPS.constructPath && FILL.has(args?.[0] as number))

  const drawn: string[] = []
  let annotation = 0
  const image = await draw((fn, args) => {
    if (fn === OPS.beginAnnotation) annotation++
    else if (fn === OPS.endAnnotation) annotation--
    else if (fn === OPS.setTextMatrix || fn === OPS.moveText || fn === OPS.beginText) drawn.push(' ')
    else if (TEXT.has(fn) && !annotation) drawn.push(((args?.[0] ?? []) as ({ unicode?: string } | number)[]).map((g) => (typeof g === 'number' ? (g < -200 ? ' ' : '') : g?.unicode ?? '')).join(''))
    pictures ||= PICTURE.has(fn)
    shapes ||= isFill(fn, args)
    return true
  })
  const annotations = await page.getAnnotations({ intent: 'any' }) as Annotation[]
  const measure = measurer()
  const words = wordsOf(runs, viewport.transform, scale, (s, font) => measure(s, content.styles[font]?.fontFamily ?? 'sans-serif'))

  const read = await readImage(image, progress)
  const readWords = read.flatMap((s) => s.words)
  const shown = pixels(image)
  let visible: Word[] = readWords, leaks: Leak[] = []
  const outside = offPage(drawn, runs.map((r) => r.str).join('')).map((text): Leak => ({ how: 'cropped', image: index, text: text.slice(0, 300) }))
  if (words.length) {
    const plain = await draw((fn) => !TEXT.has(fn))
    const found = sift(words, shown, pixels(plain), readWords)
    release(plain)
    visible = found.visible
    leaks = gather(found.hidden, index)
  }
  leaks.push(...outside)
  // A scan can be covered too: a black shape on top of a picture that is still whole underneath.
  if (pictures && (shapes || annotations.length)) {
    const bare = await draw((fn, args) => !isFill(fn, args), false)
    const covered = underCovers(shown, pixels(bare)).filter((b) => !leaks.some((l) => l.box && touches(l.box, b)))
    for (const text of covered.length ? await readUnder(bare, covered) : []) leaks.push({ how: 'scan', image: index, ...text })
    release(bare)
  }

  for (const a of annotations) {
    const text = (a.contentsObj?.str ?? '').replace(/\s+/g, ' ').trim()
    if (a.subtype === 'Widget') {
      const [x1, y1, x2, y2] = a.rect
      const [left, top] = viewport.convertToViewportPoint(x1, y1)
      const [right, bottom] = viewport.convertToViewportPoint(x2, y2)
      const field = inspectField(a, [left, top, right, bottom], shown, readWords, index)
      if (field) leaks.push(field)
    } else if (a.subtype === 'FileAttachment') leaks.push({ how: 'file', image: index, text: a.file?.filename ?? 'A file' })
    // Text typed onto the page is already in plain view, unless the annotation is hidden.
    else if (text && a.subtype !== 'Popup' && a.subtype !== 'Link' && (a.subtype !== 'FreeText' || a.hidden || a.noView)) {
      leaks.push({ how: 'note', image: index, text, ...(a.titleObj?.str && { by: a.titleObj.str }) })
    }
  }
  const links = annotations.flatMap((a) => (a.subtype === 'Link' && (a.url ?? a.unsafeUrl) ? [(a.url ?? a.unsafeUrl)!] : []))
  page.cleanup()
  const size = page.getViewport({ scale: 1, rotation })
  const seen = layout(visible.map((w) => ({ ...w, text: plainDigits(w.text) })))
  return { page: { image, segments: words.length ? seen : await recheckMoney(image, seen), read, paper: { w: size.width, h: size.height } }, leaks, links }
}

interface Annotation {
  subtype: string; url?: string; unsafeUrl?: string; hidden?: boolean; noView?: boolean; fieldValue?: unknown
  rect: [number, number, number, number]; fieldType?: string
  contentsObj?: { str: string }; titleObj?: { str: string }; file?: { filename: string }
}

const touches = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Reads what is under covers by copying just those places onto a clean page. */
async function readUnder(bare: HTMLCanvasElement, covers: Box[]): Promise<{ text: string; box: Box }[]> {
  const sheet = canvasOf(bare.width, covers.reduce((y, b) => y + b.h + 40, 40))
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  let y = 40
  const tops = covers.map((b) => { ctx.drawImage(bare, b.x, b.y, b.w, b.h, b.x, y, b.w, b.h); const top = y; y += b.h + 40; return top })
  const words = (await readImage(sheet)).flatMap((s) => s.words).filter((w) => w.conf > 45 && /[\p{L}\p{N}]{2}/u.test(w.text))
  release(sheet)
  return covers.flatMap((box, i) => {
    const text = words.filter((w) => w.box.y + w.box.h / 2 > tops[i]! && w.box.y + w.box.h / 2 < tops[i]! + box.h).map((w) => w.text).join(' ')
    return text ? [{ text, box }] : []
  })
}

const linesOf = async (doc: PDFDocumentProxy) => {
  const lines: string[] = []
  for (let n = 1; n <= Math.min(doc.numPages, MAX_COMPARED); n++) {
    let line = ''
    for (const i of (await (await doc.getPage(n)).getTextContent()).items) if ('str' in i) { line += i.str; if (i.hasEOL) { lines.push(line); line = '' } }
    lines.push(line)
  }
  return lines
}

/** What programs write when nobody filled in a detail. */
const UNSET = /^(?:\(?(?:anonymous|untitled|unspecified|unknown|none)\)?|about:blank)$/i

/** Things that belong to the file and not to a page. */
async function readFileDetails(doc: PDFDocumentProxy, bytes: Uint8Array<ArrayBuffer>, password?: string) {
  const { info, metadata } = await doc.getMetadata().catch(() => ({ info: {}, metadata: null })) as { info: Record<string, unknown>; metadata: { get(k: string): unknown } | null }
  const from = (key: string, xmp: string) => {
    const v = info[key] || metadata?.get(xmp)
    return (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '').trim()
  }
  const extra = info.Custom
  const custom = (extra instanceof Map ? [...extra] : Object.entries(extra ?? {})).filter(([, v]) => typeof v === 'string' && v.trim()) as [string, string][]
  const about = ([
    ['Author', from('Author', 'dc:creator')], ['Title', from('Title', 'dc:title')], ['Subject', from('Subject', 'dc:description')],
    ['Keywords', from('Keywords', 'pdf:keywords')], ['Made with', from('Creator', 'xmp:creatortool')], ...custom,
  ] as [string, string][]).filter(([, v]) => v && !UNSET.test(v)).map(([k, v]): [string, string] => [k, v.slice(0, 200)])

  const leaks: Leak[] = []
  const files = await doc.getAttachments().catch(() => null)
  for (const [name, file] of files ?? []) leaks.push({ how: 'file', text: file.filename || name })

  const ends = versionEnds(bytes)
  const versions: Scope['versions'] = { compared: 0, unread: 0, skipped: Math.max(0, ends.length - MAX_VERSIONS) }
  if (ends.length) {
    const now = await linesOf(doc), said = new Set<string>()
    for (const end of ends.slice(0, MAX_VERSIONS)) {
      const old = await load(bytes.subarray(0, end), password).catch(() => undefined)
      const lines = old && await linesOf(old).catch(() => undefined)
      void old?.loadingTask.destroy()
      if (!lines) { versions.unread++; continue }
      versions.compared++
      for (const text of onlyBefore(lines, now)) if (!said.has(text)) { said.add(text); leaks.push({ how: 'earlier', text: text.slice(0, 300) }) }
    }
  }
  return { about, leaks, versions }
}

/** `room` is set when other files are open too: it limits the pages, and memory is shared with those files. */
export async function openPdf(file: Blob, opts: { password?: string; first?: number; room?: number }, progress: (n: number, page: number, of: number) => void, wanted: () => boolean): Promise<OpenedPdf> {
  if (file.size > MAX_BYTES) throw new Error('That PDF is too large. The limit is 60 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const doc = await load(bytes, opts.password)
  try {
    const total = doc.numPages
    const room = opts.room ?? MAX_PAGES
    if (total > room && !opts.first) throw new LongPdf(total)
    const first = Math.min(Math.max(1, Math.floor(opts.first ?? 1)), total)
    const count = Math.min(room, total - first + 1)
    const { about, leaks, versions } = await readFileDetails(doc, bytes, opts.password)
    const pages: PdfPage[] = [], links: string[] = []
    for (let i = 0; i < count && wanted(); i++) {
      progress(i / count, i + 1, count)
      const got = await readPage(doc, first + i, i + 1, opts.room === undefined ? count : MAX_PAGES, (n) => progress((i + n) / count, i + 1, count))
      pages.push(got.page); leaks.push(...got.leaks); links.push(...got.links)
    }
    return { pages, first, total, report: { leaks, about, links: [...new Set(links)], scope: { first, count: pages.length, total, versions, comparedPages: MAX_COMPARED } } }
  } finally { void doc.loadingTask.destroy() }
}

/** Opens the finished copy the way a stranger would and makes sure that nothing but pictures is inside. */
export async function copyIsClean(bytes: Uint8Array, pages: number): Promise<boolean> {
  const doc = await load(bytes)
  try {
    if (doc.numPages !== pages || (await doc.getAttachments())?.size) return false
    const { info, metadata } = await doc.getMetadata()
    if (metadata || ['Author', 'Title', 'Creator', 'Producer', 'Custom'].some((k) => (info as Record<string, unknown>)[k])) return false
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n)
      if ((await page.getTextContent()).items.length || (await page.getAnnotations({ intent: 'any' })).length) return false
    }
    return true
  } finally { void doc.loadingTask.destroy() }
}

