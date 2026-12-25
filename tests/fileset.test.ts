import { describe, expect, it } from 'vitest'
import { chatText, replacePeople, wrap } from '../src/lib/chat.ts'
import { deviceEngine } from '../src/lib/engine.ts'
import { fileNumbers, isChat, midway, pageNames, saveName, startOf, type SetFile } from '../src/lib/fileset.ts'
import { toDraft, type Region } from '../src/lib/model.ts'
import { negotiate, suggestCovers } from '../src/lib/negotiate.ts'
import { appendPages, joinPages, joinRegions, linkedFindings } from '../src/lib/together.ts'
import { DraftSchema } from '../shared/schema.ts'

let n = 0
const r = (row: number, text: string, kind: Region['kind'] = 'text', x = 0): Region => ({ id: `r${n++}`, row, kind, text, box: { x, y: row * 40 + 5, w: 100, h: 24 } })
const slip = () => [r(0, 'Job title'), r(0, 'Night baker', 'text', 250), r(1, 'Site'), r(1, 'Elm Street', 'text', 250), r(2, 'Net pay'), r(2, '$3,320.00', 'amount', 250)]
const said = (...lines: string[]) => lines.map((l, i) => r(i, l))
const find = (pages: Region[][], files: number[]) => {
  const all = joinPages(pages)
  return linkedFindings(toDraft(all, new Set(), 'public', 'what I earn', undefined, false, files).items, false, files)
}

describe('a mixed set', () => {
  const files: SetFile[] = [{ kind: 'pdf', count: 2 }, { kind: 'chat', count: 1 }, { kind: 'pdf', count: 1 }, { kind: 'picture', count: 1 }]
  it('names files by kind and numbers them only when needed', () => {
    expect(fileNumbers(files)).toEqual([1, 1, 2, 3, 4])
    expect(pageNames(files).map((p) => p.name)).toEqual(['PDF 1, page 1', 'PDF 1, page 2', 'Chat', 'PDF 2', 'Picture'])
    expect(files.map((_, i) => saveName(files, i))).toEqual(['sharecut-pdf-1.pdf', 'sharecut-chat.txt', 'sharecut-pdf-2.pdf', 'sharecut-picture.png'])
    expect([startOf(files, 0), startOf(files, 2)]).toEqual([1, 4])
    expect([midway('PDF 2'), midway('Chat'), midway('Page 3')]).toEqual(['PDF 2', 'chat', 'page 3'])
    expect(isChat(new File([''], 'x.TXT'))).toBe(true)
  })
  it('adds pages without renumbering anything', () => {
    const pair = joinRegions([r(0, 'one'), r(3, 'two')], [r(0, 'three')])
    const manual: Region = { ...r(5000, '', 'manual'), id: 'm0' }
    const added = appendPages([...pair, manual], [slip(), said('hello')], 2)
    const all = [...pair, manual, ...added]
    expect(new Set(all.map((x) => x.id)).size).toBe(all.length)
    expect(new Set(added.map((x) => x.image))).toEqual(new Set([3, 4]))
    expect(Math.min(...added.map((x) => x.row))).toBeGreaterThan(Math.max(...pair.map((x) => x.row)) + 1)
    expect(Math.max(...added.map((x) => x.row))).toBeLessThan(100)
    expect(DraftSchema.safeParse(toDraft(all, new Set(['m0']), 'public', 'x', undefined, false, [1, 2, 3, 4])).success).toBe(true)
  })
  it('sees whose document it is when a writer describes themselves the same way', () => {
    const found = find([slip(), said('I am the only night baker at Elm Street now')], [1, 2])
    expect(found[0]?.claim).toMatch(/same job and workplace/)
    expect(find([slip(), said('I am the only night', 'baker here')], [1, 2])[0]?.claim).toMatch(/same job as/)
  })
  it('stays quiet when nobody speaks about themselves, or it is the same file', () => {
    expect(find([slip(), said('We need a night baker at Elm Street')], [1, 2])).toEqual([])
    expect(find([slip(), said('I am the only night baker at Elm Street')], [1, 1])).toEqual([])
    expect(find([slip(), said('I am a baker')], [1, 2])).toEqual([])
  })
  it('links references across files, but not within one', () => {
    const refs = () => [[r(0, 'HNC-48213', 'order')], [r(0, 'HNC-48213', 'order')]]
    expect(find(refs(), [1, 2])[0]?.claim).toMatch(/two of these files/)
    expect(find(refs(), [1, 1])).toEqual([])
  })
  it('suggests one cover that breaks the link and keeps the pay visible', async () => {
    const all = joinPages([slip(), said('I am the only night baker at Elm Street now')])
    const engine = (mask: ReadonlySet<string>) => deviceEngine.attack(toDraft(all, mask, 'public', 'what I earn', undefined, false, [1, 2]))
    const out = await negotiate({ regions: all, files: [1, 2], audience: 'public', claim: 'what I earn', engine: deviceEngine })
    expect(out.verdict.satisfied).toBe(true)
    const link = (await suggestCovers(await engine(out.hidden), all, new Set(out.verdict.reliedOn), out.hidden, engine)).find((f) => /same job/.test(f.claim))!
    expect(link.suggested).toBeTruthy()
    expect((await engine(new Set([...out.hidden, link.suggested!]))).some((f) => /same job and workplace/.test(f.claim))).toBe(false)
  })
  it('does not call one charge in two files a double charge', async () => {
    const paid = () => [r(0, 'Card charged'), r(0, '$24.90', 'amount', 250)]
    const judge = (pages: Region[][], f: number[]) => deviceEngine.judge(toDraft(joinPages(pages), new Set(), 'support', 'I was charged twice', undefined, false, f))
    expect((await judge([paid(), paid()], [1, 2])).satisfied).toBe(false)
    expect((await judge([[...paid(), r(1, 'Card charged'), r(1, '$24.90', 'amount', 250)], said('look')], [1, 2])).satisfied).toBe(true)
  })
})

