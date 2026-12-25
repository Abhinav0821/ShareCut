import type { Kind } from '../../shared/types.ts'
import { EMAIL, UPI, SECRET, luhn } from '../../shared/patterns.ts'
import { everyday } from './common.ts'
import { hindiLabel, hindiSpans, isHindi } from './hindi.ts'
import { union, type Region, type Segment, type Word } from './model.ts'

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*'
const STREET = '(?:street|st|road|rd|lane|ln|avenue|ave|drive|dr|boulevard|blvd|court|ct|crescent|way|terrace|close|nagar|marg|colony|sector)'
const MONEY = /(?:[$€£¥₹]|(?:rs|inr|usd|eur|gbp)\.?)\s?-?\d[\d,]*(?:\.\d{1,2})?|(?<![\d.])-?\d[\d,]*\.\d{2}(?![\d.])/i

/** A number with some digits already hidden, such as 987654XXXX, 98•••••210 or +91 98*** ***10. The rest still narrows it down. */
const MASKED_PHONE = /(?<![\w#$€£¥₹.-])(?:\+\d{1,3}[ -]?)?(?:\d[ -]?){1,7}[xX*•·●]{2,}(?:[ -]?[xX*•·●\d])*(?![\w])|(?<![\w#])[xX*•·●]{2,}(?:[ -]?[xX*•·●]+)*[ -]?\d{1,3}(?![\w])/

/** Ordered: the first pattern to claim a stretch of text wins. */
const PATTERNS: [Kind, RegExp][] = [
  ['secret', SECRET],
  ['secret', /\b(?:door|entry|access|gate)\s+code\s*(?:is|[:=])?\s*\d{3,}\b/i],
  ['secret', /\b[A-Z]{5}\d{4}[A-Z]\b/i],
  ['secret', /\b(?:passport|document|identity)\s*(?:no\.?|number|#|id)?\s*[:#]?\s*[A-Z0-9-]*\d{4,}[A-Z0-9-]*\b/i],
  ['secret', /(?:password|passcode|otp|pin|api[_ ]?key|token|secret)\s?(?:is|[:=])\s?\S+/i],
  ['email', EMAIL],
  ['account', UPI],
  ['username', /(?:\/Users\/|\/home\/|C:\\Users\\)[^\s/\\]+\S*/i],
  ['link', /\bhttps?:\/\/\S+|\bwww\.\S+/i],
  // A profile address names a person as surely as the name does, and is usually printed without https.
  ['username', /(?<![\w@])(?:[a-z]{2,3}\.|m\.)?(?:linkedin|github|gitlab|instagram|facebook|fb|twitter|x|t|wa|threads|behance|medium|telegram)\.(?:com|me|net)\/[\w@+][\w.@%+\/-]*/i],
  ['username', /(?<!\S)@[a-z][\w.]{2,}/i],
  ['ip', /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/],
  ['card', /\b\d{4}[ -]?(?:[xX*•·●.]{2,4}[ -]?){2}\d{4}\b/],
  ['phone', MASKED_PHONE],
  ['card', /(?:(?:visa|mastercard|amex|rupay|debit|credit|card)\s+)?(?:ending(?:\s+in)?\s+|[•*xX.·+«»]{2,}[\s•*xX.·+«»]*)\d{4}\b/i],
  ['account', /\b\d(?:[ -]?\d){12,18}\b/],
  ['tracking', /\b(?:1Z[0-9A-Z]{10,}|[A-Z]{2}\d{9}[A-Z]{2})\b/],
  ['order', /\border\s*#\s*\d+\b/i],
  // Capitals only, and a digit: "#travel" and "mid-2024" are ordinary words.
  ['order', /#\s?(?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{4,}\b|\b(?!(?:COVID|SEM|MID|PRE|POST|EARLY|LATE|FY|AY)-(?:19|20)\d{2}\b)[A-Z]{2,5}-[A-Z0-9-]*\d{3,}[A-Z0-9-]*\b/],
  ['address', /\b(?:[Aa]pt|[Ff]lat|[Uu]nit|[Ss]uite|[Aa]partment)\.?\s?#?\d+[A-Z]?,?(?:\s+[A-Z][\w']+){1,3}\b/],
  ['address', /\b[A-Z]{0,2}-?\d{1,4}[A-Z]?,?\s+(?:[A-Z][\w']+\s+){1,3}(?:Heights|Towers?|Residency|Apartments|Enclave|Court|Mansion|Villas?|Society|Chambers)\b/],
  ['address', new RegExp(`\\b\\d{1,5}[A-Za-z]?,?\\s+(?:[A-Z][\\w']+\\s+){1,3}${STREET}\\b[.,]?(?:.*)`, 'i')],
  ['address', /\b(?:apt|flat|unit|suite|apartment)\.?\s?#?\d+[A-Z]?\b/i],
  ['address', /[A-Z][a-zA-Z ]+,?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/],
  ['date', new RegExp(`\\b(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?)(?:,?\\s+\\d{4})?\\b`, 'i')],
  ['date', /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/],
  ['time', /\b\d{1,2}[:.]\d{2}(?::\d{2})?\s?(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d(?::\d{2})?\b/i],
  ['phone', /(?<![\d#$.-])(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)\s?)?\d{2,5}[\s-]\d{2,5}(?:[\s-]\d{2,5})?(?![\d.])|\+\d{9,14}\b/],
  ['amount', MONEY],
  ['place', /\b(?:[A-Z][\w']+\s+){1,3}(?:branch|outlet|store|mall|campus|station|terminal|market|plaza)\b/i],
]

/** What a label promises about the value beside or beneath it. */
const LABELS: [Kind, RegExp][] = [
  ['address', /^(?:deliver(?:y|ed|ing)?\s*(?:to|address)|ship(?:ping|ped)?\s*(?:to|address)|billing address|address|drop(?:-| )?off)\b/i],
  ['name', /^(?:name|customer|account holder|passenger|patient|recipient|courier|driver|rider|cardholder|bill(?:ed)? to)\b/i],
  ['name', /^(?:(?:full|first|last|given|middle|father(?:['’]s)?|mother(?:['’]s)?|spouse|employee|applicant|student|guest|candidate|tenant|landlord|owner|beneficiary|payee|nominee|contact|consumer|account)(?:['’]s)?\s+name\b|(?:applicant|employee|tenant|landlord|guest|candidate|beneficiary|payee|nominee|consignee|sold to|served by|issued to)\s*(?::|$))/i],
  ['phone', /^(?:phone|mobile|tel|contact|call)\b/i],
  ['tracking', /^tracking\b/i],
  ['order', /^(?:order(?!\s+(?:details|delivered|placed|total|summary|status)\b)|booking|reference|ref|invoice|ticket|transaction|confirmation|receipt)\s*(?:id|no|number|ref|code|#)?\b/i],
  ['account', /^(?:account|iban|a\/c|routing|sort code|upi|member(?:ship)?)\b/i],
  ['balance', /^(?:(?:available|current|closing|account)\s+)?balance\b/i],
  ['place', /^(?:branch|store|outlet|pick(?:ed)?\s?-?up(?: from)?|restaurant|location)\b/i],
  ['username', /^(?:user(?:name)?|login|signed in as)\b/i],
  ['email', /^e-?mail\b/i],
]

export const FIRST_NAMES = new Set(`aarav aditi aditya aisha alex ali alice amara amelia amina amit ana anika anita anna arjun arun asha ava ben
bilal carlos carmen charlotte chen chloe chris daniel david deepa diego dina elena elif ella emily emma ethan eva farah fatima felix
fernando finn gabriel george grace hana hannah harry hassan helen ibrahim imani ines isabel ivan jack jacob jake james jamie jan jasmine
javier jean jessica john jonas jose julia kabir karan karen karim kavya kenji kevin kiran kofi laila lara laura leah leila leo liam lina
lucas lucia luis luna maja manoj marco maria mariam marie mark marta mateo maya mei mia michael mina mohamed nadia naomi nate neha nia
nick nikhil nina noah noor nora olivia omar oscar owen pablo paul pedro peter pooja priya rachel rahul raj ravi rebecca riya rohan rosa
ruth sam samir sana sara sarah sofia sophie sunita tariq theo thomas tom valentina victor vikram wei will yara yuki yusuf zara zoe
aakash aarti abhishek aditi ajay akash akhil akshay aman amir amrita ananya aniket anil anjali ankit ankita anushka arnav aryan ashish ashwin ayesha ayush bhavna chirag
divya farhan gaurav geeta gopal harish harsh harshit isha ishaan ishita jatin jyoti kartik kunal lakshmi madhav mahesh manish manisha meera megha mehul mohit mukesh nandini naveen neeraj nidhi nisha nitin
pallavi parth pranav prateek preeti radha rajesh rakesh ramesh rashmi ritika ritu riddhi rishabh rohit sachin sakshi sandeep sanjay sanya shivam shreya shruti shubham simran sneha sonali suman suresh swati
tanvi tanya tushar utkarsh varun vidya vijay vinay vineet vivek yash`.split(/\s+/))

const ERRORISH = /\b(?:error|exception|failed|failure|fatal|denied|refused|timed? ?out|not found|undefined|unable to|cannot|traceback|crash(?:ed)?|0x[0-9a-f]{4,}|status \d{3})\b/i

const textOf = (words: Word[]) => words.map((w) => w.text).join(' ')

interface Span { kind: Kind; from: number; to: number } // word indices, `to` exclusive

function wordSpan(words: Word[], start: number, end: number): [number, number] {
  let at = 0, from = -1, to = 0
  words.forEach((w, i) => {
    if (at < end && at + w.text.length > start) { if (from < 0) from = i; to = i + 1 }
    at += w.text.length + 1
  })
  return [from, to]
}

function labelKind(words: Word[]): Kind | undefined {
  const t = textOf(words)
  return (t.length <= 32 ? LABELS.find(([, re]) => re.test(t))?.[0] : undefined) ?? hindiLabel(t)
}

function spansIn(words: Word[]): Span[] {
  const taken: Span[] = []
  const free = (a: number, b: number) => taken.every((s) => b <= s.from || a >= s.to)
  const text = textOf(words)
  for (const [kind, re] of PATTERNS) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.replace('g', '') + 'g'))) {
      const digits = m[0].replace(/\D/g, '')
      let k = kind
      if (kind === 'account' && digits.length >= 13 && luhn(digits)) k = 'card'
      if (re === MASKED_PHONE ? m[0].replace(/[ +-]/g, '').length < 8 : kind === 'phone' && digits.length < 8) continue
      const [from, to] = wordSpan(words, m.index, m.index + m[0].length)
      if (from >= 0 && free(from, to)) taken.push({ kind: k, from, to })
    }
  }
  if (isHindi(text) || words.some((w) => isHindi(w.text))) for (const s of hindiSpans(words)) if (free(s.from, s.to)) taken.push(s)
  // Long digit runs that nothing recognised are treated as account numbers, not ignored.
  words.forEach((w, i) => {
    if (!free(i, i + 1)) return
    const digits = w.text.replace(/\D/g, '').length
    if (w.doubt === 'contact') taken.push({ kind: 'name', from: i, to: i + 1 })
    else if (digits >= 8) taken.push({ kind: 'account', from: i, to: i + 1 })
    else if (w.conf < 40 && (/[a-z0-9]{3,}/i.test(w.text) || (isHindi(w.text) && w.text.length > 2))) taken.push({ kind: 'unclear', from: i, to: i + 1 })
  })
  // Known first name, extended over a capitalised surname.
  words.forEach((w, i) => {
    const bare = w.text.replace(/[^\p{L}'-]/gu, '')
    if (!/^\p{Lu}/u.test(bare) || !FIRST_NAMES.has(bare.toLowerCase()) || !free(i, i + 1)) return
    const next = words[i + 1]
    const surname = next && /^\p{Lu}[\p{Ll}'-]+[,.]?$/u.test(next.text) && !/[:,]$/.test(w.text) && free(i + 1, i + 2)
    taken.push({ kind: 'name', from: i, to: i + (surname ? 2 : 1) })
  })
  return taken
}

/** Splits every OCR'd word into exactly one labelled region, so nothing visible goes unaccounted for. */
export function detect(segments: Segment[]): Region[] {
  const out: Region[] = []
  const add = (kind: Kind, words: Word[], row: number) => {
    if (!words.length) return
    const doubt = kind === 'amount' || kind === 'name' ? words.find((w) => w.doubt)?.doubt : undefined
    out.push({ id: `r${out.length}`, kind, text: textOf(words), row, box: union(words.map((w) => w.box)), ...(doubt && { doubt }) })
  }
  let addressRows = 0
  let lastRow = -1
  let above: { kind: Kind; box: Segment['box'] } | undefined

  for (const seg of segments) {
    const { words, row } = seg
    const newRow = row !== lastRow
    if (newRow) { lastRow = row; if (addressRows) addressRows-- }

    const text = textOf(words)
    const left = segments.find((s) => s !== seg && s.row === row && s.box.x < seg.box.x && labelKind(s.words))
    const under = above && Math.abs(above.box.x - seg.box.x) < seg.box.h * 1.5 && seg.box.y - (above.box.y + above.box.h) < seg.box.h * 2.2
      ? above.kind : undefined
    let hint = (left && labelKind(left.words)) ?? under
    const own = labelKind(words)
    // Delivery apps often use a status above the address instead of an address label.
    const delivery = segments.some((s) => s.row === row - 1 && /^delivered$/i.test(textOf(s.words)) &&
      Math.abs(s.box.x - seg.box.x) < seg.box.h * 2 && seg.box.y - s.box.y < seg.box.h * 4)
    let spans = spansIn(words)
    if (delivery && text.includes(',') && /\d/.test(text) && !spans.some((s) => ['date', 'time', 'amount'].includes(s.kind))) hint = 'address'
    if (words.length === 1 && ['currency', 'amount'].includes(words[0]!.doubt ?? '') && /^[-+]?\d[\d,]*(?:\.\d{1,2})?$/.test(text)) {
      spans = [{ kind: 'amount', from: 0, to: 1 }]
    }

    // "Order SC-1234" or "Name: Maya Rao" carry label and value in one segment.
    const inline = own && !left ? words.findIndex((w) => /:$/.test(w.text)) : -1
    // In a tight table the label and the name can run together: "Customer Priyanka Nair".
    const person = own === 'name' && !left && inline < 0 && labelKind(words.slice(0, 1)) === 'name' ? words.slice(1, 4).filter((w, i, all) => all.slice(0, i + 1).every((o) => /^\p{Lu}[\p{Ll}'’-]+$/u.test(o.text))) : []
    if (person.length > 1 && person.some((w) => !everyday(w.text)) && !NO_PERSON.test(textOf(person))) spans = [{ kind: 'name', from: 1, to: 1 + person.length }, ...spans.filter((s) => s.from > person.length)]
    else if (own && inline >= 0 && inline < words.length - 1) {
      const from = inline + 1
      spans = [{ kind: own, from, to: words.length }, ...spans.filter((s) => s.to <= from)]
      if (own === 'address') addressRows = 3
    } else if (own && !left && !spans.length) {
      above = { kind: own, box: seg.box }
      if (own === 'address') addressRows = 4
      add('text', words, row)
      continue
    } else if (hint) {
      if (hint === 'address') addressRows = Math.max(addressRows, 3)
      // The value under "Deliver to" is often the person's name first.
      if (hint === 'address' && /^\p{Lu}\p{Ll}+(?:\s\p{Lu}[\p{Ll}'-]+){1,2}$/u.test(text)) hint = 'name'
      const strong = spans.find((s) => ['card', 'secret', 'email', 'phone'].includes(s.kind))
      const loose = ['order', 'place', 'name', 'account'].includes(hint) && spans.some((s) => ['amount', 'date', 'time'].includes(s.kind))
      if (!strong && !loose) spans = [{ kind: hint, from: 0, to: words.length }]
    } else if (addressRows && !own && !spans.some((s) => ['amount', 'time', 'date', 'phone'].includes(s.kind)) &&
      // A whole account or order number below an address is not a line of it.
      !spans.some((s) => ['account', 'card', 'order', 'tracking', 'email'].includes(s.kind) && s.to - s.from === words.length) &&
      (/\d/.test(text) || /,/.test(text))) {
      spans = [{ kind: 'address', from: 0, to: words.length }]
      addressRows = Math.max(addressRows, 2)
    }
    above = undefined

    spans.sort((a, b) => a.from - b.from)
    const rest: Kind = ERRORISH.test(text) ? 'error' : 'text'
    let at = 0
    for (const s of spans) {
      if (s.from < at) continue
      add(rest, words.slice(at, s.from), row)
      add(s.kind, words.slice(s.from, s.to), row)
      at = s.to
    }
    add(rest, words.slice(at), row)
  }
  return nameContacts(out)
}

const PERSON = /^\p{Lu}[\p{L}'’.-]*(?:\s\p{Lu}[\p{L}'’.-]*){0,3}$/u
const NO_PERSON = /\b(?:support|care|help|desk|call|contact|phone|mobile|number|customer|service|order|details?|office|store|shop|branch|restaurant|payment|delivery|account|chat|message|emergency|toll|free|hotline|inc|ltd|llc|co|company|limited|total|date|time|address|method|info|information)\b/i

/** Contact details are usually a name with a number or an email address under it or next to it. No list of names is needed for that. */
export function nameContacts(regions: Region[]): Region[] {
  const alone = (r: Region) => !regions.some((o) => o !== r && o.row === r.row && Math.abs(o.box.x - (r.box.x + r.box.w)) < r.box.h * 1.5 && o.box.x > r.box.x)
  const names = new Set<Region>()
  for (const way of regions.filter((r) => r.kind === 'phone' || r.kind === 'email')) {
    const above = regions.filter((r) => r.row !== way.row && Math.abs(r.box.x - way.box.x) < way.box.h * 1.5 && r.box.y < way.box.y && way.box.y - (r.box.y + r.box.h) < way.box.h * 2)
      .sort((a, b) => b.box.y - a.box.y)[0]
    const beside = regions.find((r) => r.row === way.row && r.box.x < way.box.x && !regions.some((o) => o.row === way.row && o.box.x > r.box.x && o.box.x < way.box.x))
    for (const [r, words] of [[above, 1], [beside, 2]] as const)
      if (r && ['text', 'unclear', 'place'].includes(r.kind) && PERSON.test(r.text) && !NO_PERSON.test(r.text) && r.text.split(' ').length >= words && (r === beside || alone(r))) names.add(r)
  }
  return names.size ? regions.map((r) => (names.has(r) ? { ...r, kind: 'name' as const } : r)) : regions
}

/**
 * The balances of a bank statement are named once, at the top of their column. Each amount below that heading
 * says how much money somebody has. Later pages often repeat the table without the heading.
 */
export function markBalances(pages: readonly Region[][]): Region[][] {
  let column: { x: number; end: number } | undefined
  return pages.map((regions) => {
    const heading = regions.find((r) => /^(?:(?:running|closing|available|ledger)\s+)?balance(?:\s*\(?[$€£¥₹A-Z]{0,4}\)?)?$/i.test(r.text) &&
      new Set(regions.filter((o) => o.row === r.row && o.kind !== 'amount')).size >= 3)
    if (heading) column = { x: heading.box.x, end: heading.box.x + heading.box.w }
    if (!column) return regions
    const { x, end } = column
    const below = regions.filter((r) => r.kind === 'amount' && (!heading || r.box.y > heading.box.y) && r.box.x < end && r.box.x + r.box.w > x)
    // Without its heading a column must at least look like one.
    if (!heading && below.length < 3) return regions
    const ids = new Set(below.map((r) => r.id))
    return regions.map((r) => (ids.has(r.id) ? { ...r, kind: 'balance' as const } : r))
  })
}
