import { KIND_LABEL, union, type Region, type Segment, type Word } from './model.ts'
import { MAX_CHARS, MAX_MESSAGES, parse } from './text/parse.ts'
import { letters } from './text/entities.ts'
import { NEW_PLAN, build, type Row } from './text/review.ts'

/** One line of a chat as it is drawn. `starts` marks the first line of a message or paragraph. */
export interface ChatLine { y: number; starts: boolean }
export interface ChatPage { image: HTMLCanvasElement; segments: Segment[]; lines: ChatLine[] }

const WIDTH = 780, EDGE = 44, SIZE = 26, STEP = 38, GAP = 18, PER_PAGE = 34

/** Breaks a paragraph into lines that fit. A word that is too long gets a line of its own. */
export function wrap(paragraph: string, width: (s: string) => number, room: number): string[][] {
  const lines: string[][] = [[]]
  for (const word of paragraph.split(/\s+/).filter(Boolean)) {
    const line = lines.at(-1)!
    if (line.length && width([...line, word].join(' ')) > room) lines.push([word])
    else line.push(word)
  }
  return lines.filter((l) => l.length)
}

/**
 * Replaces the people in a chat. Letters go on from the chats before it, so that two different people in one set
 * are never both "Person A".
 */
export function replacePeople(raw: string, used = 0): { rows: Row[]; used: number } {
  const messages = parse(raw)
  const { entities } = build(messages, NEW_PLAN, 'public')
  const labels = new Map<string, string>()
  for (const e of entities) if (e.kind === 'person' && /^Person [A-Z]+$/.test(e.label)) {
    while (new RegExp(`\\bPerson ${letters(used)}\\b`, 'i').test(raw)) used++
    labels.set(e.id, `Person ${letters(used++)}`)
  }
  return { rows: build(messages, { ...NEW_PLAN, labels }, 'public').rows, used }
}

/**
 * Turns a conversation into pages that can be reviewed next to pictures and PDFs. ShareCut Text replaces the people
 * first, so the names never reach the page. The words are known exactly, so nothing has to be read by OCR.
 */
export function chatPages(raw: string, used = 0): { pages: ChatPage[]; used: number } {
  if (raw.length > MAX_CHARS) throw new Error(`That chat is too long. The limit is ${MAX_CHARS.toLocaleString('en')} characters.`)
  const people = replacePeople(raw, used), messages = people.rows
  if (!messages.length) throw new Error('There is no text in that chat.')
  if (messages.length > MAX_MESSAGES) throw new Error(`That chat is too long. The limit is ${MAX_MESSAGES} messages.`)
  const font = `${SIZE}px Helvetica, Arial, sans-serif`
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = font
  const width = (s: string) => measure.measureText(s).width
  const all = people.rows.flatMap((row) =>
    `${row.speaker ? `${row.speaker}: ` : ''}${row.after}`.split('\n').flatMap((paragraph, p) =>
      wrap(paragraph, width, WIDTH - 2 * EDGE).map((words, i) => ({ words, starts: i === 0, who: row.speaker && !p && !i ? row.speaker.split(/\s+/).length : 0 }))))
  const pages: ChatPage[] = []
  for (let from = 0; from < all.length; from += PER_PAGE) {
    const part = all.slice(from, from + PER_PAGE)
    const image = document.createElement('canvas')
    image.width = WIDTH
    image.height = 2 * EDGE + part.length * STEP + part.filter((l) => l.starts).length * GAP
    const c = image.getContext('2d', { willReadFrequently: true })!
    c.fillStyle = '#fff'
    c.fillRect(0, 0, image.width, image.height)
    c.fillStyle = '#1d1d22'
    c.font = font
    c.textBaseline = 'alphabetic'
    let y = EDGE
    const lines: ChatLine[] = []
    const segments = part.flatMap(({ words, starts, who }, row): Segment[] => {
      if (starts && row) y += GAP
      const top = y
      y += STEP
      c.fillText(words.join(' '), EDGE, top + SIZE)
      lines.push({ y: top, starts })
      const boxes = words.map((text, i): Word => {
        const x = EDGE + (i ? width(`${words.slice(0, i).join(' ')} `) : 0)
        return { text, conf: 99, box: { x, y: top + 5, w: width(text), h: SIZE - 2 } }
      })
      // Whoever speaks is a detail of its own, so covering the words does not hide who said them.
      return [boxes.slice(0, who), boxes.slice(who)].filter((b) => b.length).map((b) => ({ row, words: b, box: union(b.map((w) => w.box)) }))
    })
    pages.push({ image, segments, lines })
  }
  return { pages, used: people.used }
}

/** The chat as text again. A covered detail leaves a label, and what was left out leaves a mark. */
export function chatText(pages: readonly { lines: readonly ChatLine[]; regions: readonly Region[]; skipped: boolean }[], hidden: ReadonlySet<string>, onlyVisible = false): string {
  const out: string[] = []
  const gone = '[part left out]'
  const leave = () => { if (out.at(-1) !== gone) out.push(gone) }
  for (const { lines, regions, skipped } of pages) {
    if (skipped) { leave(); continue }
    for (const [i, line] of lines.entries()) {
      const here = regions.filter((r) => r.kind !== 'manual' && r.kind !== 'picture' && r.box.y >= line.y && r.box.y < (lines[i + 1]?.y ?? Infinity)).sort((a, b) => a.box.x - b.box.x)
      if (!here.length) continue
      if (onlyVisible && here.every((r) => hidden.has(r.id))) { leave(); continue }
      const words = here.map((r) => (!hidden.has(r.id) ? r.text : r.kind === 'text' ? '[covered]' : `[${KIND_LABEL[r.kind].toLowerCase()}]`))
        .filter((w, k, list) => !(w === '[covered]' && list[k - 1] === w)).join(' ')
      if (line.starts || !out.length || out.at(-1) === gone) out.push(words)
      else if (!(words === '[covered]' && out.at(-1)!.endsWith(words))) out[out.length - 1] += ` ${words}`
    }
  }
  return out.join('\n')
}
