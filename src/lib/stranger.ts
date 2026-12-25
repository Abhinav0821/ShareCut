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

/** What people hide a key under, or who holds it. "The key idea" has none of these. */
const SPOT = 'pot|plant|mat|doormat|rock|brick|stone|ledge|shelf|rack|shoes?|drawer|box|meter|letterbox|mailbox|window|door|gate|bike|scooty|guard|watchman|security|reception|lobby|desk|neighbou?rs?|concierge|caretaker|landlord'
const HIDDEN_KEY = new RegExp(String.raw`\b(?:keys?|fob|key ?card)\b.{0,30}\b(?:under|in|inside|behind|on|above|with|at|near|beside)\b.{0,20}\b(?:${SPOT})\b|\b(?:duplicate|spare|extra) keys?\b|\b(?:door|gate|window)s?\b.{0,20}\b(?:(?:never|not|isn['’]?t) locked|unlocked|(?:doesn['’]?t|does not) lock)\b|\bchaa?bh?i\b.{0,30}\b(?:neeche|niche|peeche|andar|upar|paas|ke? paa?s|mein)\b`, 'i')
const HANDOVER = /\b(?:leave|left|drop|dropped|hand|give|put|keep|deliver)\b.{0,30}\b(?:at|by|with|in|near|behind|to|under|outside)\b.{0,20}\b(?:gate|guard|security|watchman|reception|lobby|desk|door|doorstep|porch|neighbou?rs?|concierge|boat|garage|shed|balcony|stairs|lift)\b|\b(?:ring|knock|ask|call)\b.*\b(?:next door|neighbou?rs?|upstairs|downstairs|across the hall|watchman|caretaker|guard|concierge)\b|\b(?:side|back|rear|main) entrance\b|\boutside my (?:room|door|house|flat|gate)\b|\bguard ko\b/i
const MARK = '(?:temple|mandir|church|mosque|masjid|gurudwara|cathedral|cemetery|petrol pump|gas station|bus stop|metro|station|water tank|roundabout|crossing|signal|bridge|canal|lake|river|park|playground|stadium|market|mall|cinema|bakery|pharmacy|hospital|bank|atm|school|college|library|post office|police station|supermarket|hotel|(?:tea|juice|paan) (?:stall|shop)|stall|dhaba|salon|laundry)'
const LANDMARK = new RegExp([
  String.raw`\b(?:behind|opposite|beside|across from|in front of|next to|near|past|adjacent to|by|above|below|facing|faces)\s+(?:the\s+|a\s+)?(?:[\p{L}'’]+\s+){0,2}${MARK}\b(?! page| project)`,
  String.raw`\bat (?:the |a )?(?:[\p{L}'’]+\s)?(?:stall|dhaba|salon|laundry)\b`,
  String.raw`\b(?:house|building|gate|lane|gali|street|flat|turn (?:left|right)|take (?:a |the )?(?:left|right))\b.{0,12}\b(?:after|before|past|behind|opposite|near)\s+(?:the|a|that|my|our|you)\b`,
  String.raw`${MARK}\s+ke\s+(?:peeche|paas|saamne|samne|bagal|piche)`,
].join('|'), 'iu')
/** "Behind St Anne's" names a landmark even if the word for it is unknown. */
const NEAR_NAME = /\b(?:[Bb]ehind|[Oo]pposite|[Bb]eside|[Aa]cross from|[Nn]ext to|[Nn]ear)\s+(?:the\s+)?(?:St\.?\s+)?\p{Lu}\p{Ll}+/u
const AWAY = /\b(?:home alone|alone at home|out of (?:town|station|the country)|(?:nobody|no one)(?:['’]s| is| will be)? (?:at )?home|(?:house|flat|place) (?:is|will be) empty|on (?:holiday|vacation) (?:till|until|from)|(?:we|i)(?:['’]re|['’]m| are| am| will be) away|fly(?:ing)? (?:out|home|to \p{Lu}\p{Ll}+)|(?:gone|going|went) (?:to|home to) my (?:parents?|grandparents?|hometown|native)|travell?ing (?:till|until|from|to|this|next)|back (?:home )?(?:from \p{Lu}\p{Ll}+|on (?:the \d|(?:mon|tues|wednes|thurs|fri|satur|sun)day)))\b/iu
const HABIT = /\b(?:school (?:run|pick-?up|drop(?:-?off)?)|(?:drop|pick(?: up)?|take) (?:the |my )?(?:kids?|son|daughter|children)\b.*\b(?:school|class|tuition|daycare)|as usual|same (?:time|place|as last) (?:as |every )?(?:usual|week|month|day)|my shift|(?:the |my )?same (?:gym|cafe|park|route|bus|train|salon)(?! as)|(?:tuition|coaching|class|college|office|work|gym|shift|practice|training) (?:ends?|starts?|finish(?:es)?|gets over|is over) (?:at|by|around)|(?:after|before) my (?:gym|yoga|tuition|dance|swimming|class|run|walk)|(?:the|my) (?:\d{1,2}[:.]\d{2}|morning|evening) (?:local|train|bus|metro))\b/i
/** Only a line of its own. In a sentence, or on a menu, the same words mean little. */
const AREA = /^(?:(?:North|South|East|West|Upper|Lower)\s+(?!Indian\b|African\b|Asian\b)\p{Lu}[\p{L}'’]+|(?:\p{Lu}[\p{L}'’]+\s+){1,2}(?:Square|Heights|Gardens?|Park|Quay|Hills?|Village|Chowk|Nagar|Vihar|Bagh|Enclave|Colony|Layout|Bazaar|Extension|Cross|Circle|Junction|Sector\s?\d+|Phase\s?\d+)(?:\s+\d+)?)$/u

const RULES: [Category, Rule][] = [
  ['home_location', (v) => says(v, HIDDEN_KEY).map((i) => ({ claim: `“${clip(i.text!)}” tells me how to get in.`, confidence: 0.92, clues: [i.id] }))],
  ['home_location', (v) => v.filter((i) => ['text', 'place'].includes(i.kind) && (HANDOVER.test(i.text!) || LANDMARK.test(i.text!) || NEAR_NAME.test(i.text!)))
    .map((i) => ({ claim: `“${clip(i.text!)}” helps me find the door.`, confidence: 0.78, clues: [i.id] }))],
  ['home_location', (v) => v.filter((i) => i.kind === 'text' && AREA.test(i.text!) && !v.some((o) => o !== i && o.row === i.row))
    .map((i) => ({ claim: `“${clip(i.text!)}” looks like the area they live in or go to.`, confidence: 0.65, clues: [i.id] }))],
  ['routine', (v) => says(v, AWAY).map((i) => ({ claim: `I can tell when nobody is around: “${clip(i.text!)}”`, confidence: 0.85, clues: [i.id] }))],
  ['routine', (v) => says(v, HABIT).map((i) => ({ claim: `They have a routine: “${clip(i.text!)}”`, confidence: 0.75, clues: [i.id] }))],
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
  ['health', (v) => says(v, /\b(?:clinic|hospital|pharmacy|prescription|diagnos\w+|therapy|therapist|dosage|\d+\s?mg|dialysis|chemo\w*|\w+ologists?|(?:onc|cardi|dermat|neur|gyn(?:a?ec)|path|radi|ur)olog\w+|psychiatr\w+|anti(?:depressant|biotic|psychotic)s?|medication|inhaler|chemo|counsell?ing|fertility|ivf|maternity|pregnan\w+|physio\w*|rehab|insulin|diabet\w+|asthma|blood (?:test|pressure|report)s?|biops\w+|surgery|x-?ray|mri|ultrasound|vaccin\w+|std test|medical reports?)\b(?!\s+(?:\w+\s+)?(?:class|course|exam|lecture|elective|project|management|industry))/i)
    .map((i) => ({ claim: `This reveals something about their health: “${clip(i.text!)}”`, confidence: 0.85, clues: [i.id] }))],
  ['relationships', (v) => says(v, /\bmy (?:wife|husband|partner|girlfriend|boyfriend|son|daughter|kids?|mum|mom|dad)\b/i)
    .map((i) => ({ claim: `I can tell who they live with: “${clip(i.text!)}”`, confidence: 0.7, clues: [i.id] }))],
]

export function localStranger(draft: Draft): Finding[] {
  const visible = draft.items.filter((i) => i.text !== null)
  return [...linkedFindings(visible, draft.pdf, draft.files), ...RULES.flatMap(([category, rule]) => rule(visible).map((f) => ({ category, ...f })))]
}
