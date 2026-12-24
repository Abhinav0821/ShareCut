import { FIRST_NAMES } from '../detect.ts'
import { isRole } from './entities.ts'

export interface Message {
  id: string
  /** As written in the original. null when nobody is named. */
  speaker: string | null
  time: string
  text: string
  /** A blank line stood before this message. */
  gap: boolean
}

export const MAX_CHARS = 20_000
export const MAX_MESSAGES = 400

const CLOCK = String.raw`\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[ap]\.?m\.?)?`
const DAY = String.raw`(?:\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}|today|yesterday|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*|\d{1,2} [a-z]{3,9}(?: \d{4})?|[a-z]{3,9} \d{1,2}(?:, \d{4})?)`
const STAMP = String.raw`(?:${DAY},?\s+(?:at\s+)?)?${CLOCK}`
/** "[24/12/2026, 19:30:05] Maya: hi" and "12/24/26, 7:30 PM - Maya: hi", as WhatsApp and Telegram export them. */
const EXPORTED = new RegExp(String.raw`^(?:\[(${STAMP})\]|(${STAMP})\s+[-–])\s*(.*)$`, 'i')
/** "Maya Rao  7:30 PM" on a line of its own, as Slack, Teams and Discord copy it. */
const HEADER = new RegExp(String.raw`^(\S.{0,39}?)(?:\s+[—–-]\s*|\s+)\[?(${STAMP})\]?$`, 'i')
const SAID = /^([^:]{1,40}):(?:\s+(.*)|)$/

/** Words that end in a colon at the start of a line without anybody speaking. */
const NOT_SPEAKERS = new Set(`note notes re subject from to cc bcc date time update edit ps address phone email order total price tip warning
question answer q a http https link location where when what why who how reason summary todo step example also but and so then result status
error important reminder agenda plan option pros cons`.split(/\s+/))

const isName = (s: string) => {
  const t = s.trim()
  if (!t || NOT_SPEAKERS.has(t.toLowerCase())) return false
  return /^(?:~\s?)?\+?\d[\d\s()-]{6,}$/.test(t) || (/^(?:~\s?)?[@\p{L}]/u.test(t) && t.split(/\s+/).length <= 5 && !/[.!?,;]\s/.test(t) && !/[!?;]$/.test(t))
}

const clean = (raw: string) => raw.replace(/\r\n?/g, '\n').replace(/[\u202f\u00a0]/g, ' ').replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')

/** Splits pasted text into messages. Text nobody is named in becomes one message per line. */
export function parse(raw: string): Message[] {
  const lines = clean(raw).split('\n').map((l) => l.trimEnd())
  // "Name: words" only counts as speech when the paste clearly works that way.
  const tally = new Map<string, number>()
  for (const line of lines) {
    const name = SAID.exec(EXPORTED.exec(line.trim())?.[3] ?? line.trim())?.[1]
    if (name && isName(name)) tally.set(name.trim(), (tally.get(name.trim()) ?? 0) + 1)
  }
  const known = (n: string) => (tally.get(n) ?? 0) > 1 || FIRST_NAMES.has(n.split(/\s+/)[0]!.toLowerCase()) || isRole(n)
  const total = [...tally.values()].reduce((a, b) => a + b, 0)
  const chat = (total === 1 && lines.filter((l) => l.trim()).length === 1) || total >= 2 && ([...tally.keys()].some(known) || total >= lines.filter((l) => l.trim()).length * 0.6)

  const out: Message[] = []
  let gap = false
  let open = false // the last message has a speaker and may run on over several lines
  const add = (speaker: string | null, time: string, text: string) => {
    out.push({ id: `t${out.length}`, speaker, time, text, gap: gap && out.length > 0 })
    gap = false
    open = speaker !== null
  }
  lines.forEach((full, i) => {
    const line = full.trim()
    if (!line) { gap = true; return }
    const exported = EXPORTED.exec(line)
    const body = exported ? exported[3]! : line
    const time = exported ? (exported[1] ?? exported[2])! : ''
    const said = SAID.exec(body)
    const name = said?.[1]!.trim()
    if (said && name && isName(name) && (exported || chat)) return add(name.replace(/^~\s?/, ''), time, said[2] ?? '')
    if (exported) return add(null, time, body)
    const header = HEADER.exec(line)
    if (header && isName(header[1]!) && lines[i + 1]?.trim() && !/\b(?:at|by|to|from|is|was|until|till|before|after|around)$/i.test(header[1]!))
      return add(header[1]!.trim(), header[2]!, '')
    const last = out.at(-1)
    if (last && open) {
      last.text += (last.text ? (gap ? '\n\n' : '\n') : '') + line
      gap = false
    } else add(null, '', line)
  })
  return out
}
