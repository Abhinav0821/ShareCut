import type { Audience, Draft, DraftItem, Verdict } from '../../shared/types.ts'
import { UNSURE_CURRENCY, type Region } from './model.ts'
import { fileOf, sourceOf } from './together.ts'
import { clockValue, dayOf, sameDay, sameClock } from './when.ts'

export interface Claim {
  id: string
  /** Completes the sentence "…to prove ___". */
  label: string
  judge: (draft: Draft) => Verdict
}

const seen = (d: Draft) => d.items.filter((i) => i.text !== null)
const covered = (d: Draft, ...kinds: DraftItem['kind'][]) => d.items.filter((i) => i.text === null && kinds.includes(i.kind))
const rowText = (d: Draft, row: number) => seen(d).filter((i) => i.row === row).map((i) => i.text).join(' ')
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

const CHARGE = /\b(?:charged|paid|payment|debited|debit|billed|card charge|upi transfer)\b/i
const payment = (d: Draft, row: number) => !unfinished(d, row) && charge(rowText(d, row))
const charge = (text: string) => CHARGE.test(text) && !NOT_DONE.test(text) && !/\b(?:subtotal|total|fee|refund|reversed|pending|failed|declined|unpaid|due)\b/i.test(text)

const amountKey = (text: string) => text.toLowerCase().replace(/[\s,]/g, '')

function doubleCharge(d: Draft): Verdict {
  const groups = new Map<string, DraftItem[]>()
  for (const i of seen(d)) if (i.kind === 'amount' && payment(d, i.row)) {
    // A receipt and a statement can both show one payment, so entries only count within one file. A PDF is one record, however many pages it has.
    const key = fileOf(d, i) + ':' + amountKey(i.text!)
    const entries = groups.get(key) ?? []
    if (!entries.some((entry) => entry.row === i.row)) groups.set(key, [...entries, i])
  }
  const pair = [...groups.values()].sort((a, b) => b.length - a.length)[0]
  if (pair && pair.length >= 2) {
    const labels = seen(d).filter((i) => pair.some((p) => p.row === i.row) && i.kind === 'text' && CHARGE.test(i.text!))
    return withReference(d, {
      satisfied: true, say: stop(`Two matching payment entries are visible: ${asMoney(pair[0]!.text!)}`),
      reliedOn: ids([...pair, ...labels]), needs: [],
    })
  }
  const missing = covered(d, 'amount')
  const keys = [...groups.keys()].map((key) => key.slice(key.indexOf(':') + 1))
  const once = new Set(keys).size < keys.length
  return withReference(d, {
    satisfied: false,
    say: once ? (d.files ? 'Each file' : 'Each screenshot') + ' shows this amount once. That could be one payment seen twice.' : 'I can’t confirm this. I need two distinct payment entries with matching amounts.',
    reliedOn: ids(pair ?? []), needs: missing.map((i) => ({ id: i.id, why: 'it may be the second charge' })),
  })
}

