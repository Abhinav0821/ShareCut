import type { Audience, Category, Draft, DraftItem, Finding, Kind, TextAudience, TextDraft, TextFinding, TextVerdict } from '../../../shared/types.ts'
import { withholdRaw } from '../../../shared/patterns.ts'
import { relevant } from '../negotiate.ts'
import { localStranger } from '../stranger.ts'
import { meaningChanges, type Change } from './meaning.ts'
import { findEntities, fromCopy, isRole, mark, stillThere, type Entity, type Extra, type Segment } from './entities.ts'
import type { Message } from './parse.ts'

/** Everything the user has decided. Undo restores a whole Plan. */
export interface Plan {
  edits: ReadonlyMap<string, readonly Segment[]>
  /** 'exact' keeps every character. 'covered' keeps the wording but still replaces names and details. */
  locks: ReadonlyMap<string, 'exact' | 'covered'>
  out: ReadonlySet<string>
  /** Overrides whether an entity is readable in the copy. */
  shown: ReadonlyMap<string, boolean>
  labels: ReadonlyMap<string, string>
  extra: readonly Extra[]
  times: boolean
  /** Edits whose change of meaning the user has looked at and wants, by message, with the wording they agreed to. */
  accepted: ReadonlyMap<string, string>
  /** Findings the user is happy to share. */
  fine: ReadonlySet<string>
}
export const NEW_PLAN: Plan = { edits: new Map(), locks: new Map(), out: new Set(), shown: new Map(), labels: new Map(), extra: [], times: false, accepted: new Map(), fine: new Set() }

export interface Row {
  id: string
  message: Message
  /** The original, with every known mention marked. */
  original: Segment[]
  copy: Segment[]
  speaker: string | null
  /** The original wording with the same replacements: what an edit is compared with. */
  before: string
  after: string
  edited: boolean
  lock?: 'exact' | 'covered'
  out: boolean
  changes: Change[]
  /** Replaced values that can still be read in this message. */
  exposed: { entity: Entity; value: string }[]
}
export interface View { rows: Row[]; entities: Entity[]; labels: ReadonlyMap<string, string>; hidden: ReadonlySet<string> }

const plain = (segments: readonly Segment[]) => segments.map((s) => s.t).join('')

/** Works out the whole copy from the original and the user's decisions. Nothing is stored that could fall out of step. */
export function build(messages: readonly Message[], plan: Plan, audience: TextAudience): View {
  const edits = [...plan.edits].map(([, s]) => ({ speaker: null, text: s.filter((x) => !x.e).map((x) => x.t).join('\n') }))
  const entities = findEntities([...messages, ...edits], plan.extra)
  // Friends know who is who. Everyone else gets letters.
  const hidden = new Set(entities.filter((e) => !(plan.shown.get(e.id) ?? (audience === 'friends' && e.kind === 'person'))).map((e) => e.id))
  const labels = new Map(entities.map((e) => [e.id, plan.labels.get(e.id) ?? e.label]))
  // "Person A or C" follows whatever those two are called now.
  for (const e of entities) if (e.id.startsWith('either:')) {
    labels.set(e.id, e.label.split(' or ').map((l) => { const p = entities.find((x) => x.kind === 'person' && x.label === l && !x.id.startsWith('either:')); return p ? labels.get(p.id)! : l }).join(' or '))
  }
  const secret = entities.filter((e) => hidden.has(e.id))
  const read = (segments: readonly Segment[]) => segments.map((s) => (s.e && hidden.has(s.e) ? labels.get(s.e)! : s.t)).join('')
  const names = [...labels.values()]

  const rows = messages.map((message): Row => {
    const lock = plan.locks.get(message.id)
    const original = mark([{ t: message.text }], entities)
    const edit = lock ? undefined : plan.edits.get(message.id)
    const copy = lock === 'exact' ? [{ t: message.text }] : edit ? mark(edit, entities) : original
    const before = read(original), after = read(copy)
    const person = message.speaker && !isRole(message.speaker) ? entities.find((e) => e.kind === 'person' && e.values.includes(message.speaker!)) : undefined
    return {
      id: message.id, message, original, copy, before, after, lock, out: plan.out.has(message.id), edited: !!edit && before !== after,
      speaker: person && hidden.has(person.id) ? labels.get(person.id)! : message.speaker,
      changes: edit ? meaningChanges(before, after, names) : [],
      exposed: stillThere(copy.map((s) => (s.e && hidden.has(s.e) ? '\u0000' : s.t)).join(''), secret),
    }
  })
  return { rows, entities, labels, hidden }
}

/** Turns what the user typed into an edit that survives renaming and later replacements. */
export const typed = (text: string, view: View): Segment[] =>
  fromCopy(text, new Map([...view.labels].filter(([id]) => view.hidden.has(id))), view.entities)

