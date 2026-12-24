import { describe, expect, it } from 'vitest'
import { withholdRaw } from '../shared/patterns.ts'
import { TextDraftSchema } from '../shared/schema.ts'
import { unsure } from '../src/lib/text/entities.ts'
import { compare, meaningChanges } from '../src/lib/text/meaning.ts'
import { parse } from '../src/lib/text/parse.ts'
import { askGemini } from '../src/lib/text/remote.ts'
import { NEW_PLAN, build, deviceRecipient, deviceStranger, finalText, openChanges, toTextDraft, typed, type Plan } from '../src/lib/text/review.ts'
import { TEXT_SAMPLE } from '../src/lib/text/sample.ts'

const view = (text: string, plan: Partial<Plan> = {}, audience: Parameters<typeof build>[2] = 'public') => build(parse(text), { ...NEW_PLAN, ...plan }, audience)
const out = (text: string, plan: Partial<Plan> = {}, audience: Parameters<typeof build>[2] = 'public') => finalText(view(text, plan, audience).rows, plan.times ?? false)
const chat = 'Maya Rao: I might approve it, Daniel.\nDaniel Okafor: Thanks Maya! Call me on 020 7946 0142.\nMaya Rao: Daniel’s number is 020 7946 0142'

describe('reading a pasted conversation', () => {
  it.each([
    ['WhatsApp on iPhone', '[24/12/2026, 19:30:05] Maya Rao: hello\n[24/12/2026, 19:31:00] Dan: hi'],
    ['WhatsApp on Android', '12/24/26, 7:30\u202fPM - Maya Rao: hello\n12/24/26, 7:31\u202fPM - Dan: hi'],
    ['Slack', 'Maya Rao  7:30 PM\nhello\nDan  7:31 PM\nhi'],
    ['Discord', 'Maya Rao — Today at 7:30 PM\nhello\nDan — Today at 7:31 PM\nhi'],
    ['plain', 'Maya Rao: hello\r\nDan: hi'],
  ])('splits %s', (_, text) => {
    expect(parse(text).map((m) => [m.speaker, m.text])).toEqual([['Maya Rao', 'hello'], ['Dan', 'hi']])
  })
  it('keeps lines that run on, and does not take a note for a speaker', () => {
    expect(parse('Maya: one\ntwo\n\nthree\nDan: ok\nNote: buy milk').map((m) => m.text)).toEqual(['one\ntwo\n\nthree', 'ok\nNote: buy milk'])
    expect(parse('Note: buy milk\nThe meeting is at 5:30').every((m) => m.speaker === null)).toBe(true)
    expect(parse('We meet at 7:30 PM\nBring snacks').map((m) => m.speaker)).toEqual([null, null])
  })
  it('recognises an assistant transcript and keeps its roles', () => {
    expect(out('User: hello\nAssistant: hi')).toBe('User: hello\nAssistant: hi')
  })
  it('gives every message an id the server accepts', () => {
    const d = toTextDraft(view(TEXT_SAMPLE), 'public', 'who said what')
    expect(TextDraftSchema.safeParse(d).success).toBe(true)
  })
})

