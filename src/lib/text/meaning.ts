/**
 * Compares two wordings of one message and names what changed in meaning: how certain it is, whether it is denied,
 * how much, when, and who. It reads English function words, so subtler shifts are left to Gemini and to the user.
 */
export interface Change {
  was: string
  now: string
  /** Plain sentences saying what changed. Empty when the wording differs but nothing above was found. */
  why: string[]
}

interface Token { w: string; from: number; to: number }

const list = (s: string) => new Set(s.trim().split(/\s+/))
const group = (o: Record<string, string>) => new Map(Object.entries(o).flatMap(([k, v]) => [...list(v)].map((w) => [w, k] as const)))

const NEGATION = list('not no never none nobody nothing neither nor without hardly barely')
const CERTAINTY = group({
  possible: 'might may could maybe perhaps possibly possible unsure unclear',
  likely: 'probably likely think thinks thought guess believe seem seems appears hopefully hope suppose apparently presumably',
  conditional: 'if unless until provided assuming otherwise',
  hypothetical: 'would',
  obliged: 'should must ought required supposed need needs',
  intended: 'will shall going gonna plan plans planning intend intends try trying promise promises want wants',
  able: 'can able',
})
const AMOUNT = group({
  all: 'all every everyone everybody everything always entire whole both fully completely', some: 'some someone something sometimes partly partially several certain',
  most: 'most mostly usually often', few: 'few rarely seldom', many: 'many much lots', only: 'only just solely', any: 'any anyone anything', each: 'each',
  about: 'about around roughly approximately nearly almost',
})
const WHEN = list('today tomorrow yesterday tonight now later soon already yet before after first last next previous monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december morning afternoon evening night week month year')
const NUMBERS = new Map('zero one two three four five six seven eight nine ten eleven twelve'.split(' ').map((w, i) => [w, String(i)]).concat([['once', '1x'], ['twice', '2x'], ['half', '0.5'], ['hundred', '100'], ['thousand', '1000'], ['million', '1000000']]) as [string, string][])
const PEOPLE = group({
  me: 'i me my mine myself', us: 'we us our ours ourselves', you: 'you your yours yourself', them: 'he him his himself she her hers herself they them their theirs themselves',
})
const PAIRS = [
  'accept reject', 'accept refuse', 'agree disagree', 'agree refuse', 'approve reject', 'approve deny', 'approve refuse', 'allow forbid', 'allow refuse', 'confirm deny', 'admit deny', 'start stop', 'buy sell', 'win lose',
  'yes no', 'more less', 'increase decrease', 'before after', 'early late', 'true false', 'right wrong', 'safe unsafe', 'give take', 'send receive', 'pass fail',
  'open close', 'join leave', 'keep cancel', 'lend borrow', 'good bad', 'always never', 'with without', 'paid unpaid', 'possible impossible',
].map((p) => p.split(' ') as [string, string])
const IRREGULAR = new Map(Object.entries({
  paid: 'pay', said: 'say', sent: 'send', did: 'do', done: 'do', went: 'go', gone: 'go', gave: 'give', given: 'give', took: 'take', taken: 'take', told: 'tell', got: 'get', gotten: 'get', made: 'make',
  saw: 'see', seen: 'see', knew: 'know', known: 'know', bought: 'buy', sold: 'sell', left: 'leave', met: 'meet', kept: 'keep', lost: 'lose', won: 'win', wrote: 'write', written: 'write', broke: 'break', broken: 'break',
  came: 'come', chose: 'choose', chosen: 'choose', spoke: 'speak', spoken: 'speak', signed: 'sign', began: 'begin', begun: 'begin', found: 'find', held: 'hold', heard: 'hear', stole: 'steal', stolen: 'steal', lent: 'lend', spent: 'spend', brought: 'bring',
}))
const NOT_PAST = list('need feed speed seed indeed red bed shed embed exceed proceed succeed breed bleed greed weed deed hundred')
const HELPERS_PAST = list('did was were had been')
const FILLER = list('a an the and or but so of to in on at for from by with as that this these those it its is are am be been was were do does did have has had there here then than very really quite please ok okay well oh um just also too')