/** The text that is copied. A left-out message leaves a visible mark, so nobody mistakes the copy for the whole conversation. */
export function finalText(rows: readonly Row[], times: boolean): string {
  let text = '', skipped = 0
  const put = (line: string, gap: boolean) => { text += (text ? (gap ? '\n\n' : '\n') : '') + line }
  const note = () => { if (skipped) put(`[${skipped === 1 ? '1 message' : `${skipped} messages`} left out]`, false); skipped = 0 }
  for (const r of rows) {
    if (r.out) { skipped++; continue }
    note()
    put(`${times && r.message.time ? `[${r.message.time}] ` : ''}${r.speaker ? `${r.speaker}: ` : ''}${r.after}`, r.message.gap)
  }
  note()
  return text
}

/** Meaning changes nobody has agreed to yet. Gemini's view is added where the rules saw nothing. */
export const openChanges = (r: Row, plan: Plan, extra: readonly { id: string; why: string }[] = []) =>
  r.out || plan.accepted.get(r.id) === r.after ? [] : r.changes.length ? r.changes : (r.edited ? extra.filter((c) => c.id === r.id).map((c) => ({ was: r.before, now: r.after, why: [c.why] })) : [])

/** What Gemini would receive. The names are already replaced, in the user's own claim as well. */
export function toTextDraft(view: View, audience: TextAudience, claim: string): TextDraft {
  // Exact locks preserve the local copy. Reapply the privacy policy to every outgoing string.
  const protectedEntities = view.entities.filter((e) => view.hidden.has(e.id) || e.kind === 'person')
  const read = (text: string) => withholdRaw(mark([{ t: text }], protectedEntities, true)
    .map((part) => part.e ? view.labels.get(part.e)! : part.t).join(''))
  return {
    audience, claim: read(claim).slice(0, 200),
    messages: view.rows.map((r) => r.out ? { id: r.id, speaker: null, text: '[message left out]' } : {
      id: r.id, speaker: r.speaker && read(r.speaker).slice(0, 80), text: read(r.after),
      ...(r.edited ? { was: read(r.before) } : {}), ...(r.lock ? { locked: true } : {}),
    }),
  }
}

export const findingKey = (f: TextFinding) => `${f.category}|${f.clues.map((c) => `${c.id}:${c.quote}`).join('|')}`