describe('a chat in a set', () => {
  it('wraps long lines and keeps every word', () => {
    expect(wrap('a bb ccc dddddddd e', (s) => s.length, 6)).toEqual([['a', 'bb'], ['ccc'], ['dddddddd'], ['e']])
  })
  const lines = [{ y: 0, starts: true }, { y: 40, starts: false }, { y: 80, starts: true }, { y: 120, starts: true }]
  const words = [r(0, 'Person A:'), r(0, 'call me on', 'text', 110), r(0, '555-0142', 'phone', 220), r(1, 'after six'), r(2, 'Person B: ok'), r(3, 'Person A: thanks')]
  const text = (hidden: string[], only = false, skipped = false) => chatText([{ lines, regions: words, skipped }], new Set(hidden), only)
  it('never gives two people the same letter', () => {
    const one = replacePeople('Maya: hi Tom\nTom: hi Maya'), two = replacePeople('Ana: hello Zoe\nZoe: hi', one.used)
    expect(one.rows.map((x) => x.speaker)).toEqual(['Person A', 'Person B'])
    expect(two.rows.map((x) => `${x.speaker}: ${x.after}`)).toEqual(['Person C: hello Person D', 'Person D: hi'])
    expect(replacePeople('Ana: ask Person A\nZoe: ok').rows[0]!.speaker).toBe('Person B')
  })
  it('comes back as text with wrapped lines joined', () => {
    expect(text([])).toBe('Person A: call me on 555-0142 after six\nPerson B: ok\nPerson A: thanks')
  })
  it('replaces what is covered and never prints it', () => {
    expect(text([words[2]!.id])).toBe('Person A: call me on [phone] after six\nPerson B: ok\nPerson A: thanks')
    expect(text([words[1]!.id, words[2]!.id, words[3]!.id])).not.toMatch(/call|0142|six/)
  })
  it('marks what was left out', () => {
    expect(text(words.filter((w) => w.row !== 2).map((w) => w.id), true)).toBe('[part left out]\nPerson B: ok\n[part left out]')
    expect(text([], false, true)).toBe('[part left out]')
  })
})
