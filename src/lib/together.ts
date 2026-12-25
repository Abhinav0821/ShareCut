import type { DraftItem, Finding } from '../../shared/types.ts'
import { everyday } from './common.ts'
import { FIRST_NAMES } from './detect.ts'
import type { Region } from './model.ts'
import { clockValue, dayOf, sameDay, sameClock } from './when.ts'

export const sourceOf = (item: { image?: number }) => item.image ?? 1

/** The file an item is in. Pages of a PDF share one, and screenshots of a pair do not. */
export const fileOf = (d: { pdf?: boolean; files?: readonly number[] }, item: { image?: number }) =>
  d.files ? d.files[sourceOf(item) - 1] ?? 0 : d.pdf ? 1 : sourceOf(item)

/** Coordinates stay local to each canvas. IDs and visual rows are unique across the pair. */
export function joinRegions(first: Region[], second: Region[]): Region[] {
  const offset = first.reduce((end, region) => Math.max(end, region.row + 1), 0)
  const left = first.map((region) => ({ ...region, image: 1 as const }))
  const right = second.map((region, index) => ({
    ...region, image: 2 as const, id: 's' + index, row: offset + region.row,
  }))
  return [...left, ...right]
}

export function acrossImages(finding: Finding, items: readonly { id: string; image?: number }[]) {
  const sources = new Set(items.filter((item) => finding.clues.includes(item.id)).map(sourceOf))
  return sources.size > 1
}

/** Regions of a whole PDF. IDs and rows are unique across the file, and rows of different pages are never neighbours. */
export function joinPages(pages: readonly Region[][]): Region[] {
  let start = 0
  const count: Record<string, number> = {}
  return pages.flatMap((regions, index) => {
    const rows = [...new Set(regions.map((r) => r.row))].sort((a, b) => a - b)
    const joined = regions.map((r) => {
      const letter = r.id[0]!
      count[letter] = (count[letter] ?? -1) + 1
      return { ...r, image: index + 1, id: letter + count[letter], row: start + rows.indexOf(r.row) }
    })
    start += rows.length + 2
    return joined
  })
}

/** Adds pages after the ones already open. Nothing that exists is renumbered, so covers and choices stay where they are. */
export function appendPages(regions: readonly Region[], pages: readonly Region[][], images: number): Region[] {
  const real = regions.filter((r) => r.kind !== 'manual')
  let start = real.reduce((end, r) => Math.max(end, r.row + 2), 0)
  const next: Record<string, number> = {}
  for (const r of real) next[r.id[0]!] = Math.max(next[r.id[0]!] ?? 0, Number(r.id.slice(1)) + 1)
  return pages.flatMap((page, index) => {
    const rows = [...new Set(page.map((r) => r.row))].sort((a, b) => a - b)
    const added = page.map((r) => {
      const letter = r.id[0]!, n = next[letter] ?? 0
      next[letter] = n + 1
      return { ...r, image: images + index + 1, id: letter + n, row: start + rows.indexOf(r.row) }
    })
    start += rows.length + 2
    return added
  })
}

const role = (text: string) => {
  if (/\b(?:open(?:ing)?(?: up)?|opener|unlock(?:ing)?)\b/i.test(text)) return 'opening'
  if (/\b(?:clos(?:e|ing)(?: up)?|closer|lock(?:ing)? up)\b/i.test(text)) return 'closing'
  return undefined
}

const TRAITS: [name: string, label: RegExp][] = [
  ['job', /^(?:job(?: title)?|role|position|designation|occupation|profession)\b/i],
  ['workplace', /^(?:site|department|dept|team|ward|unit|branch|office|location|place of work|campus|school|employer)\b/i],
  ['start date', /^(?:start(?:ing)? date|date of joining|join(?:ing|ed)(?: date| on)?|employed since|hire date)\b/i],
  ['age', /^(?:age|date of birth|dob|born|year of birth)\b/i],
]
/** Labelled facts about a person, such as "Job title: Night baker". */
function traitsIn(visible: DraftItem[]) {
  const known = new Map<string, DraftItem[]>()
  const rows = new Map<number, DraftItem[]>()
  for (const item of visible) rows.set(item.row, [...(rows.get(item.row) ?? []), item])
  for (const items of rows.values()) for (const [name, label] of TRAITS) {
    const at = items.findIndex((i) => label.test(i.text!))
    if (at < 0 || known.has(name) || items.map((i) => i.text).join(' ').length > 90) continue
    const rest = items[at]!.text!.replace(label, '').replace(/^[\s:.-]+/, '')
    const value = rest ? [items[at]!] : items.slice(at + 1, at + 2)
    if (value.length) known.set(name, value)
  }
  return known
}