const KIND: Record<Entity['kind'], Kind | undefined> = {
  person: 'name', contact: 'phone', secret: 'secret', account: 'account', order: 'order', address: 'address', place: 'place', link: 'link', username: 'username', ip: 'ip', age: undefined, custom: undefined,
}
const SINGLED = /\b(?:i['’]?m|i am|i was|as|being|she['’]?s|he['’]?s) (?:the|our|their) (?:only|first|youngest|oldest|head|sole|last)\b|\bthe only (?:one|person|woman|man|girl|boy|doctor|nurse|teacher|engineer|manager|student|employee)\b/i
const AGED = /\bi(?:['’]?m| am) (?:1[3-9]|[2-9]\d)\b(?!\s*(?:%|min|mile|km|minutes|hours|days|weeks|percent|pounds|dollars|euros|or|years? (?:in|into)))/i

/** The on-device Stranger reads the finished words only, sentence by sentence. */
export function deviceStranger(view: View, audience: TextAudience): TextFinding[] {
  const items: DraftItem[] = []
  const quotes = new Map<string, { id: string; quote: string }>()
  const more: TextFinding[] = []
  const add = (kind: Kind, row: number, text: string, id: string) => {
    const key = `x${items.length}`
    items.push({ id: key, row, kind, text })
    quotes.set(key, { id, quote: text })
  }
  let row = 0
  for (const r of view.rows) {
    if (r.out) continue
    row += 2
    const seen = new Set<string>()
    for (const s of mark([{ t: r.after }], view.entities)) {
      const entity = s.e && view.entities.find((e) => e.id === s.e)
      if (!entity || seen.has(entity.id)) continue
      seen.add(entity.id)
      const kind = KIND[entity.kind]
      if (kind) add(kind, row, s.t, r.id)
    }
    for (const sentence of r.after.split(/(?<=[.!?])\s+|\n+/)) {
      if (!sentence.trim()) continue
      row += 2
      add('text', row, sentence.trim(), r.id)
      for (const t of sentence.matchAll(/\b\d{1,2}[:.]\d{2}\s?(?:am|pm)?\b/gi)) add('time', row, t[0], r.id)
      const say = (category: Category, claim: string, confidence: number) => more.push({ category, claim, confidence, clues: [{ id: r.id, quote: sentence.trim(), instead: '' }] })
      if (SINGLED.test(sentence)) say('identity', 'This singles one person out. Someone who knows the group could tell who it is.', 0.8)
      if (AGED.test(sentence)) say('identity', 'This gives their age, which narrows down who they are.', 0.6)
    }
  }
  const reader: Audience = audience === 'ai' ? 'public' : audience
  const draft: Draft = { audience: reader, claim: '', items }
  const found = localStranger(draft).map((f): TextFinding => {
    const seen = new Set<string>()
    const clues = f.clues.flatMap((c) => { const q = quotes.get(c)!; const k = q.id + q.quote; if (seen.has(k)) return []; seen.add(k); return [{ ...q, instead: '' }] })
    return { category: f.category, claim: f.claim, confidence: f.confidence, clues }
  })
  return worth([...more, ...found], audience)
}

/** Drops what the audience already knows and weak guesses, by the same rule as for pictures. */
export function worth(findings: TextFinding[], audience: TextAudience): TextFinding[] {
  const asPicture = findings.map((f, i): Finding => ({ category: f.category, claim: f.claim, confidence: f.confidence, clues: [String(i)] }))
  const kept = new Set(relevant(asPicture, audience === 'ai' ? 'public' : audience, () => true).map((f) => f.clues[0]))
  const seen = new Set<string>()
  return findings.filter((f, i) => { const k = findingKey(f); if (!kept.has(String(i)) || seen.has(k)) return false; seen.add(k); return true })
}

export const TEXT_CLAIMS = [
  { id: 'who', label: 'who said what' },
  { id: 'agreed', label: 'what was agreed' },
  { id: 'order', label: 'how it happened, in order' },
  { id: 'quote', label: 'the exact words of a message' },
] as const

const STOP = new Set('that this they them with from have been were what when where which will would there their about into your mine just only the and was for are not but has had did said say'.split(' '))

/** The on-device Recipient checks structure. It says plainly that it cannot judge the argument itself. */
export function deviceRecipient(view: View, plan: Plan, claim: string): TextVerdict {
  const kept = view.rows.filter((r) => !r.out)
  const no = (say: string, changes: TextVerdict['changes'] = []): TextVerdict => ({ satisfied: false, say, changes })
  if (!kept.length) return no('Every message is left out. There is nothing to read.')
  const changed = kept.filter((r) => openChanges(r, plan).length)
  if (changed.length) return no(changed.length === 1 ? 'One message may not mean what it did. Check the change marked below it.' : `${changed.length} messages may not mean what they did. Check the changes marked below them.`)
  const left = view.rows.length - kept.length
  const gap = left ? ` I can see that ${left === 1 ? 'one message is' : `${left} messages are`} left out.` : ''
  const preset = TEXT_CLAIMS.find((c) => c.label === claim)
  if (preset?.id === 'who' && kept.some((r) => !r.speaker || r.speaker.includes(' or '))) return no('I can’t tell who is speaking. Put a name and a colon before each message, such as “Maya: hello”.')
  if (preset?.id === 'quote' && !kept.some((r) => r.lock === 'exact')) return no('Which message matters? Lock it, so its wording can’t change.')
  if (preset?.id === 'agreed') {
    const uncertain = /\b(?:might|may|could|would|perhaps|maybe|possibly|probably|if|unless|assuming|pending|depends|considering|not|never|no|yet|refused?|declined?|rejected?|denied|disagree\w*|unable|unsure)\b|n['’]t\b|\?/i
    const commitment = /\b(?:agree(?:d)?|approv(?:e|ed)|accept(?:ed)?|confirm(?:ed)?|promise(?:d)?|deal|(?:i|we) (?:will|shall)|(?:i|we)['’]ll)\b/i
    const agreed = kept.some((r) => !uncertain.test(r.after) && commitment.test(r.after))
    if (!agreed) return no('I can’t confirm an agreement. Look for an explicit commitment without a condition or refusal.')
    return { satisfied: true, say: 'I found wording that suggests a commitment. Check what was agreed in context.' + gap, changes: [] }
  }
  if (preset) return {
    satisfied: true, changes: [],
    say: preset.id === 'quote' ? `The locked wording is untouched.${gap}`
      : 'The messages are in their original order. Check the wording and speaker labels.' + gap,
  }
  const words = mark([{ t: claim }], view.entities).map((s) => (s.e && view.hidden.has(s.e) ? ' ' : s.t)).join('').toLowerCase().match(/[\p{L}\d]{3,}/gu)?.filter((w) => !STOP.has(w)) ?? []
  const hit = kept.some((r) => words.some((w) => r.after.toLowerCase().includes(w.slice(0, 6))))
  return hit ? { satisfied: true, say: `The words of your point are still there. I only match keywords, so read it through once.${gap}`, changes: [] }
    : no('I can’t match your point to any message. Check it yourself, or ask Gemini.')
}

export const allText = (view: View) => view.rows.map((r) => plain(r.copy))
