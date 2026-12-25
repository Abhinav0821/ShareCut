import type { DraftItem, Finding } from '../../shared/types.ts'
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

const plain = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
const MYSELF = /\b(?:i|i['’]?(?:m|ve|ll|d)|me|my|mine|myself)\b/i

/**
 * A document that names nobody still belongs to somebody. If a writer elsewhere in the set says the same thing about
 * themselves, whoever knows the writer now knows whose document it is.
 */
function described(visible: DraftItem[], files: readonly number[]): Finding[] {
  const at = (i: DraftItem) => fileOf({ files }, i)
  return [...new Set(visible.map(at))].flatMap((file) => {
    const traits = [...traitsIn(visible.filter((i) => at(i) === file))].map(([name, items]) => {
      const label = TRAITS.find(([n]) => n === name)![1]
      return { name, items, value: plain(items.map((i) => i.text!.replace(label, '')).join(' ')) }
    }).filter((t) => /\p{L}{3}/u.test(t.value) && (t.value.trim().includes(' ') || t.value.trim().length > 7))
    const others = visible.filter((i) => at(i) !== file)
    const lines = [...new Set(others.map((i) => i.row))].map((row) => others.filter((i) => i.row === row))
    // One sentence can run on into the next line of the same page.
    const found = lines.flatMap((line, n) => {
      const below = lines[n + 1]
      const both = below && sourceOf(below[0]!) === sourceOf(line[0]!) && below[0]!.row - line[0]!.row === 1 ? [...line, ...below] : line
      const words = (items: DraftItem[]) => items.map((i) => i.text).join(' ')
      if (!MYSELF.test(words(line))) return []
      return traits.flatMap((t) => plain(words(line)).includes(t.value) ? [{ t, line }] : plain(words(both)).includes(t.value) ? [{ t, line: both }] : [])
    })
    if (!found.length) return []
    const names = [...new Set(found.map((f) => f.t.name))]
    return [{
      category: 'identity' as const, confidence: 0.85,
      claim: `Somebody here describes themselves with the same ${names.join(' and ')} as the document. Anyone who knows them can tell whose it is.`,
      clues: [...new Set(found.flatMap((f) => [...f.line.filter((i) => !i.text!.endsWith(':')), ...f.t.items]).map((i) => i.id))],
    }]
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
  return findings
}
