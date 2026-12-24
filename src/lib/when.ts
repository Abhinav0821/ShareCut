/** Reading clock times and dates the way screenshots write them. */

const bare = (text: string) => text.trim().replace(/[^\w]+$/, '')

/** Seconds since midnight. Sentence punctuation after the time is ignored. */
export function clockValue(text: string): number | undefined {
  const parts = /^(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(bare(text))
  if (!parts) return
  const hour = Number(parts[1]), minute = Number(parts[2]), second = Number(parts[3] ?? 0)
  if (minute > 59 || second > 59 || (parts[4] ? hour < 1 || hour > 12 : hour > 23)) return
  const h = parts[4] ? hour % 12 + (parts[4].toLowerCase() === 'pm' ? 12 : 0) : hour
  return h * 3600 + minute * 60 + second
}

/** "7:30" on its own could be morning or evening. "07:30", "19:30" and "7:30 PM" could not. */
const eitherHalf = (text: string) => /^(?:[1-9]|1[0-2])[:.]\d{2}(?::\d{2})?$/.test(bare(text))

export function sameClock(a: string, b: string): boolean {
  const x = clockValue(a), y = clockValue(b)
  if (x === undefined || y === undefined) return false
  return x === y || ((eitherHalf(a) || eitherHalf(b)) && x % 43200 === y % 43200)
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

interface Day { month: number; day: number; year?: number }

export function sameDay(a: Day, b: Day): boolean {
  return a.month === b.month && a.day === b.day &&
    (a.year === undefined || b.year === undefined || a.year === b.year)
}

/** Keep an explicit year. Ambiguous numeric dates cannot establish a match. */
export function dayOf(text: string): Day | undefined {
  const t = text.toLowerCase()
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t)
  const slash = /\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(t)
  let month: number, day: number, year: number | undefined
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else if (slash) {
    const a = Number(slash[1]), b = Number(slash[2])
    if (a !== b && a <= 12 && b <= 12) return
    month = Math.min(a, b)
    day = Math.max(a, b)
    year = Number(slash[3]) + (slash[3]!.length === 2 ? 2000 : 0)
  } else {
    month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`).test(t)) + 1
    day = Number(/\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(t)?.[1])
    const fullYear = /\b(\d{4})\b/.exec(t)
    year = fullYear ? Number(fullYear[1]) : undefined
  }
  const date = new Date(Date.UTC(year ?? 2000, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return
  return { month, day, year }
}