describe('replacing people and details', () => {
  it('recognises lowercase speakers and mentions', () => {
    expect(out('alice: Hello\nbob: hi alice')).toBe('Person A: Hello\nPerson B: hi Person A')
  })
  it('keeps a locked quote locally but protects names in the outgoing preview', () => {
    const v = view('Maya: Dan, I might approve.\nDan: Thanks.', { locks: new Map([['t0', 'exact']]) })
    expect(v.rows[0]!.after).toBe('Dan, I might approve.')
    const draft = toTextDraft(v, 'public', 'what was agreed')
    expect(draft.messages[0]!.text).toBe('Person B, I might approve.')
    expect(JSON.stringify(draft)).not.toMatch(/Dan|Maya/)
  })
  it('distinguishes a commitment from a request, hesitation or refusal', () => {
    const judge = (text: string) => deviceRecipient(view(text), NEW_PLAN, 'what was agreed').satisfied
    expect(judge('Maya: I might approve it.\nDan: Please send the invoice.')).toBe(false)
    expect(judge('Maya: I haven’t approved it.')).toBe(false)
    expect(judge('Maya: Will you pay?')).toBe(false)
    expect(judge('Maya: I will pay.')).toBe(true)
    expect(judge('Maya: I approve the refund.')).toBe(true)
  })
  it('uses one name per person, however they are mentioned', () => {
    expect(out(chat)).toBe('Person A: I might approve it, Person B.\nPerson B: Thanks Person A! Call me on [phone].\nPerson A: Person B’s number is [phone]')
  })
  it('leaves words alone that only look like names', () => {
    const draft = toTextDraft(view('Will Smith: I will pay.\nDan: Thanks, Will.'), 'public', 'what was agreed')
    expect(draft.messages.map((m) => m.text)).toEqual(['I will pay.', 'Thanks, Person A.'])
    expect(out('Will Smith: Will you come? Will said yes. I will.\nMark Lee: It will rain in May.')).toBe('Person A: Will you come? Person A said yes. I will.\nPerson B: It will rain in May.')
  })
  it('does not pretend to know which Maya is meant', () => {
    expect(out('Maya Rao: hi\nMaya Singh: hi\nDan: thanks Maya')).toContain('thanks Person A or Person B')
  })
  it('skips a letter the conversation already uses', () => {
    expect(out('Maya: Person A left\nDan: ok')).toBe('Person B: Person A left\nPerson C: ok')
  })
  it.each([
    ['We live at 12 Oak Road and I work at Tata Steel', 'We live at [address] and I work at [workplace]'],
    ['He goes to Oakfield Primary School', 'He goes to [school]'],
    ['Door code is 4471, password: hunter2', 'Door code is [code], password: [password]'],
    ['The password is wrong', 'The password is wrong'],
    ['My 7-year-old lives in New Delhi', 'My [under 18] lives in [place]'],
    ['Write to a@b.example or c@d.example', 'Write to [email 1] or [email 2]'],
    ['It moved to Monday 24 December 2026 at 7:30, from 2019-2023', 'It moved to Monday 24 December 2026 at 7:30, from 2019-2023'],
    ['It took 2 days on the way home, for $1,200.00', 'It took 2 days on the way home, for $1,200.00'],
  ])('%s', (text, want) => expect(out(text)).toBe(want))
  it('offers names it does not know instead of staying silent', () => {
    expect(unsure(view('Kwabena said yes. We met Zorblax Ltd there.').rows.map((r) => r.copy))).toEqual(['Kwabena', 'Zorblax Ltd'])
    expect(out('Kwabena said yes', { extra: [{ value: 'Kwabena' }] })).toBe('[detail] said yes')
  })
  it('points out a name in lower case, and replaces it when asked', () => {
    const text = 'Zo: hi\nDan: ok zo'
    const person = view(text).rows[1]!.exposed[0]!
    expect(person.value).toBe('zo')
    expect(out(text, { extra: [{ value: 'zo', as: person.entity.id }] })).toBe('Person A: hi\nPerson B: ok Person A')
  })
  it('keeps names for friends, and hides them again on request', () => {
    expect(out('Maya: hi\nDan: hi Maya', {}, 'friends')).toBe('Maya: hi\nDan: hi Maya')
    expect(out('Maya: hi\nDan: hi Maya', { shown: new Map([['person:maya', false]]) }, 'friends')).toContain('hi Person A')
  })
  it('keeps an edit in step when a person is renamed or another detail is hidden later', () => {
    const v = view(chat)
    const edits = new Map([['t1', typed('Thanks Person A, call [phone] today', v)]])
    expect(out(chat, { edits, labels: new Map([['person:maya rao', 'the seller']]) }).split('\n')[1]).toBe('Person B: Thanks the seller, call [phone] today')
    expect(out(chat, { edits, extra: [{ value: 'today' }] }).split('\n')[1]).toBe('Person B: Thanks Person A, call [phone] [detail]')
  })
  it('replaces a real name that the user types into an edit', () => {
    const v = view(chat)
    expect(out(chat, { edits: new Map([['t1', typed('Thanks Maya', v)]]) })).toContain('Person B: Thanks Person A')
  })
})