/** Each of these is harmless alone. Three of them usually fit only one person, wherever in the file they are. */
function narrowed(visible: DraftItem[]): Finding[] {
  const known = traitsIn(visible)
  if (known.size < 3) return []
  const names = [...known.keys()]
  return [{
    category: 'identity', confidence: 0.8,
    claim: `Their ${names.slice(0, -1).join(', ')} and ${names.at(-1)} together may fit only one person.`,
    clues: [...known.values()].flat().map((i) => i.id),
  }]
}

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** Where somebody starts to say what they are or do. "I have a question" is not that. */
const SELF = /\b(?:i\s*['’]?m|i\s+am|am\s+the\s+only|i\s+(?:only\s+|also\s+|now\s+|still\s+)?(?:work|worked|started|joined|run|manage|serve|teach|do)|i(?:['’]ve|\s+have)\s+(?:been|worked)|as\s+(?:the|a|an)|just\s+me|my\s+(?:job|role|work|shift|site|branch|team|ward|unit|office|department|position|title|school|employer))\b/gi
const DENIED = /\b(?:not|never|no\s+longer|neither|nor|cannot|used\s+to|wish|if|would|could|might|nobody|no\s+one)\b|n['’]t\b/i

/** Whether the words up to a detail say that the writer has it, in the same sentence. */
function saysOfSelf(statement: string, detail: string[]): boolean {
  const match = new RegExp(`(?<![\\p{L}\\p{N}])${detail.join('[^\\p{L}\\p{N}.!?;]+')}(?![\\p{L}\\p{N}])`, 'iu')
  return statement.split(/[!?;]+|\.(?:\s|$)/).some((sentence) => {
    const at = match.exec(sentence)
    if (!at) return false
    const before = sentence.slice(0, at.index)
    const self = [...before.matchAll(SELF)].at(-1)
    if (!self) return false
    // Only the part of the sentence with the statement can deny it: "I don't mind, I'm the night baker" does not.
    const part = Math.max(before.lastIndexOf(',', self.index), before.toLowerCase().lastIndexOf(' but ', self.index), 0)
    return !DENIED.test(before.slice(part).replace(/\bnot\s+(?:only|just)\b/i, ''))
  })
}

/** What each person in a file says, in one piece each. A wrapped line is joined, and a new speaker or thought is not. */
function statements(visible: DraftItem[], files: readonly number[]) {
  const out: { who: string; items: DraftItem[]; text: string; row: number; image: number }[] = []
  let who = '', file = 0
  for (const row of [...new Set(visible.map((i) => i.row))].sort((a, b) => a - b)) {
    const line = visible.filter((i) => i.row === row), image = sourceOf(line[0]!)
    if (fileOf({ files }, line[0]!) !== file) { file = fileOf({ files }, line[0]!); who = '' }
    const named = line.length > 1 && line[0]!.text!.endsWith(':') ? line[0]! : line.every((i) => ['name', 'username'].includes(i.kind)) ? line[0]! : undefined
    if (named) who = named.text!
    const items = line.filter((i) => i.id !== named?.id)
    if (!items.length) continue
    const text = items.map((i) => i.text).join(' '), last = out.at(-1)
    const runsOn = last && !named && last.image === image && row - last.row === 1 && !/[.!?:;]["”’)]?$/.test(last.text) &&
      (/^[\p{Ll}(]/u.test(text) || /(?:,|\b(?:a|an|the|at|in|on|of|for|from|to|as|with|and|or|my|only))$/i.test(last.text))
    if (runsOn) { last.items.push(...items); last.text += ` ${text}`; last.row = row }
    // Without a named speaker, every statement may be somebody else's.
    else out.push({ who: who ? `${file}|${who}` : `${file}#${row}`, items: [...items], text, row, image })
  }
  return out
}

/**
 * A document that names nobody still belongs to somebody. If a writer elsewhere in the set says the same thing about
 * themselves, that is a possible clue to whose document it is.
 */
function described(visible: DraftItem[], files: readonly number[]): Finding[] {
  const at = (i: DraftItem) => fileOf({ files }, i)
  return [...new Set(visible.map(at))].flatMap((file) => {
    const traits = [...traitsIn(visible.filter((i) => at(i) === file))].map(([name, items]) => {
      const label = TRAITS.find(([n]) => n === name)![1]
      return { name, items, value: wordsOf(items.map((i) => i.text!.replace(label, '')).join(' ')) }
    }).filter((t) => t.value.some((w) => /\p{L}{3}/u.test(w)) && (t.value.length > 1 || t.value.join('').length > 7))
    const people = new Map<string, { names: Set<string>; clues: Set<string> }>()
    for (const said of statements(visible.filter((i) => at(i) !== file), files)) {
      for (const t of traits.filter((x) => saysOfSelf(said.text, x.value))) {
        const person = people.get(said.who) ?? { names: new Set(), clues: new Set() }
        person.names.add(t.name)
        // Of a long message, only the lines that carry the detail count.
        const lines = said.items.filter((i) => wordsOf(i.text!).some((w) => t.value.includes(w)))
        for (const i of [...lines, ...t.items]) person.clues.add(i.id)
        people.set(said.who, person)
      }
    }
    return [...people.values()].map(({ names, clues }) => ({
      category: 'identity' as const, confidence: names.size > 1 ? 0.85 : 0.6,
      claim: `Somebody here mentions having the same ${[...names].join(' and ')} as in the document. That may be a clue to whose it is.`,
      clues: [...clues],
    }))
  })
}

/** A time or amount alone is too common to identify the same person or transaction. */
export function linkedFindings(visible: DraftItem[], pdf = false, files?: readonly number[]): Finding[] {
  const findings: Finding[] = files ? [...described(visible, files), ...narrowed(visible)] : pdf ? narrowed(visible) : []
  if (new Set(visible.map(sourceOf)).size < 2) return findings
  const rows = new Map<number, DraftItem[]>()
  for (const item of visible) {
    const items = rows.get(item.row) ?? []
    items.push(item)
    rows.set(item.row, items)
  }
  // The word "roster" is often only in the title, so any line of the screenshot may supply it.
  const rosters = new Set(visible.filter((item) => /\b(?:shifts?|duty|duties|rota|roster|assigned|volunteers?|staff|on call)\b/i.test(item.text!)).map(sourceOf))
  const assignments = visible.filter((item) => item.kind === 'text' && role(item.text!) && rosters.has(sourceOf(item)))
  const speakers = visible.filter((item) => item.kind === 'text' && role(item.text!) &&
    /\b(?:i(?:['’]m| will| am| have|['’]ll)?|me|my)\b|^am the only\b/i.test(item.text!) &&
    /\b(?:only|sole|alone|by myself|just me)\b/i.test(item.text!))
  const days = (image: number) => visible.filter((item) => sourceOf(item) === image && item.kind === 'date').map((item) => dayOf(item.text!))
  // Only dates we can read for certain may rule a link out.
  const differentDays = (one: number, other: number) => {
    const a = days(one), b = days(other)
    return a.length > 0 && b.length > 0 && ![...a, ...b].includes(undefined) && !a.some((x) => b.some((y) => x && y && sameDay(x, y)))
  }
  for (const speaker of speakers) {
    const onLine = rows.get(speaker.row)!.filter((item) => item.kind === 'time')
    const nearby = onLine.length ? onLine : visible.filter((item) => sourceOf(item) === sourceOf(speaker) &&
      item.kind === 'time' && Math.abs(item.row - speaker.row) === 1)
    // Chats put timestamps beside messages, so every nearby time is tried against the roster.
    for (const when of nearby) {
      if (clockValue(when.text!) === undefined) continue
      const matches = assignments.filter((item) => sourceOf(item) !== sourceOf(speaker) && !differentDays(sourceOf(speaker), sourceOf(item)) && role(item.text!) === role(speaker.text!) &&
        rows.get(item.row)!.some((other) => other.kind === 'time' && sameClock(other.text!, when.text!)))
      if (matches.length !== 1) continue
      const assignment = matches[0]!
      const row = rows.get(assignment.row)!
      const shiftTimes = row.filter((item) => item.kind === 'time')
      const reference = row.find((item) => item.kind === 'name' || item.kind === 'username' ||
        /\b(?:badge|alias|call sign|volunteer)\s*[:#-]\s*\w/i.test(item.text!))
      if (!reference || shiftTimes.length !== 1) continue
      findings.push({
        category: 'identity', confidence: 0.85,
        claim: `The speaker’s solo ${role(speaker.text!)} duty at ${when.text!.replace(/[.,;!?]+$/, '')} may identify them on the roster.`,
        clues: [...new Set([speaker.id, when.id, assignment.id, shiftTimes[0]!.id, reference.id])],
      })
      break
    }
  }
  // Pages of one file are plainly connected, so a repeated reference says nothing new there.
  if (pdf) return findings
  // A distinctive reference can connect an otherwise anonymous post to a private record.
  const refs = new Map<string, DraftItem>()
  for (const item of visible) {
    if (!['order', 'tracking', 'username'].includes(item.kind)) continue
    const key = item.kind + ':' + item.text!.toLowerCase().replace(/\s/g, '')
    const other = refs.get(key)
    if (other && fileOf({ files }, other) !== fileOf({ files }, item)) {
      findings.push({
        category: item.kind === 'username' ? 'identity' : 'account_takeover', confidence: 0.9,
        claim: 'The same ' + (item.kind === 'username' ? 'handle' : 'reference number') + (files ? ' links two of these files.' : ' links these two screenshots.'),
        clues: [other.id, item.id],
      })
    } else if (!other) refs.set(key, item)
  }
  return findings.some((f) => acrossImages(f, visible)) ? findings : [...findings, ...sameTopic(visible, files)]
}

/** Two chats that share several unusual words, such as a course code and its topics, are likely about the same thing. */
function sameTopic(visible: DraftItem[], files?: readonly number[]): Finding[] {
  const talk = new Map<number, Map<string, string[]>>()
  for (const image of new Set(visible.map(sourceOf))) {
    const here = visible.filter((i) => sourceOf(i) === image)
    // Bills from any two shops share their words.
    if (here.filter((i) => i.kind === 'amount').length > 2) continue
    const words = new Map<string, string[]>()
    for (const i of here) if (i.kind === 'text') for (const w of wordsOf(i.text!)) {
      const code = /^\p{L}{2,5}\d{2,4}\p{L}?$/u.test(w)
      if (code || (/^\p{L}{4,}$/u.test(w) && !everyday(w) && !FIRST_NAMES.has(w))) words.set(w, [...(words.get(w) ?? []), i.id])
    }
    talk.set(image, words)
  }
  const images = [...talk.keys()]
  return images.flatMap((a, n) => images.slice(n + 1).flatMap((b): Finding[] => {
    if (fileOf({ files }, { image: a }) === fileOf({ files }, { image: b })) return []
    const shared = [...talk.get(a)!.keys()].filter((w) => talk.get(b)!.has(w))
    if (shared.reduce((sum, w) => sum + (/\d/.test(w) ? 2 : 1), 0) < 3) return []
    return [{
      category: 'identity', confidence: 0.6,
      claim: `Both mention ${shared.slice(0, 3).map((w) => `“${w}”`).join(', ').replace(/, ([^,]*)$/, ' and $1')}, so they may come from the same person.`,
      clues: [...new Set(shared.flatMap((w) => [...talk.get(a)!.get(w)!, ...talk.get(b)!.get(w)!]))],
    }]
  }))
}
