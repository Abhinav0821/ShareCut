import { EMAIL, UPI, SECRET, hasFullCard } from '../../../shared/patterns.ts'
import { FIRST_NAMES } from '../detect.ts'
import type { Message } from './parse.ts'

export type EntityKind = 'person' | 'contact' | 'secret' | 'account' | 'order' | 'address' | 'place' | 'link' | 'username' | 'ip' | 'age' | 'custom'

/** One person or detail, however many ways the text writes it. */
export interface Entity {
  id: string
  kind: EntityKind
  /** What stands in for it in the copy. */
  label: string
  /** Every spelling that is replaced. The first is the fullest. */
  values: string[]
  /** Spellings that are also ordinary words, such as Will or Mark, and need to look like a name where they stand. */
  careful: ReadonlySet<string>
}
/** A stretch of text. `e` names the entity it refers to. */
export interface Segment { t: string; e?: string }
export interface Extra { value: string; as?: string }

const words = (s: string) => new Set(s.trim().split(/\s+/))
const DAYS_MONTHS = words(`monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february march
april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec`)
const ORDINARY = words(`will mark grace jan may rose hope faith joy art bill pat rob sue drew chase dawn eve ivy iris lily ruby summer autumn april june
august sunny happy young long king brown white black green gray grey rich max guy ray gene dean frank sandy penny robin chip angel christian lane
miles chance skip buddy daisy olive pearl amber crystal jade bishop baker cook page price park day wood hill stone work home case major noble
carol harry jack nick peter sky star storm rain best love little small good early late west east north south rice bird fox wolf lamb bush field
banks bell bond cash church cross gold hunt knight marsh mason moody moon power reed rock sharp short speed swift walker ward wise singer`)
/** Roles say who is speaking without saying who they are. */
const ROLES = words(`you me i support agent customer service bot assistant chatgpt claude gemini copilot user human ai admin administrator manager boss mum mom mummy dad
daddy mother father wife husband partner brother sister seller buyer landlord landlady tenant client teacher student doctor nurse patient system operator
helpdesk host guest driver courier hr interviewer candidate interviewee caller reporter moderator speaker team`)
const NOT_NAMES = new Set([...DAYS_MONTHS, ...words(`i the a an all everyone everybody team there guys sir madam both again so god folks again and but or if
when then this that these those he she it we they you my your our his her their what why who how where which please thanks thank hi hey hello dear ok okay
yes no yeah not can could would should do did does is are was were have has had just let lets sorry great good morning afternoon evening night now today
tomorrow yesterday christmas easter diwali eid year english french german spanish hindi indian british american european chinese japanese mr mrs ms dr
pdf usd gbp inr eur am pm asap fyi btw lol omg tv usa uk us eu ai whatsapp slack zoom google gmail facebook instagram twitter youtube excel word
internet iphone android windows amazon paypal github to in on at of for from with as by after before because since while also maybe person re fwd`)])

