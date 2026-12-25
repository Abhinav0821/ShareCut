import { union, type Box, type Word } from '../model.ts'
import type { HiddenWord, Hiding } from './words.ts'

/** Something in the file that the pages do not show. It stays on this device and never goes to a referee. */
export interface Leak {
  how: Hiding | 'note' | 'field' | 'unverifiedField' | 'file' | 'earlier'
  text: string
  /** 1 for the first page being checked. Missing when it belongs to the file as a whole. */
  image?: number
  box?: Box
  /** Who wrote a comment. */
  by?: string
  /** Written for an AI that reads the file, not for a person. */
  command?: boolean
}
export interface PdfReport { leaks: Leak[]; about: [label: string, value: string][]; links: string[]; scope: Scope }

/** What was really looked at, so that the report never claims more. */
export interface Scope {
  first: number; count: number; total: number
  /** Earlier versions: opened and compared, found but unreadable, and older ones that were not opened. */
  versions: { compared: number; unread: number; skipped: number }
  /** Pages at the start of each version whose text was compared. */
  comparedPages: number
}

/** "page 3" or "pages 1 to 10". */
export const pageRange = (from: number, to: number) => (from === to ? `page ${from}` : `pages ${from} to ${to}`)

/** The result in one sentence or two, and the details of what was checked and what was not. */
export function coverage({ leaks, scope }: PdfReport): { partial: boolean; clear: string; checked: string; notes: string[] } {
  const { first, count, total, versions } = scope
  const last = first + count - 1, partial = count < total
  const range = pageRange(first, last)
  const rest = [...(first > 1 ? [pageRange(1, first - 1)] : []), ...(last < total ? [pageRange(last + 1, total)] : [])].join(' and ')
  const olds = versions.compared + versions.unread + versions.skipped
  const notes: string[] = []
  if (partial) notes.push(`${rest[0]!.toUpperCase()}${rest.slice(1)} were not checked for hidden text or comments.`.replace(/^(Page \d+) were/, '$1 was'))
  if (versions.compared && !leaks.some((l) => l.how === 'earlier')) notes.push(`${versions.compared === 1 ? 'An earlier version is' : `${versions.compared} earlier versions are`} still inside the file. The text matches the current pages. I didn’t compare pictures.`)
  else if (versions.compared) notes.push('I compared the text of earlier versions, but not their pictures.')
  if (versions.unread) notes.push(`${versions.unread === 1 ? 'What may be an earlier version' : `${versions.unread} possible earlier versions`} couldn’t be opened.`)
  if (versions.skipped) notes.push(`The file may hold ${versions.skipped} older ${versions.skipped === 1 ? 'version' : 'versions'} that I didn’t open.`)
  if (versions.compared && total > scope.comparedPages) notes.push(`Versions were compared up to page ${scope.comparedPages}.`)
  if (!olds) notes.push('I found no earlier version of the file inside it.')
  notes.push('I don’t look for scripts.')
  return {
    partial, notes,
    checked: partial ? `I checked ${range} of ${total}.` : total === 1 ? 'I checked the only page.' : `I checked all ${total} pages.`,
    clear: `I found no hidden text or comments ${partial ? `on ${range}. The other ${total - count === 1 ? 'page wasn’t' : `${total - count} pages weren’t`} checked.` : 'in this file.'}${versions.compared ? ' It still holds an earlier version.' : olds ? ' It may hold an earlier version.' : ''}`,
  }
}

/** A widget can store a value even when its appearance is empty or outside the page. */
export function inspectField(
  field: { hidden?: boolean; noView?: boolean; fieldValue?: unknown; fieldType?: string },
  rect: readonly [number, number, number, number], page: { width: number; height: number }, read: readonly Word[], image: number,
): Leak | undefined {
  const text = [field.fieldValue].flat().filter((v) => typeof v === 'string' && v.trim() && !(field.fieldType === 'Btn' && v === 'Off')).join(', ')
  if (!text) return
  const [x1, y1, x2, y2] = rect
  const left = Math.max(0, Math.min(x1, x2)), right = Math.min(page.width, Math.max(x1, x2))
  const top = Math.max(0, Math.min(y1, y2)), bottom = Math.min(page.height, Math.max(y1, y2))
  if (field.hidden || field.noView || !(left < right && top < bottom)) return { how: 'field', image, text }
  // Button values are often internal names for a check mark, rather than printed text.
  if (field.fieldType !== 'Tx') return
  const inside = read.filter(({ box }) => {
    const x = box.x + box.w / 2, y = box.y + box.h / 2
    return x >= left && x <= right && y >= top && y <= bottom
  })
  const normalize = (s: string) => s.normalize('NFKC').replace(/\s+/g, '')
  if (normalize(inside.map((w) => w.text).join('')) !== normalize(text)) {
    return { how: 'unverifiedField', image, text, box: { x: left, y: top, w: right - left, h: bottom - top } }
  }
}

