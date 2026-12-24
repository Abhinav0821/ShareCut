import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export class BudgetSpent extends Error {}

/** US dollars per million tokens. Output includes thinking. */
export interface Price { input: number; output: number }
export interface Budget { reserve(): (usage?: { input: number; output: number }) => void; spent(): { today: number; total: number } }

/** Stand-in cost for a call whose usage is unknown: in flight, timed out or failed. */
const UNKNOWN = 0.01

/**
 * Stops asking Gemini once a daily or overall limit is reached. Totals are written to disk when possible.
 * On hosts that wipe the disk they restart from zero, so also set a spend cap with Google.
 */
export function createBudget(o: { price: Price; daily: number; total: number; file?: string; now?: () => Date }): Budget {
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
    reserve() {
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
        const cost = usage ? (usage.input * o.price.input + usage.output * o.price.output) / 1e6 : UNKNOWN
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
