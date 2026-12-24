import type { DraftItem, Finding } from '../../shared/types.ts'
import type { Region } from './model.ts'
import { clockValue, dayOf, sameDay, sameClock } from './when.ts'

export const sourceOf = (item: { image?: number }) => item.image ?? 1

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
/** Each of these is harmless alone. Three of them usually fit only one person, wherever in the file they are. */
function narrowed(visible: DraftItem[]): Finding[] {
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
  if (known.size < 3) return []
  const names = [...known.keys()]
  return [{
    category: 'identity', confidence: 0.8,
    claim: `Their ${names.slice(0, -1).join(', ')} and ${names.at(-1)} together may fit only one person.`,
    clues: [...known.values()].flat().map((i) => i.id),
  }]
}

/** A time or amount alone is too common to identify the same person or transaction. */
export function linkedFindings(visible: DraftItem[], pdf = false): Finding[] {
  const findings: Finding[] = pdf ? narrowed(visible) : []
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
    if (other && sourceOf(other) !== sourceOf(item)) {
      findings.push({
        category: item.kind === 'username' ? 'identity' : 'account_takeover', confidence: 0.9,
        claim: 'The same ' + (item.kind === 'username' ? 'handle' : 'reference number') + ' links these two screenshots.',
        clues: [other.id, item.id],
      })
    } else if (!other) refs.set(key, item)
  }
  return findings
}
