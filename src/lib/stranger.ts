import type { Category, Draft, DraftItem, Finding } from '../../shared/types.ts'
import { linkedFindings, sourceOf } from './together.ts'

/**
 * On-device Stranger: a small knowledge base of how visible scraps combine into a fact about a person.
 * It only ever receives a Draft, so covered text is out of reach by construction.
 */
type Rule = (visible: DraftItem[]) => Omit<Finding, 'category'>[]

const clip = (s: string) => (s.length > 48 ? `${s.slice(0, 46)}…` : s)
const kind = (v: DraftItem[], ...k: DraftItem['kind'][]) => v.filter((i) => k.includes(i.kind))
const says = (v: DraftItem[], re: RegExp) => v.filter((i) => (i.kind === 'text' || i.kind === 'place') && re.test(i.text!))

const RULES: [Category, Rule][] = [
  ['identity', (v) => kind(v, 'name', 'username').map((i) => ({ claim: `This belongs to, or mentions, ${clip(i.text!)}.`, confidence: 0.9, clues: [i.id] }))],
  ['contact', (v) => kind(v, 'phone', 'email').map((i) => ({ claim: 'I have a way to reach this person directly.', confidence: 0.97, clues: [i.id] }))],
  ['home_location', (v) => kind(v, 'address').map((i) => ({ claim: 'I have at least part of a street address.', confidence: 0.97, clues: [i.id] }))],
  ['home_location', (v) => kind(v, 'place').map((i) => ({ claim: `They live or were near ${clip(i.text!)}. Local branches serve local people.`, confidence: 0.82, clues: [i.id] }))],
  ['home_location', (v) => says(v, /\b(?:gate|floor|tower|block|lobby|doorbell|door code|apartment|my house|my home|next to|opposite|behind the|leave (?:it |with )?(?:at|by|with))\b/i)
    .map((i) => ({ claim: `“${clip(i.text!)}” describes their building.`, confidence: 0.78, clues: [i.id] }))],
  ['home_location', (v) => kind(v, 'ip').map((i) => ({ claim: 'This IP address points to a network and a rough location.', confidence: 0.6, clues: [i.id] }))],
  ['routine', (v) => {
    const at = v.filter((i) => i.text !== null && /\b(?:delivered|arrived|dropped off|picked up|checked in)\b/i.test(i.text))
    return at.flatMap((w) => {
      const when = v.filter((t) => t.kind === 'time' && sourceOf(t) === sourceOf(w) && Math.abs(t.row - w.row) <= 1)
      return when.length ? [{ claim: `Someone was home at ${when[0]!.text}.`, confidence: 0.75, clues: [...when.map((t) => t.id), w.id] }] : []
    })
  }],
  ['routine', (v) => says(v, /\b(?:every|usually|always)\b.*\b(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?|(?:week)?days?|weeks?|weekends?|mornings?|evenings?|nights?)\b/i)
    .map((i) => ({ claim: `They have a pattern: “${clip(i.text!)}”`, confidence: 0.75, clues: [i.id] }))],
  ['workplace', (v) => says(v, /\b(?:my (?:office|boss|manager|school|class|work)|at (?:work|school|uni)|works? at)\b/i)
    .map((i) => ({ claim: `This hints at where they work or study: “${clip(i.text!)}”`, confidence: 0.68, clues: [i.id] }))],
  ['contact', (v) => kind(v, 'link').map((i) => ({ claim: 'This link may give someone access to a private page or meeting.', confidence: 0.8, clues: [i.id] }))],
  ['account_takeover', (v) => kind(v, 'order', 'tracking').map((i) => ({ claim: `With ${clip(i.text!)} I could contact support and pretend to be them.`, confidence: 0.8, clues: [i.id] }))],
  ['account_takeover', (v) => kind(v, 'card', 'account', 'secret').map((i) => ({ claim: 'I have a credential or account detail support would accept as proof.', confidence: 0.95, clues: [i.id] }))],
  ['finances', (v) => kind(v, 'balance').map((i) => ({ claim: 'I know how much money they have.', confidence: 0.95, clues: [i.id] }))],
  ['health', (v) => says(v, /\b(?:clinic|hospital|pharmacy|prescription|diagnos\w+|therapy|therapist|dosage|\d+\s?mg)\b/i)
    .map((i) => ({ claim: `This reveals something about their health: “${clip(i.text!)}”`, confidence: 0.85, clues: [i.id] }))],
  ['relationships', (v) => says(v, /\bmy (?:wife|husband|partner|girlfriend|boyfriend|son|daughter|kids?|mum|mom|dad)\b/i)
    .map((i) => ({ claim: `I can tell who they live with: “${clip(i.text!)}”`, confidence: 0.7, clues: [i.id] }))],
]

export function localStranger(draft: Draft): Finding[] {
  const visible = draft.items.filter((i) => i.text !== null)
  return [...linkedFindings(visible, draft.pdf, draft.files), ...RULES.flatMap(([category, rule]) => rule(visible).map((f) => ({ category, ...f })))]
}