function errorShown(d: Draft): Verdict {
  const errs = seen(d).filter((i) => i.kind === 'error')
  const details = seen(d).filter((i) => i.kind === 'text' && /\b(?:version|build|status \d{3}|at \w+\s*\()/i.test(i.text!))
  if (errs.length) return { satisfied: true, say: `I can read the error: “${clip(errs[0]!.text!)}”`, reliedOn: ids([...errs, ...details]), needs: [] }
  const gone = covered(d, 'error')
  return { satisfied: false, say: 'I can’t see what went wrong.', reliedOn: [], needs: gone.map((i) => ({ id: i.id, why: 'it is the error itself' })) }
}

/** An amount as people write it. If its currency sign could not be read, that is said and never guessed. */
export function asMoney(text: string): string {
  const unsure = text.includes(UNSURE_CURRENCY), plain = text.replace(UNSURE_CURRENCY, '').trim()
  const grouped = plain.replace(/(?<![\d.,])\d{4,}(?=\.\d{1,2}(?!\d)|(?![\d.,]))/, (n) => Number(n).toLocaleString(plain.includes('₹') ? 'en-IN' : 'en-US'))
  return grouped + (unsure ? ' · Check currency' : '')
}

const stop = (say: string) => (say.endsWith('currency') ? say : say + '.')

const DONE = String.raw`(?:paid|made|successful|completed?|processed|received|debited|credited|charged|sent|go(?:ne)? through)`
const FAILED = new RegExp(String.raw`\b(?:fail(?:ed|ure)|declined|rejected|unsuccessful|cancell?ed|expired|timed out|bounced|unable to (?:pay|process|complete)|(?:did|was|is|has|have|could|can)(?:n['’]?t| not) (?:be |been )?${DONE}|not (?:been )?(?:successful|completed?|processed|received|debited|go(?:ne)? through))\b`, 'i')
const PENDING = /\b(?:pending|processing|in progress|on hold|awaiting|initiated|scheduled|not (?:yet )?(?:been )?paid|yet to (?:be paid|pay)|not yet (?:completed?|received|processed|sent)|incomplete|under review)\b/i
const REFUNDED = /\b(?:refunded|reversed|reversal|charge ?back|refund (?:has been |was |is |will be )?(?:initiated|processed|issued|completed?|credited|successful|in progress|pending|sent|on (?:its|the) way))\b/i
const OWED = /\b(?:unpaid|to be paid|due|refund)\b/i
const NOT_DONE = { test: (text: string) => [FAILED, PENDING, REFUNDED, OWED].some((re) => re.test(text)) }

type Unfinished = 'failed' | 'pending' | 'refunded'
const HOW: Record<Unfinished, string> = { failed: 'didn’t go through', pending: 'isn’t complete yet', refunded: 'was refunded' }
const stateOf = (text: string): Unfinished | undefined => (REFUNDED.test(text) ? 'refunded' : FAILED.test(text) ? 'failed' : PENDING.test(text) ? 'pending' : undefined)
/** What a status is about. An order or a delivery can fail too, and that says nothing about the money. */
const ABOUT_MONEY = /\b(?:payments?|paid|transactions?|txn|transfer|upi|money|amount|bank|refund(?:ed)?|debit(?:ed)?|charge)\b/i
const MAYBE = /\b(?:if|in case|when|unless|any|no|never|may|might|can be|policy|faq|help|how|why|avoid)\b/i

/**
 * Payment apps write the amount on one line and "Transaction failed" on another. A status without an amount of its own
 * belongs to the payment nearest above it, or to all of them when it stands as a heading. The picture itself is
 * listed too, under its number below zero.
 */
const known = new WeakMap<Draft, Map<number, Unfinished>>()
function statuses(d: Draft): Map<number, Unfinished> {
  const before = known.get(d)
  if (before) return before
  const out = new Map<number, Unfinished>()
  const files = new Map<number, DraftItem[]>()
  for (const i of seen(d)) files.set(sourceOf(i), [...(files.get(sourceOf(i)) ?? []), i])
  for (const [image, items] of files) {
    const rows = [...new Set(items.map((i) => i.row))].sort((a, b) => a - b)
    const kinds = (row: number) => items.filter((i) => i.row === row)
    const paidRows = rows.filter((r) => kinds(r).some((i) => i.kind === 'amount'))
    const bills = paidRows.filter((r) => costRank(rowText(d, r)) % 3 === 0)
    const lines = rows.filter((r) => !paidRows.includes(r)).map((row) => ({ row, text: kinds(row).filter((i) => i.kind !== 'date' && i.kind !== 'time').map((i) => i.text).join(' ') }))
    const succeeded = lines.some(({ text }) => !stateOf(text) && !MAYBE.test(text) && /^(?:(?:payment|transaction|transfer|money)\s*)?(?:status\W*)?(?:is |was |has been )?(?:completed?|success(?:ful)?|paid|received|sent)(?: successfully)?\W*$/i.test(text.trim()))
    for (const { row, text } of lines) {
      const state = stateOf(text)
      if (!state || MAYBE.test(text) || text.split(/\s+/).length > 14) continue
      const bare = text.replace(/\b(?:status|on|at|is|was|has|been|the|it|this|your)\b/gi, '').match(/[\p{L}'’]+/gu) ?? []
      if (!ABOUT_MONEY.test(text) && (bare.length > 2 || /\b(?:order|delivery|shipment|booking|ticket|item)\b/i.test(text))) continue
      // Every payment is under way before it is done.
      if (state === 'pending' && succeeded) continue
      out.set(-image, state)
      const before = bills.filter((r) => r < row).at(-1), after = bills.find((r) => r > row)
      const single = before !== undefined && after !== undefined && row - before <= 2
      for (const r of single ? [before] : bills) if (out.get(r) !== 'refunded') out.set(r, state)
    }
    // The same amount came back.
    for (const r of paidRows) if (/\brefund(?:ed)?\b/i.test(rowText(d, r)) && !MAYBE.test(rowText(d, r))) {
      const back = kinds(r).filter((i) => i.kind === 'amount').map((i) => amountKey(i.text!).replace(/^[+-]/, ''))
      for (const b of bills) if (b !== r && kinds(b).some((i) => i.kind === 'amount' && back.includes(amountKey(i.text!).replace(/^[+-]/, '')))) out.set(b, 'refunded')
    }
  }
  known.set(d, out)
  return out
}

/** Why an amount is no proof of a payment, from its own line or from the status near it. */
function unfinished(d: Draft, row: number): Unfinished | undefined {
  const text = rowText(d, row)
  return (/\b(?:pay|paid|payments?|transactions?|transfer(?:red)?|debited|sent|charged|refunded|reversed)\b/i.test(text) ? stateOf(text) : undefined) ?? statuses(d).get(row)
}

/** If the copy proves a payment only because its status is covered, this says what the original shows. */
export function leftOut(original: Draft, copy: Draft, reliedOn: readonly string[]): string | undefined {
  const rows = new Set(copy.items.filter((i) => i.kind === 'amount' && i.text !== null && reliedOn.includes(i.id)).map((i) => i.row))
  for (const row of rows) {
    const state = unfinished(original, row)
    if (state && !unfinished(copy, row)) return `The original shows that this payment ${HOW[state]}. Your copy leaves that out.`
  }
}

/** What was paid says more than what was asked for, and that says more than one part of a bill. */
function costRank(row: string): number {
  if (/\b(?:(?:item|sub|items|basket|cart|goods)[\s-]*total|subtotal|tax(?:es)?|gst|vat|fees?|charges?|discount|coupon|saved|savings|tip|refund(?:ed)?)\b/i.test(row) && !/\b(?:grand total|total paid|amount paid)\b/i.test(row)) return 4
  if (/\b(?:paid|payment (?:received|successful|completed?|made))\b/i.test(row) && !NOT_DONE.test(row)) return 0
  if (/\b(?:grand|bill|order|final|overall)\s+total\b|\btotal (?:amount|bill|cost|price|due|payable|to pay)\b|\bamount (?:due|payable)\b|\bto pay\b/i.test(row)) return 1
  return /total|owe|each|split|share/i.test(row) ? 2 : 3
}

function costSplit(d: Draft): Verdict {
  const amounts = d.items.filter((i) => i.kind === 'amount').map((i) => {
    const rank = costRank(rowText(d, i.row)), state = i.text === null ? undefined : unfinished(d, i.row)
    // A payment that failed says less than any total.
    return { i, state, rank: state && !rank ? 3 : rank }
  }).sort((a, b) => a.rank - b.rank)
  const selected = amounts.filter(({ i }) => i.text !== null && d.evidence?.includes(i.id))
  const bills = new Set(amounts.filter(({ rank }) => rank < 3).map(({ i }) => fileOf(d, i)))
  if (selected.length > 1 || (!selected.length && bills.size > 1)) return {
    satisfied: false, say: 'I can see several possible costs. Choose Keep this visible and select the amount you mean.', reliedOn: [], needs: [],
  }
  // Several different payments are parts of one cost, so then the total says more.
  if (amounts.some((a) => a.rank === 1 || a.rank === 2) && new Set(amounts.filter((a) => !a.rank).map((a) => amountKey(a.i.text ?? ''))).size > 1) for (const a of amounts) if (!a.rank) a.rank = 3
  amounts.sort((a, b) => a.rank - b.rank)
  const best = amounts[0]
  const chosen = selected[0]
  const visible = amounts.filter(({ i }) => i.text !== null)
  // An item's price must not stand in for a total that is there but covered.
  if (best && best.rank < 3 && best.i.text === null && !chosen) return {
    satisfied: false, say: best.rank ? 'The total is covered.' : 'The amount paid is covered.', reliedOn: [], needs: [{ id: best.i.id, why: best.rank ? 'it may be the total' : 'it is what was paid' }],
  }
  const pick = chosen ?? visible[0]
  if (pick) {
    const { i: total, rank, state } = pick
    if (state && rank >= 3) return { satisfied: false, say: `I can see ${asMoney(total.text!).replace(' · Check currency', '')}, but this payment ${HOW[state]}.`, reliedOn: [], needs: [] }
    const row = seen(d).filter((i) => i.row === total.row), money = asMoney(total.text!)
    const say = `${rank === 0 ? 'The amount paid is' : rank < 3 ? 'The amount is clear:' : 'I can see this amount:'} ${money}`
    return { satisfied: true, say: stop(say), reliedOn: ids(row), needs: [] }
  }
  return { satisfied: false, say: 'I can’t see how much it came to.', reliedOn: [], needs: covered(d, 'amount').map((i) => ({ id: i.id, why: 'it may be the total' })) }
}

function lateDelivery(d: Draft): Verdict {
  const times = seen(d).filter((i) => i.kind === 'time')
  const promised = times.filter((i) => /\b(?:promised|expected|scheduled|due|estimated|eta)\b/i.test(rowText(d, i.row)))
  const actual = times.filter((i) => /\b(?:delivered|arrived|actual)\b/i.test(rowText(d, i.row)))
  const p = promised[0], a = actual[0]
  const fail = (say: string): Verdict => ({
    satisfied: false, say, reliedOn: [],
    needs: covered(d, 'time', 'date').map((i) => ({ id: i.id, why: 'to compare the delivery times' })),
  })
  const unclear = 'I can’t confirm this. I need a labeled promised time and actual delivery time on the same day.'
  if (!p || !a || promised.length !== 1 || actual.length !== 1 || p.row === a.row) return fail(unclear)
  const start = clockValue(p.text!), end = clockValue(a.text!)
  const dates = seen(d).filter((i) => i.kind === 'date')
  const days = dates.map((i) => dayOf(i.text!))
  if (start === undefined || end === undefined || covered(d, 'date').length ||
      days.some((a) => !a || days.some((b) => !b || !sameDay(a, b)))) return fail(unclear)
  if (fileOf(d, p) !== fileOf(d, a) && new Set(dates.map(sourceOf)).size < 2)
    return fail(`The two times are in different ${d.files ? 'files' : 'screenshots'}. I need the date in both to know it’s one delivery.`)
  if (end <= start) return fail('I can’t confirm this. The delivery time is no later than the promised time.')
  const evidence = seen(d).filter((i) => i.row === p.row || i.row === a.row || i.kind === 'date')
  return withReference(d, { satisfied: true, say: `Delivered at ${a.text}, after the promised ${p.text}.`, reliedOn: ids(evidence), needs: [] })
}

const CHANGED = /\b(?:meeting|meetup|session|event)\b.*\b(?:moved|rescheduled|changed|now)\b/i
const announces = (text: string) => {
  const notice = CHANGED.exec(text)?.[0]
  return !!notice && !/\b(?:not|never|might|may|could|would|possibly|maybe|if|unless|tentative|proposed|should|will)\b|n['’]t\b|\?/i.test(notice)
}

function meetingChange(d: Draft): Verdict {
  const changed = seen(d).filter((i) => i.kind === 'text' && announces(i.text!))
  // Keep covered slots in the sequence so the old time cannot become the destination.
  const latest = changed.map((c) => {
    const row = d.items.filter((i) => i.row === c.row)
    const times = row.filter((i) => i.kind === 'time')
    const target = times.at(-1)
    if (!target || row.some((i) => i.text?.includes('?'))) return
    const label = row[row.indexOf(target) - 1]?.text ?? ''
    if (/\bfrom\b/i.test(c.text!) && !/\bto\b/i.test(label)) return
    return target
  })
  const first = latest[0]?.text
  if (!first || latest.some((t) => !t?.text || !sameClock(t.text, first))) return {
    satisfied: false,
    say: 'I need a clear change announcement and its new time.',
    reliedOn: [], needs: latest.filter((t) => t?.text === null).map((t) => ({ id: t!.id, why: 'to see the new time' })),
  }
  return { satisfied: true, say: `The announcement shows the new time, ${first.replace(/[.,;!?]+$/, '')}.`, reliedOn: ids([...changed, ...latest.filter((t) => t !== undefined)]), needs: [] }
}

/**
 * An office needs to know whose document it is. Uncovering a name is the user's choice alone.
 * Only the file that holds the evidence can answer that: a name in another file may be anybody's.
 */
function withOwner(d: Draft, v: Verdict, proof: DraftItem[] = []): Verdict {
  if (d.audience !== 'office') return v
  const files = proof.length ? [...new Set(proof.map((i) => fileOf(d, i)))] : [undefined]
  const hidden = files.flatMap((file) => {
    const names = d.items.filter((i) => i.kind === 'name' && (file === undefined || fileOf(d, i) === file))
    return names.some((i) => i.text !== null) ? [] : names.slice(0, 1)
  })
  if (!hidden.length) return v
  return {
    ...v, satisfied: false, say: v.satisfied ? `${v.say} I still need to see whose document this is.` : v.say,
    needs: [...v.needs, ...hidden.map((i) => ({ id: i.id, why: 'to see whose document this is' }))],
  }
}

const PAY = /\b(?:net|gross|basic|total|monthly|annual|take[- ]home)\s+(?:pay|salary|income|earnings|wages?|compensation)\b|\bsalary\b|\btake[- ]home\b|\bwages?\b|\bctc\b/i
/** The row that counts is the one named best: what arrives, then what was earned. */
const rank = (text: string) => (/\b(?:net|take[- ]home)\b/i.test(text) ? 0 : /\b(?:gross|total|annual)\b/i.test(text) ? 1 : 2)

function income(d: Draft): Verdict {
  const rows = [...new Set(d.items.filter((i) => i.kind === 'amount').map((i) => i.row))]
    .filter((r) => PAY.test(rowText(d, r))).sort((a, b) => rank(rowText(d, a)) - rank(rowText(d, b)))
  const amountIn = (r: number) => seen(d).find((i) => i.row === r && i.kind === 'amount')
  const readable = rows.filter(amountIn)
  if (!readable.length) return withOwner(d, {
    satisfied: false, say: 'I can’t see an amount labeled as pay or salary.', reliedOn: [],
    needs: covered(d, 'amount').filter((i) => rows.includes(i.row)).map((i) => ({ id: i.id, why: 'it may be your pay' })),
  })
  const chosen = readable.filter((r) => d.items.some((i) => i.row === r && i.kind === 'amount' && d.evidence?.includes(i.id)))
  const label = (r: number) => seen(d).filter((i) => i.row === r && i.kind !== 'amount').map((i) => i.text!.toLowerCase().replace(/[^\p{L}]/gu, '')).join('')
  const first = readable[0]!, key = (r: number) => amountKey(amountIn(r)!.text!)
  // Gross and net pay on one payslip are no conflict. Two different net amounts are, and so is pay from two files.
  const equal = readable.filter((r) => rank(rowText(d, r)) === rank(rowText(d, first)))
  const rivals = equal.filter((r) => key(r) !== key(first) && (fileOf(d, amountIn(r)!) !== fileOf(d, amountIn(first)!) || label(r) === label(first)))
  if (!chosen.length && rivals.length) {
    const amounts = [first, ...rivals]
    return { satisfied: false, say: `I can see ${new Set(amounts.map(key)).size} different pay amounts. Choose Keep this visible and tap the one you mean.`, reliedOn: amounts.map((r) => amountIn(r)!.id), needs: [] }
  }
  const proves = (used: number[]) => {
    const files = new Set(used.map((r) => fileOf(d, amountIn(r)!)))
    const period = seen(d).filter((i) => i.kind === 'date' && files.has(fileOf(d, i)) && /\b(?:pay(?:ment)?|period|month|issued)\b/i.test(rowText(d, i.row)))
    const lines = seen(d).filter((i) => (used.includes(i.row) && ['text', 'amount'].includes(i.kind)) || period.some((p) => p.row === i.row))
    const read = `“${clip(rowText(d, used[0]!))}”`
    return withOwner(d, {
      satisfied: true, say: used.length > 1 ? `I can read ${read} and ${used.length - 1} more that you chose.` : `I can read ${read}.`,
      reliedOn: [...new Set(ids(lines))], needs: [],
    }, used.map((r) => amountIn(r)!))
  }
  if (chosen.length) return proves(chosen)
  // The same pay in two files: the one that also says whose it is proves more.
  const same = equal.filter((r) => key(r) === key(first)).map((r) => proves([r]))
  return same.find((v) => v.satisfied) ?? same[0]!
}

const SENT = /\b(?:paid|payment|transfer(?:red)?|sent|debited|rent|standing order|direct debit|neft|imps|rtgs|upi)\b/i
const isPayment = (text: string) => SENT.test(text) && !NOT_DONE.test(text) && !/\b(?:pending|failed|declined|unpaid|due|refund|reversed|total)\b/i.test(text)
function paid(d: Draft): Verdict {
  const entries = seen(d).filter((i) => i.kind === 'amount' && isPayment(rowText(d, i.row)) && !unfinished(d, i.row))
  const rows = [...new Set(entries.map((i) => i.row))]
  const stopped = seen(d).filter((i) => i.kind === 'amount' && SENT.test(rowText(d, i.row))).map((i) => unfinished(d, i.row)).find((x) => x)
  // Shops write the total on one line and "Paid via UPI" on another.
  const totals = seen(d).filter((i) => i.kind === 'amount' && costRank(rowText(d, i.row)) === 1 && !NOT_DONE.test(rowText(d, i.row)) && !statuses(d).has(-sourceOf(i)))
  const marks = seen(d).filter((i) => i.kind === 'text' && totals.some((t) => sourceOf(t) === sourceOf(i)) && /\bpaid (?:via|by|using|with|through|online|in full)\b/i.test(i.text!) && !NOT_DONE.test(i.text!) && !MAYBE.test(i.text!))
  if (!rows.length && !stopped && totals.length === 1 && marks.length) return withOwner(d, {
    satisfied: true, say: stop(`This bill is marked as paid: ${asMoney(totals[0]!.text!)}`),
    reliedOn: ids([...seen(d).filter((i) => i.row === totals[0]!.row && ['text', 'amount'].includes(i.kind)), marks[0]!]), needs: [],
  }, totals)
  if (!rows.length) return withOwner(d, {
    satisfied: false, say: stopped ? `I can see a payment, but it ${HOW[stopped]}.` : 'I can’t see a completed payment.', reliedOn: [],
    needs: covered(d, 'amount').filter((i) => SENT.test(rowText(d, i.row))).map((i) => ({ id: i.id, why: 'it may be the payment' })),
  })
  if (rows.length > 1) return { satisfied: false, say: `I can see ${rows.length} payments. Choose Keep this visible and tap the one you mean.`, reliedOn: [], needs: [] }
  const row = seen(d).filter((i) => i.row === rows[0])
  return withOwner(d, { satisfied: true, say: stop(`I can read the payment of ${asMoney(entries[0]!.text!)}`), reliedOn: ids(row.filter((i) => ['text', 'amount', 'date'].includes(i.kind))), needs: [] }, entries.slice(0, 1))
}

function whatWasSaid(): Verdict {
  return { satisfied: false, say: 'Choose Keep this visible, then tap what you want to show.', reliedOn: [], needs: [] }
}

const clip = (s: string) => (s.length > 60 ? `${s.slice(0, 58)}…` : s)

export const CLAIMS: Claim[] = [
  { id: 'double', label: 'I was charged twice', judge: doubleCharge },
  { id: 'error', label: 'the app shows an error', judge: errorShown },
  { id: 'cost', label: 'what it cost', judge: costSplit },
  { id: 'income', label: 'what I earn', judge: income },
  { id: 'paid', label: 'I made a payment', judge: paid },
  { id: 'late', label: 'it arrived late', judge: lateDelivery },
  { id: 'meeting', label: 'the meeting time changed', judge: meetingChange },
  { id: 'said', label: 'what was said', judge: whatWasSaid },
]

const STOP = new Set('that this they them with from have been were what when where which will would there their about into your mine just only the and was for are not but has had'.split(' '))

/** For a claim in the user's own words, the device can only follow keywords, and says so. */
export function judgeCustom(d: Draft): Verdict {
  const stopped = SENT.test(d.claim) && !NOT_DONE.test(d.claim) ? [...statuses(d).values()][0] : undefined
  if (stopped) return { satisfied: false, say: `I can see a payment, but it ${HOW[stopped]}.`, reliedOn: [], needs: [] }
  const words = d.claim.toLowerCase().match(/[\p{L}\d]{3,}/gu)?.filter((w) => !STOP.has(w)) ?? []
  const hits = seen(d).filter((i) => words.some((w) => i.text!.toLowerCase().includes(w.slice(0, 6))))
  return hits.length
    ? { satisfied: true, say: 'The parts that match your words are visible. I can only match keywords, so read it through once yourself.', reliedOn: ids(hits), needs: [] }
    : { satisfied: false, say: 'I can’t match your words to anything visible. Check it yourself, or switch to the Gemini referees.', reliedOn: [], needs: [] }
}

export function guessClaim(regions: Region[], pdf = false): string {
  const line = (row: number) => regions.filter((r) => r.row === row).map((r) => r.text).join(' ')
  // A statement often has equal payments, so in a PDF they are no sign of a double charge.
  if (pdf && regions.some((r) => r.kind === 'amount' && PAY.test(line(r.row)) && rank(line(r.row)) < 2)) return 'income'
  if (pdf && regions.some((r) => r.kind === 'amount' && isPayment(line(r.row)))) return 'paid'
  if (regions.some((r) => /\b(?:promised|expected)\b/i.test(r.text)) && regions.some((r) => /\b(?:arrived|delivered)\b/i.test(r.text))) return 'late'
  if (regions.some((r) => r.image === 2) && regions.some((r) => announces(r.text)) && regions.some((r) => r.kind === 'time')) return 'meeting'
  if (regions.some((r) => r.kind === 'error')) return 'error'
  const amounts = regions.filter((r) => r.kind === 'amount')
  const rows = new Map(amounts.map((a) => [a.id, regions.filter((r) => r.row === a.row).map((r) => r.text).join(' ')]))
  const charges = amounts.filter((a) => charge(rows.get(a.id)!)).map((a) => sourceOf(a) + ':' + amountKey(a.text))
  if (new Set(charges).size < charges.length) return 'double'
  return amounts.length >= 3 || amounts.some((a) => /total|each|owe/i.test(rows.get(a.id)!)) ? 'cost' : 'said'
}

export const guessAudience = (claimId: string): Audience =>
  claimId === 'income' || claimId === 'paid' ? 'office' : claimId === 'error' ? 'work' : claimId === 'double' || claimId === 'late' ? 'support' : claimId === 'said' || claimId === 'meeting' ? 'public' : 'friends'