// Chats drop apostrophes, so "dont" has to count as a refusal too.
const SHORT: [RegExp, string][] = [[/^wont$/, 'will not'], [/^cant$/, 'can not'], [/^(do|does|did|is|are|was|were|has|have|had|would|could|should|must)nt$/, '$1 not'], [/^im$/, 'i am'], [/^ive$/, 'i have'], [/^youre$/, 'you are'],
  [/^won['’]t$/, 'will not'], [/^can['’]t$|^cannot$/, 'can not'], [/^shan['’]t$/, 'shall not'], [/^ain['’]t$/, 'is not'], [/^let['’]s$/, 'let us'], [/n['’]t$/, ' not'], [/['’]ll$/, ' will'], [/['’]ve$/, ' have'], [/['’]re$/, ' are'], [/['’]m$/, ' am'], [/['’]d$/, ' would']]

function tokens(text: string, labels: readonly string[]): Token[] {
  const names = [...labels].sort((a, b) => b.length - a.length).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`${names.length ? `(?:${names.join('|')})(?![\\p{L}\\p{N}])|` : ''}\\[[^\\]\\n]{1,60}\\]|[$€£₹]?\\d(?:[\\d.,:/]*\\d)?%?|\\p{L}+(?:['’]\\p{L}+)*|\\?`, 'gu')
  const out: Token[] = []
  for (const m of text.matchAll(re)) {
    const from = m.index, to = from + m[0].length
    if (labels.includes(m[0]) || m[0].startsWith('[')) { out.push({ w: m[0], from, to }); continue }
    let w = m[0].toLowerCase().replace(/’/g, "'")
    if (/^(?:it|he|she|that|there|what|who|where|here|how)'s$/.test(w)) w = w.replace(/'s$/, ' is')
    for (const [short, long] of SHORT) if (short.test(w)) { w = w.replace(short, long); break }
    w = w.replace(/^([$€£₹]?)(\d[\d,]*)/, (_, c: string, d: string) => c + d.replace(/,/g, ''))
    for (const part of w.split(' ')) out.push({ w: part, from, to })
  }
  return out
}

const base = (w: string): string => {
  const known = IRREGULAR.get(w)
  if (known) return known
  if (w.length < 4) return w
  const cut = w.replace(/(?:ied|ies)$/, 'y').replace(/(?:ing|ed|es|s|e)$/, '')
  return cut.replace(/([^aeiouls])\1$/, '$1')
}
const isPast = (w: string) => IRREGULAR.has(w) || (/[^e]ed$|reed$/.test(w) && w.length > 3 && !NOT_PAST.has(w))

type Tense = 'past' | 'ahead' | 'plain'
const tense = (ts: Token[]): Tense =>
  ts.some((t) => HELPERS_PAST.has(t.w) || isPast(t.w)) ? 'past' : ts.some((t) => CERTAINTY.has(t.w)) ? 'ahead' : 'plain'

const classes = (ts: Token[], of: Map<string, string>) => new Set(ts.flatMap((t) => { const c = of.get(t.w); return c ? [c] : [] }))
const equal = <T,>(a: Set<T>, b: Set<T>) => a.size === b.size && [...a].every((x) => b.has(x))
const figures = (ts: Token[]) => ts.flatMap((t) => (/\d/.test(t.w) && !t.w.startsWith('[') ? [t.w.replace(/^0+(?=\d)/, '')] : NUMBERS.has(t.w) ? [NUMBERS.get(t.w)!] : [])).sort().join(' ')
const whens = (ts: Token[]) => new Set(ts.filter((t) => WHEN.has(t.w)).map((t) => t.w))

function reasons(was: Token[], now: Token[], labels: ReadonlySet<string>): string[] {
  const why: string[] = []
  const no = (ts: Token[]) => ts.filter((t) => NEGATION.has(t.w)).length
  const a = no(was), b = no(now)
  if (a && !b) why.push('It was denied or refused. That is gone, so it may now say the opposite.')
  else if (b && !a) why.push('A “not” was added, so it may now say the opposite.')
  else if (a !== b) why.push('The number of negatives changed, so it may now say the opposite.')

  const sure = classes(was, CERTAINTY), then = classes(now, CERTAINTY)
  const soft = (s: Set<string>) => ['possible', 'likely', 'conditional', 'hypothetical'].some((c) => s.has(c))
  const lost = soft(sure) && !soft(then), gained = soft(then) && !soft(sure)
  if (sure.has('obliged') && !then.has('obliged') && then.has('possible')) why.push('It was required. Now it sounds optional.')
  else if (lost) why.push(sure.has('conditional') && !sure.has('possible') && !sure.has('likely') ? 'It depended on a condition. Now it doesn’t.' : 'It was only a possibility. Now it sounds certain.')
  else if (gained) why.push(then.has('conditional') && !then.has('possible') && !then.has('likely') ? 'A condition was added.' : 'It sounded certain. Now it is only a possibility.')
  else if (!equal(sure, then)) why.push('How certain or binding it is has changed.')

  const stems = new Set(was.map((t) => base(t.w)))
  const shared = now.some((t) => !FILLER.has(t.w) && !CERTAINTY.has(t.w) && /^\p{L}/u.test(t.w) && stems.has(base(t.w)))
  const before = tense(was), after = tense(now)
  if (shared && before !== after) {
    if (after === 'past') why.push('It reads as already done. Before, it didn’t.')
    else if (before === 'past') why.push('It was already done. Now it doesn’t read that way.')
  }

  if (figures(was) !== figures(now)) why.push('A number, amount or time changed.')
  if (!equal(whens(was), whens(now))) why.push('When it happened, or in what order, changed.')
  if (!equal(classes(was, AMOUNT), classes(now, AMOUNT))) why.push('How much or how many it covers changed.')

  const who = (ts: Token[]) => new Set([...classes(ts, PEOPLE), ...ts.filter((t) => labels.has(t.w)).map((t) => t.w)])
  const x = who(was), y = who(now)
  if (x.size && y.size && !equal(x, y)) why.push('Who it is about may have changed.')
  else if (x.size && !y.size) why.push('It no longer says who.')
  else if (y.size && !x.size) why.push('It now names someone it didn’t before.')

  const nowStems = new Set(now.map((t) => base(t.w)))
  if (was.some((t) => [...(OPPOSITES.get(base(t.w)) ?? [])].some((o) => nowStems.has(o)))) why.push('A word was swapped for its opposite.')
  if (was.some((t) => t.w === '?') !== now.some((t) => t.w === '?')) why.push(now.some((t) => t.w === '?') ? 'A statement became a question.' : 'A question became a statement.')
  if (!why.length && !now.length && was.filter((t) => !FILLER.has(t.w)).length >= 3) why.push('This part was removed.')
  return why
}
/** Each word's opposites, by stem, so that long messages need no word-by-word search. */
const OPPOSITES = new Map<string, Set<string>>()
for (const [a, b] of PAIRS) for (const [x, y] of [[base(a), base(b)], [base(b), base(a)]] as const) OPPOSITES.set(x, (OPPOSITES.get(x) ?? new Set()).add(y))

/** Longest common subsequence after trimming what both ends share. */
function differ(a: Token[], b: Token[]): { was: [number, number]; now: [number, number] }[] {
  let head = 0, tail = 0
  while (head < a.length && head < b.length && a[head]!.w === b[head]!.w) head++
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail]!.w === b[b.length - 1 - tail]!.w) tail++
  const n = a.length - head - tail, m = b.length - head - tail
  if (!n && !m) return []
  // Beyond this size the two texts are treated as one rewrite.
  if (n * m > 4_000_000) return [{ was: [head, head + n], now: [head, head + m] }]
  const w = m + 1
  const best = new Uint16Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    best[i * w + j] = a[head + i]!.w === b[head + j]!.w ? best[(i + 1) * w + j + 1]! + 1 : Math.max(best[(i + 1) * w + j]!, best[i * w + j + 1]!)
  const out: { was: [number, number]; now: [number, number] }[] = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[head + i]!.w === b[head + j]!.w) { i++; j++; continue }
    const i0 = i, j0 = j
    while ((i < n || j < m) && !(i < n && j < m && a[head + i]!.w === b[head + j]!.w)) {
      if (j >= m || (i < n && best[(i + 1) * w + j]! >= best[i * w + j + 1]!)) i++
      else j++
    }
    out.push({ was: [head + i0, head + i], now: [head + j0, head + j] })
  }
  return out
}