describe('changes of meaning', () => {
  it.each([
    ['I might approve it', 'I approved it', /sounds certain/],
    ['I haven’t approved anything', 'I approved it', /opposite/],
    ['I dont agree', 'I agree', /opposite/],
    ['I will send it', 'I sent it', /already done/],
    ['I’ll pay if it checks out', 'I’ll pay', /condition/],
    ['You must pay', 'You may pay', /optional/],
    ['It costs £180', 'It costs £1,800', /number/],
    ['Pay by Friday', 'Pay by Monday', /When/],
    ['I accept the offer', 'I reject the offer', /opposite/],
    ['Some of us agreed', 'All of us agreed', /how many/],
    ['I took it', 'He took it', /Who/],
    ['Did you pay?', 'You did pay.', /question/i],
    ['Person A owes Person B money', 'Person B owes Person A money', /who|someone/],
  ])('flags “%s” → “%s”', (was, now, why) => {
    expect(meaningChanges(was, now, ['Person A', 'Person B']).flatMap((c) => c.why).join(' ')).toMatch(why)
  })
  it.each([
    ['I can’t come', 'I cannot come'], ['I didn’t agree', 'I did not agree'], ['It costs 1,000 dollars', 'It costs 1000 dollars'],
    ['We agreed on two visits', 'We agreed on 2 visits'], ['I’ll pay', 'I will pay'], ['The heating has been off', 'The radiators have been off'], ['We never said that', 'We did not say that'],
  ])('accepts “%s” → “%s”', (was, now) => expect(meaningChanges(was, now)).toEqual([]))
  it('shows the words that changed together', () => {
    expect(compare('Well, I might approve it later', 'Well, I approved it later')[0]).toMatchObject({ was: 'might approve', now: 'approved' })
  })
  it('stays quick on very long messages', () => {
    const long = 'I might approve it today. '.repeat(700)
    const t = Date.now()
    expect(meaningChanges(long, long.replaceAll('might approve', 'approved')).length).toBeGreaterThan(0)
    expect(Date.now() - t).toBeLessThan(500)
  })
  it('never flags the replacements themselves', () => {
    expect(view(TEXT_SAMPLE).rows.every((r) => !r.changes.length)).toBe(true)
  })
  it('stops the Recipient until the user agrees to that exact wording', () => {
    const v = view(chat)
    const edits = new Map([['t0', typed('I approved it, Person B.', v)]])
    const plan = { ...NEW_PLAN, edits }
    const bad = view(chat, { edits })
    expect(deviceRecipient(bad, plan, 'who said what').satisfied).toBe(false)
    const accepted = { ...plan, accepted: new Map([['t0', bad.rows[0]!.after]]) }
    expect(openChanges(bad.rows[0]!, accepted)).toEqual([])
    expect(deviceRecipient(bad, accepted, 'who said what').satisfied).toBe(true)
    const later = view(chat, { ...accepted, edits: new Map([['t0', typed('I approved all of it, Person B.', v)]]) })
    expect(openChanges(later.rows[0]!, accepted).length).toBeGreaterThan(0)
  })
})

describe('locks and gaps', () => {
  it('keeps a locked quote to the character and warns about the name in it', () => {
    const v = view(chat, { locks: new Map([['t0', 'exact']]), edits: new Map([['t0', [{ t: 'something else' }]]]) })
    expect(v.rows[0]!.after).toBe('I might approve it, Daniel.')
    expect(v.rows[0]!.exposed.map((x) => x.value)).toEqual(['Daniel'])
    const covered = view(chat, { locks: new Map([['t0', 'covered']]) }).rows[0]!
    expect(covered.after).toBe('I might approve it, Person B.')
    expect(covered.exposed).toEqual([])
  })
  it('marks what was left out', () => {
    expect(out(chat, { out: new Set(['t0', 't1']) })).toBe('[2 messages left out]\nPerson A: Person B’s number is [phone]')
  })
  it('needs a locked message to vouch for exact words', () => {
    expect(deviceRecipient(view(chat), NEW_PLAN, 'the exact words of a message').satisfied).toBe(false)
  })
})

describe('the Stranger and what leaves the device', () => {
  it('finds clues that survive the replacements', () => {
    const found = deviceStranger(view(TEXT_SAMPLE), 'public')
    expect(found.map((f) => f.category)).toEqual(expect.arrayContaining(['identity', 'relationships']))
    expect(JSON.stringify(found)).not.toMatch(/Maya|Daniel|Oakfield|0142/)
  })
  it('sends no replaced name, not even in the user’s own point', () => {
    const v = view(TEXT_SAMPLE, { edits: new Map([['t0', typed('Hi, the heating is off', view(TEXT_SAMPLE))]]) })
    const sent = JSON.stringify(toTextDraft(v, 'ai', 'Daniel never approved the refund for Maya Rao'))
    expect(sent).not.toMatch(/Maya|Daniel|Okafor|Rao|Priya|Oakfield|20418|0142|12B/)
    expect(sent).toContain('Person B never approved')
  })
  it('sends nothing of a message that is left out, and withholds raw identifiers left readable', () => {
    const v = view('Maya: mail me at a@b.example\nDan: secret plan', { out: new Set(['t1']), locks: new Map([['t0', 'exact']]) })
    const sent = JSON.stringify(toTextDraft(v, 'public', 'x'))
    expect(sent).not.toMatch(/a@b|secret plan/)
    expect(withholdRaw('card 4539 1488 0343 6467 and a@b.example')).toBe('card (card visible) and (email visible)')
  })
  it('refuses to send words the user has not seen', async () => {
    const d = toTextDraft(view(chat), 'public', 'who said what')
    const approved = JSON.stringify(d)
    const swapped = { ...d, messages: [...d.messages].reverse() }
    await expect(askGemini(swapped, approved, AbortSignal.timeout(100))).rejects.toThrow(/changed/)
    const changed = { ...d, messages: d.messages.map((m, i) => (i ? m : { ...m, text: 'new words' })) }
    await expect(askGemini(changed, approved, AbortSignal.timeout(100))).rejects.toThrow(/changed/)
  })
})