const CAP = String.raw`\p{Lu}[\p{L}\d’'&-]*`
const CAPS = String.raw`${CAP}(?:[ ]${CAP}){0,3}`
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*'
const DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}|${MONTH}\s+\d{1,2}(?:st|nd|rd|th)?)(?:,?\s+\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}`
const PLACES = 'School|University|College|Hospital|Clinic|Church|Mosque|Temple|Synagogue|Academy|Institute|Bank|Hotel|Gym|Caf[eé]|Restaurant|Pharmacy|Library|Nursery|Kindergarten|Surgery'
const LOCAL = 'branch|store|outlet|mall|campus|station|hospital|clinic|gym|surgery'
const VAGUE = words('high primary middle secondary elementary medical central local state public night law nursery sunday grammar boarding general old new')
const OPENERS = /^(?:The|A|An|My|Our|Your|His|Her|Their|This|That|At|In|On|To|From|And|But|If|When|Is|Was|I|Near|For|Go|Visit|Call|Ask|Dear|Hi|Hey|No|Yes|So)\s+/
const NOT_PASSWORDS = words('wrong incorrect not the expired changed required same too in on still working correct saved stored safe secure strong weak needed being was now also a an your my our invalid ready reset missing gone long short')

interface Pattern { kind: EntityKind; noun: string; re: RegExp; ok?: (v: string, text: string, at: number) => boolean }
/** Ordered: the first pattern to claim a stretch of text wins. A group named v narrows the match to the value itself. */
const PATTERNS: Pattern[] = [
  { kind: 'secret', noun: 'key', re: SECRET },
  { kind: 'secret', noun: 'password', re: /\b(?:password|passcode|passphrase|passwd|pwd)\s*(?::|=|\bis\b)\s*(?<v>\S{4,})/i, ok: (v) => !NOT_PASSWORDS.has(v.toLowerCase()) },
  { kind: 'secret', noun: 'code', re: /(?<!(?:status|error|zip|postal|response|exit|country|area|discount|promo)\s)\b(?:otp|pin|cvv|(?:door|gate|entry|access|alarm|verification|security|login|lock)\s+code|code(?=\s*(?::|is\b)))\s*(?:number\s*)?(?::|=|#|\bis\b)?\s*(?<v>\d{4,8})\b/i },
  { kind: 'secret', noun: 'ID number', re: /\b[A-Z]{5}\d{4}[A-Z]\b/ },
  { kind: 'secret', noun: 'ID number', re: /\b(?:passport|licen[cs]e|national insurance|social security|ssn|aadhaar|identity)\s*(?:no\.?|number|card|id|#)?\s*(?::|\bis\b)?\s*(?<v>(?=[A-Z\d -]*\d{3})[A-Z\d](?:[ -]?[A-Z\d]){5,14})\b/i },
  { kind: 'contact', noun: 'email', re: EMAIL },
  { kind: 'account', noun: 'payment address', re: UPI },
  { kind: 'link', noun: 'link', re: /\bhttps?:\/\/\S+|\bwww\.\S+/i },
  { kind: 'username', noun: 'path', re: /(?:\/Users\/|\/home\/|C:\\Users\\)[^\s/\\]+\S*/i },
  { kind: 'username', noun: 'handle', re: /(?<![\w@])@[\p{L}\d][\w.]{2,}/iu },
  { kind: 'ip', noun: 'IP address', re: /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/ },
  { kind: 'account', noun: 'account number', re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z\d]{4}){3,7}(?:\s?[A-Z\d]{1,3})?\b/ },
  { kind: 'account', noun: 'account number', re: /\b\d(?:[ -]?\d){12,18}\b/ },
  { kind: 'account', noun: 'card', re: /(?:ending(?:\s+in)?\s+|[•*xX]{2,}[\s•*xX]*)(?<v>\d{4})\b/ },
  { kind: 'age', noun: 'date of birth', re: new RegExp(String.raw`\b(?:dob|date of birth|born(?: on)?|birthday(?: is)?(?: on)?)\s*:?\s*(?<v>${DATE})`, 'i') },
  // Dates and years are kept, because the order of events depends on them. Claiming them here stops them passing for phone numbers.
  { kind: 'custom', noun: '', re: new RegExp(DATE, 'i') },
  { kind: 'custom', noun: '', re: /\b(?:19|20)\d{2}\s?[-–]\s?(?:19|20)?\d{2}\b/ },
  { kind: 'order', noun: 'tracking number', re: /\b(?:1Z[0-9A-Z]{10,}|[A-Z]{2}\d{9}[A-Z]{2})\b/ },
  { kind: 'order', noun: 'reference', re: /#\s?(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{3,}\b|\b[A-Z]{2,5}-[A-Z0-9-]*\d{3,}[A-Z0-9-]*\b/ },
  { kind: 'order', noun: 'reference', re: /\b(?:order|booking|reference|ref|invoice|ticket|tracking|transaction|account|policy|employee|student|roll|registration|case (?:no\.?|number|id))\s*(?:id|no\.?|number|code)?\s*(?::|#|\bis\b)?\s*(?<v>(?=[A-Z\d-]*\d{3})[A-Z\d][A-Z\d-]{3,})\b/i, ok: (v) => !/^(?:19|20)\d{2}$/.test(v) },
  { kind: 'address', noun: 'address', re: /\b\d{1,5}[A-Za-z]?,?\s+(?:[A-Z][\w'’.]*\s+){1,4}(?:Street|St|Road|Rd|Lane|Ln|Avenue|Ave|Drive|Dr|Boulevard|Blvd|Court|Ct|Crescent|Way|Terrace|Close|Place|Square|Nagar|Marg|Colony|Sector)\b(?:,?\s+[A-Z][\w’']+,?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?)?/ },
  { kind: 'address', noun: 'address', re: /\b\d{1,5}\s+(?!way\b|one\b|minutes?\b)[a-z]+\s+(?:street|road|avenue|lane)\b/i },
  { kind: 'address', noun: 'address', re: /\b(?:apt|flat|apartment|suite)\.?\s?#?\d+[A-Z]?\b/i },
  { kind: 'address', noun: 'postcode', re: /\b[A-Z]{1,2}\d[A-Z\d]?\s\d[A-Z]{2}\b/ },
  { kind: 'address', noun: 'postcode', re: /\b(?:zip(?: code)?|postal code|postcode|pin ?code)\s*(?::|\bis\b)?\s*(?<v>\d{5,6})\b/i },
  { kind: 'contact', noun: 'phone', re: /(?<![\d#$€£₹.-])(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)\s?)?\d{2,5}[\s-]\d{2,5}(?:[\s-]\d{2,5}){0,2}(?![\d.]\d)|\+\d{9,14}\b/, ok: (v) => v.replace(/\D/g, '').length >= 8 || /^\d{3}-\d{4}$/.test(v) },
  { kind: 'account', noun: 'number', re: /(?<![\d$€£₹.,])\d{8,12}\b/ },
  { kind: 'age', noun: 'age', re: /\b\d{1,2}[- ]year[- ]old\b|\b\d{1,2}\s+(?:years|yrs) old\b|\b\d{1,2}\s?y\/?o\b/i },
  { kind: 'place', noun: '', re: new RegExp(String.raw`\bUniversity of ${CAPS}|(?:${CAP}\s+){1,4}(?:${PLACES})\b|(?:${CAP}\s+){1,3}(?:${LOCAL})\b`, 'u') },
  { kind: 'place', noun: 'workplace', re: new RegExp(String.raw`\b(?:[Ww]ork(?:s|ed|ing)?|[Jj]ob|[Ii]ntern(?:ed|ing|s|ship)?|[Ee]mployed)\s+(?:at|for)\s+(?<v>${CAPS})`, 'u') },
  { kind: 'place', noun: 'place', re: new RegExp(String.raw`\b(?:(?:[Ll]ive[sd]?|[Ll]iving|[Bb]ased|[Gg]rew up|[Bb]orn|[Ss]taying)\s+(?:in|near|at)|(?:I|[Ww]e|[Ss]he|[Hh]e|[Tt]hey)(?:’ve|'ve)?\s+(?:just\s+|recently\s+|have\s+|had\s+)?moved\s+to|\bI(?:’m|'m| am)\s+from)\s+(?<v>${CAPS})`, 'u') },
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]").replace(/\s+/g, '\\s+')
const EDGE = ['(?<![\\p{L}\\p{N}_])', '(?![\\p{L}\\p{N}_])'] as const
const bare = (s: string) => s.replace(/[.,;:!?)\]}'"’”]+$/, '')
const fold = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim()

/** Decides whether a word that is also a name is being used as one here. */
function looksLikeName(text: string, start: number, end: number): boolean {
  const after = text.slice(end)
  if (/^['’]s\b/.test(after)) return true
  const next = /^\s+([\p{L}\d]+)/u.exec(after)?.[1]?.toLowerCase()
  if (next && /^\d/.test(next)) return false
  const before = text.slice(0, start).trimEnd()
  const opens = !before || /[.!?:\n“"]$/.test(before) || /\n\s*$/.test(text.slice(0, start))
  return !opens || !next || !SENTENCE_NEXT.has(next)
}
const SENTENCE_NEXT = words(`you he she it they we i the a an this that these those there my your our his her their do be not never any anyone someone everyone
in on at of to for from up down out off by all today tomorrow tonight now then day days ago time`)

/** The names written in a stretch of text, in the order they appear. */
function namesIn(text: string): { name: string; at: number; title: boolean }[] {
  const out: { name: string; at: number; title: boolean }[] = []
  for (const m of text.matchAll(/\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Professor|Uncle|Auntie|Aunt)\.?\s+(\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}\p{Ll}[\p{L}'’-]*)?)/gu)) {
    const name = m[1]!.replace(/['’]s$/, '').split(' ').filter((w, i) => i === 0 || !NOT_NAMES.has(w.toLowerCase())).join(' ')
    out.push({ name: m[0].slice(0, m[0].length - m[1]!.length) + name, at: m.index, title: true })
  }
  const taken = (at: number) => out.some((o) => at >= o.at && at < o.at + o.name.length)
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_@])\p{Lu}[\p{L}'’-]*\p{L}/gu)) {
    const word = m[0].replace(/['’]s$/, '')
    const lower = word.toLowerCase()
    if (taken(m.index) || !FIRST_NAMES.has(lower)) continue
    const end = m.index + word.length
    const next = /^ (\p{Lu}\p{Ll}[\p{L}'’-]*)/u.exec(text.slice(end))?.[1]?.replace(/['’]s$/, '')
    const surname = next && !NOT_NAMES.has(next.toLowerCase()) && !FIRST_NAMES.has(next.toLowerCase()) ? ` ${next}` : ''
    if (!surname && ORDINARY.has(lower) && !looksLikeName(text, m.index, end)) continue
    out.push({ name: word + surname, at: m.index, title: false })
  }
  for (const m of text.matchAll(/\b(?:[Mm]y name is|[Mm]y name['’]s|[Hh]i|[Hh]ey|[Hh]ello|[Dd]ear|[Tt]hanks|[Tt]hank you|[Cc]heers|[Rr]egards),?\s+(\p{Lu}\p{Ll}+)\b/gu)) {
    const at = m.index + m[0].length - m[1]!.length
    if (!taken(at) && !NOT_NAMES.has(m[1]!.toLowerCase()) && !ROLES.has(m[1]!.toLowerCase())) out.push({ name: m[1]!, at, title: false })
  }
  return out.sort((a, b) => a.at - b.at)
}

export const isRole = (speaker: string) => {
  const parts = speaker.toLowerCase().match(/\p{L}+/gu) ?? []
  return parts.length > 0 && parts.every((p) => ROLES.has(p) || p === 'my' || p === 'the')
}

interface Person { full: string; first?: string; last?: string; values: Set<string>; at: number }

function findPeople(messages: readonly Pick<Message, 'speaker' | 'text'>[]): Person[] {
  const found: { name: string; title: boolean; at: number; speaker: boolean }[] = []
  let at = 0
  for (const m of messages) {
    if (m.speaker && !isRole(m.speaker)) found.push({ name: m.speaker, title: false, at: at++, speaker: true })
    for (const n of namesIn(m.text)) found.push({ ...n, at: at++, speaker: false })
  }
  const people: Person[] = []
  const split = (name: string, title: boolean) => (name.match(/\p{L}[\p{L}'’-]*/gu) ?? []).slice(title ? 1 : 0)
  // Full names settle who there is, so that a later "Maya" can be matched to Maya Rao.
  const order = found.map((f) => ({ ...f, parts: split(f.name, f.title) })).sort((a, b) => Number(b.parts.length > 1) - Number(a.parts.length > 1) || a.at - b.at)
  for (const f of order) {
    const same = people.find((p) => [...p.values].some((v) => fold(v) === fold(f.name)))
    if (same) { same.at = Math.min(same.at, f.at); same.values.add(f.name); continue }
    const [first, last] = f.title && f.parts.length === 1 ? [undefined, f.parts[0]] : [f.parts[0], f.parts.length > 1 ? f.parts.at(-1) : undefined]
    if (!last || !first) {
      const only = fold(first ?? last ?? '')
      const match = only ? people.filter((p) => [p.first, p.last].some((x) => x && fold(x) === only)) : []
      if (match.length) {
        for (const p of match) p.at = Math.min(p.at, f.at)
        if (match.length === 1) match[0]!.values.add(f.name)
        continue
      }
    }
    people.push({ full: f.name, first, last, values: new Set([f.name]), at: f.at })
  }
  return people.sort((a, b) => a.at - b.at)
}

export const letters = (n: number): string => (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26))

const ageBand = (v: string) => { const n = parseInt(v, 10); return n < 18 ? 'under 18' : `${Math.floor(n / 10) * 10}s` }

/** Finds everyone and everything the copy should not name. */
export function findEntities(messages: readonly Pick<Message, 'speaker' | 'text'>[], extra: readonly Extra[] = []): Entity[] {
  const everything = messages.map((m) => `${m.speaker ?? ''}\n${m.text}`).join('\n')
  const people = findPeople(messages)
  const entities: Entity[] = []
  const counts = new Map<string, number>()
  for (const p of people) for (const part of new Set([p.first, p.last].flatMap((x) => (x ? [fold(x)] : [])))) counts.set(part, (counts.get(part) ?? 0) + 1)

  let letter = 0
  const either = new Map<string, { value: string; labels: string[] }>()
  for (const p of people) {
    // If the conversation already says "Person A", that letter is taken.
    while (new RegExp(`\\bPerson ${letters(letter)}\\b`, 'i').test(everything)) letter++
    const label = `Person ${letters(letter++)}`
    const values = new Set(p.values), careful = new Set<string>()
    for (const part of [p.first, p.last]) {
      if (!part || part.length < 2) continue
      if (counts.get(fold(part))! > 1) {
        const group = either.get(fold(part)) ?? { value: part, labels: [] }
        group.labels.push(label)
        either.set(fold(part), group)
        values.delete(part)
      } else values.add(part)
    }
    for (const v of values) if (!/\s/.test(v) && (ORDINARY.has(v.toLowerCase()) || (!FIRST_NAMES.has(v.toLowerCase()) && v !== v.toLowerCase()))) careful.add(v)
    if (p.full && !values.size) values.add(p.full)
    entities.push({ id: `person:${fold(p.full)}`, kind: 'person', label, values: [...values].sort((a, b) => b.length - a.length), careful })
  }
  for (const [key, g] of either) entities.push({ id: `either:${key}`, kind: 'person', label: g.labels.join(' or '), values: [g.value], careful: new Set() })

  const names = new Set(entities.flatMap((e) => e.values.map(fold)))
  const found: { kind: EntityKind; noun: string; value: string }[] = []
  for (const { text } of messages) {
    const taken: [number, number][] = []
    for (const p of PATTERNS) {
      for (const m of text.matchAll(new RegExp(p.re.source, p.re.flags.replace('g', '') + 'g'))) {
        let value = bare(m.groups?.v ?? m[0])
        let from = m.index + (m.groups?.v ? m[0].lastIndexOf(m.groups.v) : 0)
        let noun = p.noun
        if (p.kind === 'place') {
          for (let cut = OPENERS.exec(value); cut; cut = OPENERS.exec(value)) { value = value.slice(cut[0].length); from += cut[0].length }
          const parts = value.split(/\s+/)
          if (!noun) {
            noun = value.startsWith('University of') ? 'university' : parts.at(-1)!.toLowerCase()
            const naming = value.startsWith('University of') ? parts.slice(2) : parts.slice(0, -1)
            if (!naming.length || naming.every((w) => VAGUE.has(w.toLowerCase()))) continue
            // "Tell Maya station is closed" names a person, not a station.
            if (/^\p{Ll}/u.test(parts.at(-1)!) && naming.some((w) => names.has(fold(w)))) continue
          } else {
            while (parts.length && NOT_NAMES.has(parts.at(-1)!.toLowerCase())) parts.pop()
            value = parts.join(' ')
            if (!value || NOT_NAMES.has(parts[0]!.toLowerCase()) || names.has(fold(value)) || names.has(fold(parts[0]!))) continue
          }
        }
        const to = from + value.length
        if (!value || (p.ok && !p.ok(value, text, from)) || taken.some(([a, b]) => from < b && to > a)) continue
        if (noun === 'handle') {
          const person = entities.find((e) => e.kind === 'person' && e.values.some((v) => fold(v) === fold(value.slice(1))))
          if (person) continue
        }
        taken.push([from, to])
        if (!noun) continue
        if (noun === 'account number' && hasFullCard(value)) noun = 'card number'
        found.push({ kind: p.kind, noun, value })
      }
    }
  }
  for (const x of extra) {
    const target = x.as && entities.find((e) => e.id === x.as)
    // The user says this spelling is the name too, so it no longer has to look like one.
    if (target) { target.values.push(x.value); target.careful = new Set([...target.careful].filter((v) => fold(v) !== fold(x.value))) } else if (!names.has(fold(x.value))) found.push({ kind: 'custom', noun: 'detail', value: x.value.trim() })
  }

  const compact = (s: string) => fold(s).replace(/[\s()-]/g, '')
  const groups = new Map<string, { kind: EntityKind; noun: string; values: Set<string> }>()
  // Something hidden by hand may already be covered as part of a longer detail.
  for (const f of found) {
    const id = `${f.kind}:${compact(f.value)}`
    const same = [...groups].find(([key]) => key.slice(key.indexOf(':') + 1) === compact(f.value))
    if (same) same[1].values.add(f.value)
    else groups.set(id, { ...f, values: new Set([f.value]) })
  }
  const title = (g: { kind: EntityKind; noun: string; values: Set<string> }) => (g.noun === 'age' ? ageBand([...g.values][0]!) : g.noun)
  const total = new Map<string, number>(), used = new Map<string, number>()
  for (const g of groups.values()) total.set(title(g), (total.get(title(g)) ?? 0) + 1)
  for (const [id, g] of groups) {
    const noun = title(g), n = (used.get(noun) ?? 0) + 1
    used.set(noun, n)
    entities.push({ id, kind: g.kind, label: total.get(noun)! > 1 ? `[${noun}${g.noun === 'age' ? ' #' : ' '}${n}]` : `[${noun}]`, values: [...g.values], careful: new Set() })
  }
  return entities
}

/** Marks every mention of a known entity. Longer spellings win, so "Maya Rao" is one mention and not two. */
export function mark(segments: readonly Segment[], entities: readonly Entity[], strict = false): Segment[] {
  const lookup = new Map<string, { entity: Entity; value: string }>()
  for (const entity of entities) for (const value of entity.values) if (!lookup.has(fold(value))) lookup.set(fold(value), { entity, value })
  if (!lookup.size) return [...segments]
  const all = [...lookup.values()].map((x) => x.value).sort((a, b) => b.length - a.length).map(escape)
  const re = new RegExp(`${EDGE[0]}(?:${all.join('|')})${EDGE[1]}`, 'giu')
  return segments.flatMap((s) => {
    if (s.e) return [s]
    const out: Segment[] = []
    let from = 0
    for (const m of s.t.matchAll(re)) {
      const hit = lookup.get(fold(m[0]))
      if (!hit) continue
      if (hit.entity.careful.has(hit.value)) {
        const ordinary = ORDINARY.has(hit.value.toLowerCase())
        if (!strict && (m[0] !== hit.value || !looksLikeName(s.t, m.index, m.index + m[0].length))) continue
        if (strict && ordinary && m[0] === hit.value.toLowerCase() && m[0] !== hit.value) continue
      }
      if (m.index > from) out.push({ t: s.t.slice(from, m.index) })
      out.push({ t: m[0], e: hit.entity.id })
      from = m.index + m[0].length
    }
    if (from < s.t.length || !out.length) out.push({ t: s.t.slice(from) })
    return out
  })
}

/** Turns text the user typed back into segments, so that "Person A" keeps standing for the same person. */
export function fromCopy(text: string, labels: ReadonlyMap<string, string>, entities: readonly Entity[]): Segment[] {
  const byLabel = new Map([...labels].map(([id, label]) => [label, id]))
  if (!byLabel.size) return [{ t: text }]
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${[...byLabel.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\p{L}\\p{N}_])`, 'gu')
  const out: Segment[] = []
  let from = 0
  for (const m of text.matchAll(re)) {
    const id = byLabel.get(m[0])
    if (!id) continue
    if (m.index > from) out.push({ t: text.slice(from, m.index) })
    out.push({ t: entities.find((e) => e.id === id)!.values[0]!, e: id })
    from = m.index + m[0].length
  }
  if (from < text.length || !out.length) out.push({ t: text.slice(from) })
  return out
}

