import type { Audience, Draft, DraftItem, Verdict } from '../../shared/types.ts'
import type { Region } from './model.ts'

export interface Claim {
  id: string
  /** Completes the sentence "…to prove ___". */
  label: string
  judge: (draft: Draft) => Verdict
}

const seen = (d: Draft) => d.items.filter((i) => i.text !== null)
const covered = (d: Draft, ...kinds: DraftItem['kind'][]) => d.items.filter((i) => i.text === null && kinds.includes(i.kind))
const rowText = (d: Draft, row: number) => seen(d).filter((i) => i.row === row).map((i) => i.text).join(' ')
const cents = (t: string) => t.replace(/[^\d.]/g, '').replace(/^\./, '')
const ids = (items: DraftItem[]) => items.map((i) => i.id)

/** Support cannot look anything up without a reference, so it asks for one if the screenshot has one. */
function withReference(d: Draft, v: Verdict): Verdict {
  if (d.audience !== 'support') return v
  const refs = d.items.filter((i) => i.kind === 'order')
  if (!refs.length) return v
  const visible = refs.filter((i) => i.text !== null)
  if (visible.length) return { ...v, reliedOn: [...v.reliedOn, visible[0]!.id] }
  return {
    ...v, satisfied: false,
    say: v.satisfied ? 'I can see the problem, but I need the order number to look it up.' : v.say,
    needs: [...v.needs, { id: refs[0]!.id, why: 'to look the order up' }],
  }
}

const CHARGE = /charg|paid|payment|debit|card|visa|master|billed|upi/i

function doubleCharge(d: Draft): Verdict {
  const groups = new Map<string, DraftItem[]>()
  for (const i of seen(d)) if (i.kind === 'amount') groups.set(cents(i.text!), [...(groups.get(cents(i.text!)) ?? []), i])
  const scored = [...groups.entries()].map(([value, items]) => {
    const charged = items.filter((i) => CHARGE.test(rowText(d, i.row)))
    return { value, items, charged }
  }).sort((a, b) => b.charged.length - a.charged.length || b.items.length - a.items.length)
  // Once any row is marked as a charge, a matching subtotal no longer counts as the second one.
  const anyCharge = scored.some((g) => g.charged.length)
  const best = scored[0]
  const pair = best && (anyCharge ? best.charged : best.items)
  if (pair && pair.length >= 2) {
    const labels = seen(d).filter((i) => pair.some((p) => p.row === i.row) && i.kind === 'text' && CHARGE.test(i.text!))
    return withReference(d, {
      satisfied: true, say: `Two charges of ${pair[0]!.text}. That’s a double charge.`,
      reliedOn: ids([...pair, ...labels]), needs: [],
    })
  }
  const missing = covered(d, 'amount')
  return withReference(d, {
    satisfied: false,
    say: missing.length ? 'I can only see one of the charges, so I can no longer confirm a double charge.' : "I can't find two matching charges here.",
    reliedOn: ids(pair ?? []), needs: missing.map((i) => ({ id: i.id, why: 'it may be the second charge' })),
  })
}

function errorShown(d: Draft): Verdict {
  const errs = seen(d).filter((i) => i.kind === 'error')
  if (errs.length) return { satisfied: true, say: `I can read the error: “${clip(errs[0]!.text!)}”`, reliedOn: ids(errs), needs: [] }
  const gone = covered(d, 'error')
  return { satisfied: false, say: 'I can’t see what went wrong.', reliedOn: [], needs: gone.map((i) => ({ id: i.id, why: 'it is the error itself' })) }
}

function costSplit(d: Draft): Verdict {
  const amounts = seen(d).filter((i) => i.kind === 'amount')
  const total = amounts.find((i) => /total|owe|each|split|share/i.test(rowText(d, i.row))) ?? amounts[0]
  if (total) {
    const row = seen(d).filter((i) => i.row === total.row)
    return { satisfied: true, say: `The amount is clear: ${total.text}.`, reliedOn: ids(row), needs: [] }
  }
  return { satisfied: false, say: 'I can’t see how much it came to.', reliedOn: [], needs: covered(d, 'amount').map((i) => ({ id: i.id, why: 'it may be the total' })) }
}

function lateDelivery(d: Draft): Verdict {
  const clock = seen(d).filter((i) => i.kind === 'time' || i.kind === 'date')
  if (clock.length >= 2) return withReference(d, { satisfied: true, say: `I can compare ${clock[0]!.text} with ${clock.at(-1)!.text}.`, reliedOn: ids([clock[0]!, clock.at(-1)!]), needs: [] })
  return withReference(d, { satisfied: false, say: 'I need both the promised and the actual time.', reliedOn: ids(clock), needs: covered(d, 'time', 'date').map((i) => ({ id: i.id, why: 'to compare times' })) })
}

function whatWasSaid(d: Draft): Verdict {
  const lines = seen(d).filter((i) => i.kind === 'text' && i.text!.split(' ').length >= 3)
  if (lines.length) return { satisfied: true, say: 'The conversation still makes sense.', reliedOn: [], needs: [] }
  return { satisfied: false, say: 'There is nothing left to read.', reliedOn: [], needs: covered(d, 'text').slice(0, 6).map((i) => ({ id: i.id, why: 'it is part of the message' })) }
}

const clip = (s: string) => (s.length > 60 ? `${s.slice(0, 58)}…` : s)

export const CLAIMS: Claim[] = [
  { id: 'double', label: 'I was charged twice', judge: doubleCharge },
  { id: 'error', label: 'the app shows an error', judge: errorShown },
  { id: 'cost', label: 'what it cost', judge: costSplit },
  { id: 'late', label: 'it arrived late', judge: lateDelivery },
  { id: 'said', label: 'what was said', judge: whatWasSaid },
]

const STOP = new Set('that this they them with from have been were what when where which will would there their about into your mine just only the and was for are not but has had'.split(' '))

/** For a claim in the user's own words, the device can only follow keywords, and says so. */
export function judgeCustom(d: Draft): Verdict {
  const words = d.claim.toLowerCase().match(/[\p{L}\d]{3,}/gu)?.filter((w) => !STOP.has(w)) ?? []
  const hits = seen(d).filter((i) => words.some((w) => i.text!.toLowerCase().includes(w.slice(0, 6))))
  return hits.length
    ? { satisfied: true, say: 'The parts that match your words are visible. I can only match keywords, so read it through once yourself.', reliedOn: ids(hits), needs: [] }
    : { satisfied: false, say: 'I can’t match your words to anything visible. Check it yourself, or switch to the Gemini referees.', reliedOn: [], needs: [] }
}

export function guessClaim(regions: Region[]): string {
  if (regions.some((r) => r.kind === 'error')) return 'error'
  const amounts = regions.filter((r) => r.kind === 'amount')
  const rows = new Map(amounts.map((a) => [a.id, regions.filter((r) => r.row === a.row).map((r) => r.text).join(' ')]))
  const charges = amounts.filter((a) => CHARGE.test(rows.get(a.id)!)).map((a) => cents(a.text))
  if (new Set(charges).size < charges.length) return 'double'
  return amounts.length >= 3 || amounts.some((a) => /total|each|owe/i.test(rows.get(a.id)!)) ? 'cost' : 'said'
}

export const guessAudience = (claimId: string): Audience =>
  claimId === 'error' ? 'work' : claimId === 'double' || claimId === 'late' ? 'support' : 'friends'