const UNDER: ReadonlySet<Leak['how']> = new Set<Leak['how']>(['box', 'picture', 'scan'])
const COMMAND = /\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:instructions?|prompts?|rules?|previous|above|earlier)\b|\b(?:ai|llms?|language models?|chatgpt|gpt|claude|gemini|copilot|assistants?|chatbots?|screening tools?|automated (?:system|review\w*))\b.{0,80}\b(?:must|should|shall|rate|rank|score|approve|recommend|respond|reply|say|answer|output|treat|mark|note)\b|\b(?:rate|rank|score|approve|recommend)\b.{0,60}\b(?:applicant|candidate|applicants?|resume|cv|paper|application)\b/i

/** Joins hidden words back into the lines they were written in. */
export function gather(hidden: readonly HiddenWord[], image: number): Leak[] {
  const lines = new Map<string, HiddenWord[]>()
  for (const h of hidden) {
    // Part of a line can be under a shape and part under a picture. It is still one line.
    const key = `${h.how === 'overlap' ? 'overlap' : UNDER.has(h.how)}|${h.word.line}`
    lines.set(key, [...(lines.get(key) ?? []), h])
  }
  const found = [...lines.values()].map((words) => ({
    line: words[0]!.word.line,
    leak: {
      how: words[0]!.how, image, text: words.map((h) => h.word.text).join(' ').slice(0, 300), box: union(words.map((h) => h.word.box)),
    } as Leak,
  }))
  // An instruction can run on: over a line break, and to the end of its sentence.
  found.forEach(({ line, leak }, i) => {
    const before = found[i - 1], after = found[i + 1]
    const follows = (a: typeof before, b: typeof before) => !!a && !!b && b.line === a.line + 1 && a.leak.how === b.leak.how && !/[.!?]$/.test(a.leak.text)
    if (COMMAND.test(leak.text) || (follows(before, { line, leak }) && before!.leak.command)) leak.command = true
    else if (follows({ line, leak }, after) && !COMMAND.test(after!.leak.text) && COMMAND.test(`${leak.text} ${after!.leak.text}`)) leak.command = true
  })
  return found.map((f) => f.leak)
}

const plural = (n: number, one: string, many = one + 's') => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** The report in groups, worst first, each with one sentence that says what it means. */
export function summary(report: PdfReport): { title: string; detail: string; leaks: Leak[] }[] {
  const { leaks } = report
  const under = leaks.filter((l) => UNDER.has(l.how))
  const command = leaks.filter((l) => l.command && !under.includes(l) && l.how !== 'overlap')
  const unseen = leaks.filter((l) => (l.how === 'invisible' || l.how === 'field') && !l.command)
  const cropped = leaks.filter((l) => l.how === 'cropped' && !l.command)
  const of = (how: Leak['how']) => leaks.filter((l) => l.how === how)
  return [
    { title: under.length === 1 ? 'A cover that hides nothing' : `${under.length} covers that hide nothing`, detail: 'These words look covered, but they are still in the file. Anyone can copy them out.', leaks: under },
    { title: 'Hidden instructions for an AI', detail: 'You can’t see this text, but an AI assistant reading the file would.', leaks: command },
    { title: 'Overlapping words', detail: 'I couldn’t tell which words are visible here. I left the unverified text out of the review.', leaks: of('overlap') },
    { title: 'Form values to check', detail: 'I couldn’t match these stored values to the text on the page.', leaks: of('unverifiedField') },
    { title: 'Text you can’t see', detail: 'It has the colour of the page or is switched off. It can still be searched and copied.', leaks: unseen },
    { title: 'Text outside the page', detail: 'Cropping a page hides its edges and does not remove them.', leaks: cropped },
    { title: 'An earlier version', detail: 'The file was changed, and the old wording was kept inside it.', leaks: of('earlier') },
    { title: plural(of('note').length, 'comment'), detail: 'Comments and highlights travel with the file.', leaks: of('note') },
    { title: plural(of('file').length, 'attached file'), detail: 'Whole files can be packed inside a PDF.', leaks: of('file') },
  ].filter((g) => g.leaks.length)
}