/** Every difference between two wordings. Differences with a reason are the ones to stop and look at. */
export function compare(was: string, now: string, labels: readonly string[] = []): Change[] {
  if (was === now) return []
  const a = tokens(was, labels), b = tokens(now, labels)
  const known = new Set(labels)
  // "might approve" to "approved" is one change, even if a word in between happens to match.
  const joined: { was: [number, number]; now: [number, number] }[] = []
  for (const d of differ(a, b)) {
    const last = joined.at(-1)
    const between = last ? a.slice(last.was[1], d.was[0]) : []
    if (last && between.length <= 2 && between.every((t) => FILLER.has(t.w) || PEOPLE.has(t.w))) { last.was[1] = d.was[1]; last.now[1] = d.now[1] } else joined.push({ was: [...d.was], now: [...d.now] })
  }
  const cut = (text: string, ts: Token[], [i, j]: [number, number]) => (i < j ? text.slice(ts[i]!.from, ts[j - 1]!.to) : '')
  const out = joined.map((d) => ({ was: cut(was, a, d.was), now: cut(now, b, d.now), why: reasons(a.slice(...d.was), b.slice(...d.now), known) }))
  // The order of words can carry the meaning too: "A owes B" against "B owes A".
  const content = (ts: Token[]) => ts.filter((t) => !FILLER.has(t.w))
  const kept = (() => { const left = new Map<string, number>(); for (const t of content(b)) left.set(base(t.w), (left.get(base(t.w)) ?? 0) + 1); return content(a).filter((t) => { const n = left.get(base(t.w)) ?? 0; if (n) left.set(base(t.w), n - 1); return n > 0 }).length })()
  const size = content(a).length
  if (size >= 4 && kept < size * 0.4 && !out.some((c) => c.why.length)) return [{ was: was.trim(), now: now.trim(), why: ['Most of the original wording is gone.'] }]
  return out
}

export const meaningChanges = (was: string, now: string, labels: readonly string[] = []) => compare(was, now, labels).filter((c) => c.why.length)
