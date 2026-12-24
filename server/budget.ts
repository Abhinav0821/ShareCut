import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export class BudgetSpent extends Error {}

/** US dollars per million tokens. Output includes thinking. */
export interface Price { input: number; output: number }

/** The 3.8 Flash price is the one that applies from January 2027. */
const PRICES: Record<string, Price> = {
  'gemini-helium': { input: 1.5, output: 7.5 },
  'gemini-3.8-flash': { input: 1.5, output: 7.5 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
}
/** Unknown models are assumed to be expensive. */
export const priceOf = (model: string): Price => PRICES[model] ?? { input: 5, output: 25 }

export interface Usage { input: number; output: number }
export interface Budget { reserve(price: Price): (usage?: Usage) => void; spent(): { today: number; total: number } }

/** Stand-in cost for a call whose usage is unknown: in flight, timed out or failed. */
const UNKNOWN = 0.01

/**
 * Stops asking Gemini once a daily or overall limit is reached. Totals are written to disk when possible.
 * On hosts that wipe the disk they restart from zero, so also set a spend cap with Google.
 */
export function createBudget(o: { daily: number; total: number; file?: string; now?: () => Date }): Budget {
  const day = () => (o.now?.() ?? new Date()).toISOString().slice(0, 10)
  let state = { day: day(), today: 0, total: 0 }
  if (o.file) try {
    const saved = JSON.parse(readFileSync(o.file, 'utf8'))
    if (typeof saved.day === 'string' && saved.today >= 0 && saved.total >= 0) state = saved
  } catch { /* first run */ }
  let inFlight = 0
  const roll = () => { if (state.day !== day()) state = { day: day(), today: 0, total: state.total } }

  return {
    spent: () => { roll(); return { today: state.today, total: state.total } },
    reserve(price) {
      roll()
      const pending = (inFlight + 1) * UNKNOWN
      if (state.today + pending > o.daily || state.total + pending > o.total) throw new BudgetSpent()
      inFlight++
      let open = true
      return (usage) => {
        if (!open) return
        open = false
        inFlight--
        roll()
        const cost = usage ? (usage.input * price.input + usage.output * price.output) / 1e6 : UNKNOWN
        state.today += cost
        state.total += cost
        if (o.file) try {
          mkdirSync(dirname(o.file), { recursive: true })
          writeFileSync(`${o.file}.tmp`, JSON.stringify(state))
          renameSync(`${o.file}.tmp`, o.file)
        } catch { /* read-only disk: keep counting in memory */ }
      }
    },
  }
}