const ACTS = /^\s+(?:said|says|told|tells|asked|asks|thinks|thought|wants|wanted|agreed|heard|came|went|owes|owed|paid|promised|called|texted|knows|knew|lied|replied|wrote|and \p{Lu})/u

/** Capitalised words that may be names or places but that no rule recognises. The user decides. */
export function unsure(texts: readonly (readonly Segment[])[]): string[] {
  const out = new Map<string, number>()
  for (const segments of texts) {
    let before = ''
    for (const s of segments) {
      if (!s.e) for (const m of s.t.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}_\[])\p{Lu}[\p{L}'’-]*\p{Ll}(?: \p{Lu}[\p{L}'’-]*\p{Ll})*`, 'gu'))) {
        const lead = (before + s.t.slice(0, m.index)).trimEnd()
        let parts = m[0].split(' ')
        if (!lead || /[.!?:\n“"]$/.test(lead) || /\n\s*$/.test(before + s.t.slice(0, m.index))) parts = (parts.length > 1 && !NOT_NAMES.has(parts[0]!.toLowerCase())) || ACTS.test(s.t.slice(m.index + m[0].length)) ? parts : parts.slice(1)
        while (parts.length && NOT_NAMES.has(parts[0]!.toLowerCase().replace(/['’].*$/, ''))) parts.shift()
        while (parts.length && NOT_NAMES.has(parts.at(-1)!.toLowerCase().replace(/['’].*$/, ''))) parts.pop()
        const value = parts.join(' ').replace(/['’]s$/, '')
        if (value.length > 2 && !ROLES.has(value.toLowerCase())) out.set(value, (out.get(value) ?? 0) + 1)
      }
      before += s.t
    }
  }
  return [...out].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 12)
}

/** Values that can still be read in the finished text although the user asked for them to be replaced. */
export function stillThere(text: string, entities: readonly Entity[]): { entity: Entity; value: string }[] {
  const flat = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  return entities.flatMap((entity) => {
    for (const value of entity.values) {
      const hit = entity.kind === 'person' || value.replace(/\W/g, '').length < 6
        ? (!ORDINARY.has(value.toLowerCase()) || /\s/.test(value)) && new RegExp(EDGE[0] + escape(value) + EDGE[1], 'iu').exec(text)?.[0]
        : flat.includes(value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) && value
      if (hit) return [{ entity, value: hit }]
    }
    return []
  })
}
