import type { DraftItem, Finding } from '../../shared/types.ts'
import type { Region } from './model.ts'
import { clockValue, dayOf, sameDay, sameClock } from './when.ts'

export const sourceOf = (item: { image?: 1 | 2 }) => item.image ?? 1

/** Coordinates stay local to each canvas. IDs and visual rows are unique across the pair. */
export function joinRegions(first: Region[], second: Region[]): Region[] {
  const offset = first.reduce((end, region) => Math.max(end, region.row + 1), 0)
  const left = first.map((region) => ({ ...region, image: 1 as const }))
  const right = second.map((region, index) => ({
    ...region, image: 2 as const, id: 's' + index, row: offset + region.row,
  }))
  return [...left, ...right]
}

export function acrossImages(finding: Finding, items: readonly { id: string; image?: 1 | 2 }[]) {
  const sources = new Set(items.filter((item) => finding.clues.includes(item.id)).map(sourceOf))
  return sources.size > 1
}

const role = (text: string) => {
  if (/\b(?:open(?:ing)?(?: up)?|opener|unlock(?:ing)?)\b/i.test(text)) return 'opening'
  if (/\b(?:clos(?:e|ing)(?: up)?|closer|lock(?:ing)? up)\b/i.test(text)) return 'closing'
  return undefined
}

/** A time or amount alone is too common to identify the same person or transaction. */
export function linkedFindings(visible: DraftItem[]): Finding[] {
  if (!visible.some((item) => item.image === 2)) return []
  const findings: Finding[] = []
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
  const firstDays = days(1), secondDays = days(2)
  // Only dates we can read for certain may rule a link out.
  const differentDays = firstDays.length > 0 && secondDays.length > 0 && ![...firstDays, ...secondDays].includes(undefined) &&
    !firstDays.some((a) => secondDays.some((b) => a && b && sameDay(a, b)))
  for (const speaker of differentDays ? [] : speakers) {
    const onLine = rows.get(speaker.row)!.filter((item) => item.kind === 'time')
    const nearby = onLine.length ? onLine : visible.filter((item) => sourceOf(item) === sourceOf(speaker) &&
      item.kind === 'time' && Math.abs(item.row - speaker.row) === 1)
    // Chats put timestamps beside messages, so every nearby time is tried against the roster.
    for (const when of nearby) {
      if (clockValue(when.text!) === undefined) continue
      const matches = assignments.filter((item) => sourceOf(item) !== sourceOf(speaker) && role(item.text!) === role(speaker.text!) &&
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
