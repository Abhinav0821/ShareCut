import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MAX_ITEMS, type Audience, type Draft, type Finding, type Verdict } from '../../shared/types.ts'
import { CLAIMS, guessAudience, guessClaim } from '../lib/claims.ts'
import { documentType } from '../lib/documents.ts'
import { detect, markBalances } from '../lib/detect.ts'
import { geminiAvailable, approvedEngine, deviceEngine, RefereeError } from '../lib/engine.ts'
import { loadImage } from '../lib/load.ts'
import { firstPass, toDraft, type Box, type Region, type Segment } from '../lib/model.ts'
import { negotiate, relevant, suggestCovers, type Round } from '../lib/negotiate.ts'
import { readImage, warmUp } from '../lib/ocr.ts'
import { overlaps, withPictures } from '../lib/pictures.ts'
import { firstReading, screenRegions } from '../lib/screen.ts'
import { compareExport, readCopy, renderShared, samePixels, type ExportCheck } from '../lib/render.ts'
import { LockedPdf, LongPdf, MAX_PAGES, isPdf, openPdf } from '../lib/pdf/open.ts'
import { MAX_FILES, fileNumbers, isChat, pageNames, type PdfInfo, type SetFile } from '../lib/fileset.ts'
import { chatPages } from '../lib/chat.ts'
import { appendPages, joinPages, joinRegions, sourceOf } from '../lib/together.ts'
import { SAMPLES, documentSample, togetherSample } from '../lib/samples.ts'

export interface Shot {
  /** One screenshot, a pair, the pages of a PDF, or every page of a mixed set. */
  images: HTMLCanvasElement[]
  regions: Region[]
  document?: Segment[]
  pdf?: PdfInfo
  /** Only for a mixed set. */
  files?: SetFile[]
}
/** What must be known before a PDF can be read. */
export type PdfQuestion = { file: Blob; isDocument: boolean; password?: string; first?: number } & ({ ask: 'password'; wrong: boolean } | { ask: 'pages'; pages: number })
interface Edit {
  /** Pages that stay out of the copy. */
  out?: ReadonlySet<number>
  keepOnly?: boolean; evidence: ReadonlySet<string>; hidden: ReadonlySet<string>; locked: ReadonlySet<string>; regions: Region[] }
interface Answers { findings: Finding[]; verdict: Verdict }
export const OWN_WORDS = 'own'

const FULL = 'That’s more than one review can hold. The limit is 10 pages or pictures in total.'
/** Ten of these still fit in a phone's memory. */
const SET_PIXELS = 3_600_000

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const readShot = async (image: HTMLCanvasElement, progress: (n: number) => void, isDocument = false): Promise<Shot> => {
  // An ID is copied field by field from its English side, so nothing unread can slip through there.
  const segments = await readImage(image, progress, (english) => !isDocument && documentType(english) === 'Other ID or document')
  if (isDocument || documentType(segments) !== 'Other ID or document') return { images: [image], regions: [], document: segments }
  const regions = await screenRegions(image, segments)
  if (!regions.length) throw new Error('I couldn’t find readable text. Try a clearer screenshot.')
  return { images: [image], regions }
}

/** Reads one file of a set. A chat has its people replaced before anything else sees it. */
async function readForSet(file: Blob, room: number, people: number, progress: (n: number) => void, wanted: () => boolean): Promise<{ file: SetFile; images: HTMLCanvasElement[]; regions: Region[][] }> {
  if (isChat(file)) {
    const { pages, used } = chatPages(await file.text(), people)
    if (pages.length > room) throw new Error(FULL)
    return { file: { kind: 'chat', count: pages.length, people: used, lines: pages.map((p) => p.lines) }, images: pages.map((p) => p.image), regions: pages.map((p) => detect(p.segments)) }
  }
  if (await isPdf(file)) {
    try {
      const { pages, first, total, report } = await openPdf(file, { room }, (n) => progress(n), wanted)
      const regions = markBalances(pages.map((p) => { const { words, pictures } = withPictures(p.image, detect(p.segments)); return [...words, ...pictures] }))
      return { file: { kind: 'pdf', count: pages.length, pdf: { pages: pages.map(({ read, paper }) => ({ read, paper })), first, total, report } }, images: pages.map((p) => p.image), regions }
    } catch (e) {
      if (e instanceof LockedPdf) throw new Error('One PDF has a password. Open that PDF first, then add the other files to it.')
      if (e instanceof LongPdf) throw new Error(e.pages > MAX_PAGES ? 'One PDF has more than 10 pages. Open that PDF first, choose its pages, then add the other files.' : FULL)
      throw e
    }
  }
  const image = await loadImage(file, SET_PIXELS)
  const one = await readShot(image, progress)
  if (one.document) throw new Error('Open identity documents on their own, with Cover an ID on the home page.')
  return { file: { kind: 'picture', count: 1 }, images: [image], regions: [one.regions] }
}

/** What is open now, seen as files of a set. */
const asFiles = (shot: Shot): SetFile[] => shot.files ?? (shot.pdf ? [{ kind: 'pdf', count: shot.images.length, pdf: shot.pdf }] : shot.images.map(() => ({ kind: 'picture', count: 1 })))
const numbers = (shot?: Shot) => shot?.files && fileNumbers(shot.files)
/** The untouched reading of a PDF page, wherever it is in the set. */
const originalOf = (shot: Shot | undefined, image: number) => shot?.pdf?.pages[image - 1]?.read ?? shot?.files?.flatMap((f) => f.pdf?.pages ?? Array<undefined>(f.count).fill(undefined))[image - 1]?.read
/** A chat leaves as text, so its copy is known without reading a picture. */
const wordsLeft = (regions: readonly Region[], hidden: ReadonlySet<string>): Segment[] =>
  regions.filter((r) => !hidden.has(r.id) && r.kind !== 'manual').map((r) => ({ row: r.row, box: r.box, words: [{ text: r.text, conf: 100, box: r.box }] }))

const kept = ({ regions, out }: Pick<Edit, 'regions' | 'out'>) => (out?.size ? regions.filter((r) => !out.has(sourceOf(r))) : regions)
const value = (r: Region) => r.kind + r.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export function useShareCut() {
  const [shot, setShot] = useState<Shot>()
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState('')
  const [question, setQuestion] = useState<PdfQuestion>()
  const [error, setError] = useState('')
  const [audience, setAudience] = useState<Audience>('support')
  const [claimId, setClaimId] = useState('double')
  const [ownWords, setOwnWords] = useState('')
  const [gemini, setGemini] = useState(false)
  const [useGemini, setUseGemini] = useState(false)
  const [asking, setAsking] = useState(false)
  const [edit, setEdit] = useState<Edit>({ evidence: new Set(), hidden: new Set(), locked: new Set(), regions: [] })
  const [undo, setUndo] = useState<Edit[]>([])
  const [answers, setAnswers] = useState<Answers>()
  const [rounds, setRounds] = useState<Round[]>([])
  const [edited, setEdited] = useState(false)
  const [check, setCheck] = useState<ExportCheck | 'failed'>()
  const run = useRef<AbortController>(undefined)
  const loading = useRef(0)
  /** Set when a screenshot joins or leaves, so the covers already chosen survive the new review. */
  const keepCovers = useRef(false)

  const claim = claimId === OWN_WORDS ? ownWords.trim() : CLAIMS.find((c) => c.id === claimId)!.label
  const covered = useMemo(() => effective(edit), [edit])

  useEffect(() => { warmUp(); void geminiAvailable().then(setGemini) }, [])

  const begin = useCallback(() => {
    run.current?.abort()
    setShot(undefined); setReading(true); setProgress(0); setStage(''); setError(''); setQuestion(undefined)
    setEdit({ regions: [], evidence: new Set(), hidden: new Set(), locked: new Set() })
    setAnswers(undefined); setUndo([]); setCheck(undefined); setRounds([])
    return ++loading.current
  }, [])
  const show = useCallback((next: Shot, brief?: { claim: string; audience: Audience }) => {
    setUseGemini(false); setOwnWords(''); setAsking(false)
    const guess = brief?.claim ?? guessClaim(next.regions, !!next.pdf || !!next.files?.some((f) => f.pdf))
    // Whoever asks for a bill or a statement is an office far more often than a friend.
    const reader = brief?.audience ?? (next.pdf && (guess === 'cost' || guess === 'said') ? 'office' : guessAudience(guess))
    setClaimId(guess); setAudience(reader)
    setEdit({ hidden: firstPass(next.regions, reader), locked: new Set(), evidence: new Set(), regions: next.regions })
    setShot(next)
  }, [])

  const openPdfFile = useCallback(async (file: Blob, isDocument = false, answer: { password?: string; first?: number } = {}) => {
    const ticket = begin()
    const current = () => ticket === loading.current
    try {
      const { pages, first, total, report } = await openPdf(file, answer, (n, page, of) => {
        if (current()) { setProgress(n); setStage(of > 1 ? `Page ${page} of ${of}` : '') }
      }, current)
      if (!current()) return
      if (isDocument) {
        const page = pages.find((p) => documentType(p.segments) !== 'Other ID or document') ?? pages[0]!
        show({ images: [page.image], regions: [], document: page.segments })
        return
      }
      const regions = joinPages(markBalances(pages.map((p) => { const { words, pictures } = withPictures(p.image, detect(p.segments)); return [...words, ...pictures] })))
      if (!regions.length && !report.leaks.length) throw new Error('I couldn’t find anything to read in this PDF.')
      show({ images: pages.map((p) => p.image), regions, pdf: { pages: pages.map(({ read, paper }) => ({ read, paper })), first, total, report } })
    } catch (e) {
      if (!current()) return
      if (e instanceof LockedPdf) setQuestion({ ask: 'password', wrong: e.wrong, file, isDocument, ...answer })
      else if (e instanceof LongPdf) setQuestion({ ask: 'pages', pages: e.pages, file, isDocument, ...answer })
      else setError(e instanceof Error ? e.message : 'Something went wrong while reading that PDF.')
    } finally {
      if (current()) setReading(false)
    }
  }, [begin, show])

  const open = useCallback(async (get: () => Promise<HTMLCanvasElement[]>, isDocument = false) => {
    const ticket = begin()
    try {
      const images = await get()
      const first = await readShot(images[0]!, (n) => setProgress(n / images.length), isDocument)
      if (ticket !== loading.current) return
      if (images.length > 1) {
        const second = await readShot(images[1]!, (n) => setProgress((1 + n) / 2))
        if (ticket !== loading.current) return
        if (first.document || second.document) throw new Error('Open identity documents on their own, with Cover an ID on the home page.')
        first.images.push(second.images[0]!)
        first.regions = joinRegions(first.regions, second.regions)
      }
      show(first)
    } catch (e) {
      if (ticket === loading.current) setError(e instanceof Error ? e.message : 'Something went wrong while reading that picture.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [begin, show])
  /** Reads several files in order. Stops at the first one that cannot be part of a set. */
  const readAll = useCallback(async (files: Blob[], room: number, ticket: number, open: readonly SetFile[] = []) => {
    let people = Math.max(0, ...open.map((f) => f.people ?? 0))
    const read: Awaited<ReturnType<typeof readForSet>>[] = []
    for (const [i, file] of files.entries()) {
      if (ticket !== loading.current) return
      if (room < 1) throw new Error(FULL)
      setStage(files.length > 1 ? `File ${i + 1} of ${files.length}` : '')
      const next = await readForSet(file, room, people, (n) => { if (ticket === loading.current) setProgress((i + n) / files.length) }, () => ticket === loading.current)
      room -= next.file.count
      people = next.file.people ?? people
      read.push(next)
    }
    return ticket === loading.current ? read : undefined
  }, [])
  const openSet = useCallback(async (files: Blob[], brief?: { claim: string; audience: Audience }) => {
    const ticket = begin()
    try {
      if (files.length > MAX_FILES) throw new Error(FULL)
      const read = await readAll(files, MAX_PAGES, ticket)
      if (!read) return
      const regions = joinPages(read.flatMap((f) => f.regions))
      if (!regions.length) throw new Error('I couldn’t find anything to read in these files.')
      show({ images: read.flatMap((f) => f.images), regions, files: read.map((f) => f.file) }, brief)
    } catch (e) {
      if (ticket === loading.current) setError(e instanceof Error ? e.message : 'Something went wrong while reading those files.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [begin, readAll, show])
  /** Adds files to what is open. Covers and choices that were already made stay as they are. */
  const addFiles = useCallback(async (files: Blob[]) => {
    if (!shot || shot.document || reading || asking || !files.length) return
    const ticket = ++loading.current
    setReading(true); setProgress(0); setStage(''); setError('')
    try {
      const read = await readAll(files, MAX_PAGES - shot.images.length, ticket, shot.files)
      if (!read) return
      const added = appendPages(shot.regions, read.flatMap((f) => f.regions), shot.images.length)
      const hidden = new Set([...edit.hidden, ...(edit.keepOnly ? added.map((r) => r.id) : firstPass(added, audience))])
      const all = [...asFiles(shot), ...read.map((f) => f.file)]
      const regions = [...shot.regions, ...added]
      keepCovers.current = true
      setEdit({ ...edit, hidden, regions: [...edit.regions, ...added] })
      setShot({ images: [...shot.images, ...read.flatMap((f) => f.images)], regions, files: all })
      if (claimId === 'said' && !edit.evidence.size) setClaimId(guessClaim(regions, all.some((f) => f.pdf)))
      setUseGemini(false)
    } catch (e) {
      if (ticket === loading.current) setError(e instanceof Error ? e.message : 'Could not read that file.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [shot, reading, asking, edit, audience, claimId, readAll])
  const openFile = useCallback(async (f: Blob, isDocument = false) => {
    if (await isPdf(f)) await openPdfFile(f, isDocument)
    else await open(async () => [await loadImage(f)], isDocument)
  }, [open, openPdfFile])
  const openSample = useCallback((id: string) => void (id === 'mix' ? import('../lib/mix.ts').then(({ mixSample }) => mixSample()).then((files) => openSet(files, { claim: 'income', audience: 'public' })) : id === 'pdf' ? import('../lib/pdf/sample.ts').then(({ samplePdf }) => openPdfFile(new Blob([samplePdf()], { type: 'application/pdf' }))) : open(async () => {
    if (id === 'together') return togetherSample()
    if (id === 'document') return [await documentSample()]
    return [SAMPLES.find((sample) => sample.id === id)!.draw()]
  }, id === 'document')), [open, openPdfFile, openSet])
  const openPair = useCallback((files: Blob[]) => {
    if (files.length !== 2) { setError('Choose exactly two screenshots to review together.'); return }
    void open(() => Promise.all(files.map((f) => loadImage(f))))
  }, [open])
  const addSecond = useCallback(async (file: Blob) => {
    if (!shot || shot.document || shot.pdf || shot.files || shot.images.length > 1 || reading || asking) return
    const ticket = ++loading.current
    setReading(true); setProgress(0); setError('')
    try {
      const image = await loadImage(file)
      const second = await readShot(image, setProgress)
      if (ticket !== loading.current) return
      if (second.document) throw new Error('Open identity documents on their own, with Cover an ID on the home page.')
      const regions = joinRegions(shot.regions, second.regions)
      const added = regions.filter((r) => r.image === 2)
      const hidden = new Set([...edit.hidden, ...(edit.keepOnly ? added.map((r) => r.id) : firstPass(added, audience))])
      keepCovers.current = true
      setEdit({ ...edit, hidden, regions: [...edit.regions, ...added] })
      setShot({ ...shot, images: [...shot.images, image], regions })
      if (claimId === 'said' && !edit.evidence.size) setClaimId(guessClaim(regions))
      setUseGemini(false)
    } catch (error) {
      if (ticket === loading.current) setError(error instanceof Error ? error.message : 'Could not read the second screenshot.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [shot, reading, asking, edit, audience, claimId])
  const removeSecond = () => {
    if (!shot || shot.pdf || shot.files || shot.images.length < 2) return
    setError('')
    const regions = edit.regions.filter((r) => sourceOf(r) === 1)
    const ids = new Set(regions.map((r) => r.id))
    const retain = (values: ReadonlySet<string>) => new Set([...values].filter((id) => ids.has(id)))
    keepCovers.current = true
    setEdit({ ...edit, regions, hidden: retain(edit.hidden), locked: retain(edit.locked), evidence: retain(edit.evidence) })
    setShot({ images: shot.images.slice(0, 1), regions: shot.regions.filter((r) => sourceOf(r) === 1) })
    setUseGemini(false)
  }
  const close = useCallback(() => {
    loading.current++
    run.current?.abort()
    setShot(undefined)
    setEdit({ regions: [], evidence: new Set(), hidden: new Set(), locked: new Set() })
    setUndo([]); setAnswers(undefined); setRounds([]); setOwnWords('')
    setError(''); setReading(false); setCheck(undefined); setQuestion(undefined)
  }, [])

  const resetSelection = () => {
    if (!shot) return
    const hidden = firstPass(shot.regions, audience)
    for (const r of edit.regions) if (r.kind === 'manual' || (edit.locked.has(r.id) && edit.hidden.has(r.id))) hidden.add(r.id)
    void start({ ...edit, hidden, evidence: new Set(), keepOnly: false })
  }

  const start = useCallback(async (base: Edit, approved?: Draft) => {
    if (!shot || shot.document || !claim) return
    if (useGemini && !approved) {
      setEdit(base); setAnswers(undefined); setCheck(undefined); setRounds([])
      return
    }
    const engine = approved ? approvedEngine(approved) : deviceEngine
    run.current?.abort()
    const ctl = new AbortController()
    run.current = ctl
    setAsking(true); setError(''); setRounds([]); setAnswers(undefined); setEdited(false); setCheck(undefined)
    setEdit(base)
    const initial = effective(base)
    const locked = new Set(base.locked)
    for (const id of initial) if (!base.hidden.has(id) || base.keepOnly) locked.add(id)
    // Keep hand-drawn masks separate so removing a drawing also removes its derived covers.
    const update = (mask: ReadonlySet<string>) => setEdit({ ...base, hidden: new Set([...mask].filter((id) => !initial.has(id) || base.hidden.has(id))) })
    // Rounds arrive instantly on the device; a short beat between them makes each cut visible.
    let beat = Promise.resolve<unknown>(undefined)
    const pace = calm() || engine.name === 'gemini' ? 0 : 850
    try {
      const out = await negotiate({
        regions: kept(base), pdf: !!shot.pdf, files: numbers(shot), audience, claim, engine, start: initial, locked, evidence: base.evidence, signal: ctl.signal,
        onRound: (r) => {
          beat = beat.then(async () => {
            if (ctl.signal.aborted) return
            setRounds((all) => [...all, r]); update(r.hidden); setAnswers(r)
            await wait(pace)
          })
        },
      })
      await beat
      if (ctl.signal.aborted) return
      setRounds(out.rounds)
      update(out.hidden); setAnswers({ findings: out.tradeoffs, verdict: out.verdict })
    } catch (e) {
      if (ctl.signal.aborted) return
      ctl.abort()
      setAnswers(undefined)
      setError(e instanceof RefereeError ? e.message : 'The check stopped unexpectedly. Review your covers before sharing.')
    }
    if (run.current === ctl) setAsking(false)
  }, [shot, claim, audience, useGemini])

  // Rebuild automatic covers on a brief change, retaining explicit decisions and drawings.
  const currentEdit = useRef(edit)
  currentEdit.current = edit
  useEffect(() => {
    if (!shot || shot.document) return
    run.current?.abort()
    const previous = currentEdit.current
    const hidden = previous.keepOnly || keepCovers.current ? new Set(previous.hidden) : firstPass(shot.regions, audience)
    keepCovers.current = false
    if (useGemini) for (const id of previous.hidden) hidden.add(id)
    for (const region of previous.regions) {
      if (region.kind === 'manual' || (previous.locked.has(region.id) && previous.hidden.has(region.id))) hidden.add(region.id)
    }
    const next = { ...previous, hidden }
    setEdit(next)
    setAsking(false); setRounds([]); setAnswers(undefined); setUndo([]); setEdited(false); setCheck(undefined)
    if (useGemini || !claim) return
    if (claimId !== OWN_WORDS) {
      void start(next)
      return
    }
    const timer = setTimeout(() => {
      if (currentEdit.current === next) void start(next)
    }, 500)
    return () => clearTimeout(timer)
  }, [shot, claim, audience, useGemini, claimId, start])

  const evaluate = useCallback(async (next: Edit) => {
    const mask = effective(next)
    const regions = kept(next)
    const d = toDraft(regions, mask, audience, claim, next.evidence, !!shot?.pdf, numbers(shot))
    const [found, verdict] = await Promise.all([deviceEngine.attack(d), deviceEngine.judge(d)])
    const findings = relevant(found, audience, (id) => !mask.has(id))
    if (!shot || shot.images.length < 2) return { findings, verdict }
    const protectedIds = new Set([...next.locked, ...verdict.reliedOn, ...next.evidence])
    const proposed = await suggestCovers(findings, regions, protectedIds, mask, async (hidden) => {
      const draft = toDraft(regions, hidden, audience, claim, next.evidence, !!shot.pdf, numbers(shot))
      return relevant(await deviceEngine.attack(draft), audience, (id) => !hidden.has(id))
    })
    return { findings: proposed, verdict }
  }, [audience, claim, shot])

  const applySuggestion = (id: string, approved: Draft) => {
    const next = { ...edit, hidden: new Set([...edit.hidden, id]), locked: new Set([...edit.locked, id]) }
    if (!useGemini) return void apply(next)
    // A cover only removes approved words. Recheck both reviewers against the reduced draft.
    setUndo((previous) => [...previous.slice(-49), edit])
    void start(next, approved)
  }

  const apply = useCallback(async (next: Edit, remember = true) => {
    run.current?.abort()
    const ctl = new AbortController()
    run.current = ctl
    setAsking(false)
    if (remember) setUndo((u) => [...u.slice(-49), edit])
    setEdit(next); setEdited(true); setCheck(undefined); setAnswers(undefined); setError('')
    if (!claim || useGemini) return
    const result = await evaluate(next)
    if (!ctl.signal.aborted) setAnswers(result)
  }, [edit, claim, useGemini, evaluate])

  const selectEvidence = (id: string) => {
    const region = edit.regions.find((r) => r.id === id)
    if (!region || region.kind === 'manual' || region.kind === 'picture') return
    const evidence = new Set(edit.evidence)
    const removing = evidence.has(id)
    const hidden = new Set(edit.regions.map((r) => r.id))
    const locked = new Set(edit.locked)
    for (const r of edit.regions) {
      if (r.id !== id && (r.row !== region.row || !['text', 'amount', 'time', 'date', 'error'].includes(r.kind))) continue
      if (removing) evidence.delete(r.id)
      else if (r.id === id || !locked.has(r.id)) {
        evidence.add(r.id)
        locked.delete(r.id)
      }
    }
    for (const selected of evidence) hidden.delete(selected)
    void apply({ ...edit, hidden, evidence, locked, keepOnly: true })
  }

  const hidePrivate = (id: string) => {
    const evidence = new Set(edit.evidence)
    evidence.delete(id)
    void apply({ ...edit, evidence, hidden: new Set([...edit.hidden, id]), locked: new Set([...edit.locked, id]) })
  }

  const restored = useCallback((id: string): Edit => {
    const hidden = new Set(edit.hidden)
    hidden.delete(id)
    const evidence = new Set(edit.evidence)
    if (edit.keepOnly && !id.startsWith('m')) evidence.add(id)
    return { ...edit, hidden, evidence, locked: new Set([...edit.locked, id]), regions: edit.regions.filter((r) => r.id !== id || r.kind !== 'manual') }
  }, [edit])

  const toggle = useCallback((id: string) => {
    const hidden = new Set(edit.hidden)
    if (hidden.has(id)) return void apply(restored(id))
    // Files repeat things in headers and footers. Covering a detail once covers it on every page, and in every file of a set.
    const region = edit.regions.find((r) => r.id === id)
    const same = (shot?.pdf || shot?.files) && region && region.kind !== 'picture' && region.kind !== 'manual' && value(region).length > region.kind.length + 2
      ? edit.regions.filter((r) => value(r) === value(region) && !edit.evidence.has(r.id)).map((r) => r.id) : []
    for (const each of [id, ...same]) hidden.add(each)
    void apply({ ...edit, hidden, locked: new Set([...edit.locked, id, ...same]) })
  }, [edit, apply, restored, shot])
  /** The user looked at something the device was unsure of. */
  const settle = useCallback((id: string, answer: { cover: boolean } | { text: string } | { sign: string }) => {
    const asked = edit.regions.find((r) => r.id === id)
    if (!asked) return
    // One bill has one currency, so a single answer settles every amount on the same picture.
    const about = 'sign' in answer ? edit.regions.filter((r) => r.doubt === 'currency' && sourceOf(r) === sourceOf(asked)).map((r) => r.id) : [id]
    const regions = edit.regions.map((r) => {
      if (!about.includes(r.id)) return r
      const { doubt: _, ...rest } = r
      return 'sign' in answer ? { ...rest, text: answer.sign + r.text } : 'text' in answer ? { ...rest, text: answer.text } : rest
    })
    const hidden = new Set(edit.hidden), locked = new Set(edit.locked)
    if ('cover' in answer) { locked.add(id); if (answer.cover) hidden.add(id); else hidden.delete(id) }
    void apply({ ...edit, regions, hidden, locked })
  }, [edit, apply])
  /** Shows or hides the artwork behind a chat. */
  const setWallpaper = useCallback((ids: string[], hide: boolean) => {
    const hidden = new Set(edit.hidden)
    for (const id of ids) if (hide) hidden.add(id); else hidden.delete(id)
    void apply({ ...edit, hidden, locked: new Set([...edit.locked, ...ids]) })
  }, [edit, apply])
  const togglePage = useCallback((page: number) => {
    const out = new Set(edit.out)
    if (out.delete(page)) return void apply({ ...edit, out })
    out.add(page)
    // A page that is left out cannot be evidence.
    const gone = edit.regions.filter((r) => sourceOf(r) === page && edit.evidence.has(r.id)).map((r) => r.id)
    void apply({ ...edit, out, evidence: new Set([...edit.evidence].filter((id) => !gone.includes(id))), hidden: new Set([...edit.hidden, ...gone]) })
  }, [edit, apply])
  const drawCover = useCallback((box: Box, image = 1) => {
    const id = `m${edit.regions.filter((r) => r.kind === 'manual').reduce((n, r) => Math.max(n, Number(r.id.slice(1)) + 1), 0)}`
    void apply({ ...edit, regions: [...edit.regions, { id, image, kind: 'manual', text: '', row: 5000, box }], hidden: new Set([...edit.hidden, id]) })
  }, [edit, apply])
  const stepBack = useCallback(() => {
    const last = undo.at(-1)
    if (last) { setUndo((u) => u.slice(0, -1)); void apply(last, false) }
  }, [undo, apply])

  const pages = useMemo(() => {
    if (!shot || shot.document) return []
    const names = shot.files && pageNames(shot.files)
    return shot.images.map((image, index) => {
      const regions = edit.regions.filter((r) => sourceOf(r) === index + 1)
      let output: HTMLCanvasElement | undefined
      return {
        image, regions, number: index + 1,
        name: names?.[index]!.name ?? (shot.pdf ? `Page ${shot.pdf.first + index}` : `Screenshot ${index + 1}`),
        short: names?.[index]!.short ?? String((shot.pdf?.first ?? 1) + index),
        /** Position of its file in a set, counted from 0. */
        file: names?.[index]!.file ?? 0,
        out: !!edit.out?.has(index + 1),
        /** Not in the copy: left out by hand, or nothing on it was selected. */
        skipped: !!edit.out?.has(index + 1) || ((!!shot.pdf || !!shot.files) && !!edit.keepOnly && !regions.some((r) => edit.evidence.has(r.id) && !covered.has(r.id))),
        /** Drawn only when somebody looks at it. */
        get output() { return output ??= renderShared(image, regions, covered, edit.keepOnly) },
      }
    })
  }, [shot, edit, covered])

  // Read the finished picture back once things settle.
  useEffect(() => {
    if (!pages.length || asking || !answers) return
    let live = true
    const t = setTimeout(async () => {
      try {
        const result: ExportCheck = { leaked: [], lost: [], missed: [] }
        for (const page of pages.filter((p) => !p.skipped)) {
          if (!live) return
          const after = shot?.files?.[page.file]?.kind === 'chat' ? wordsLeft(page.regions, covered) : await readCopy(page.image, page.regions, covered, edit.keepOnly)
          const checked = compareExport(after, page.regions, covered, answers.verdict.reliedOn, kept(edit), originalOf(shot, page.number) ?? firstReading(page.image))
          result.leaked.push(...checked.leaked.filter((r) => !result.leaked.includes(r)))
          for (const r of checked.lost) {
            if (edit.keepOnly && r.kind === 'text' && !covered.has(r.id) && samePixels(page.image, page.output, r)) {
              result.pixelsOnly = true
            } else result.lost.push(r)
          }
          result.missed.push(...checked.missed.map((r) => ({ ...r, image: page.number, doubt: 'contact' as const })))
        }
        if (live) setCheck(result)
      } catch { if (live) setCheck('failed') }
    }, 700)
    return () => { live = false; clearTimeout(t) }
  }, [asking, answers, pages, covered, edit, shot])

  return {
    shot, reading, progress, stage, question, openPdfFile, togglePage, regions: kept(edit), tooMany: kept(edit).length > MAX_ITEMS, error, setError, audience, setAudience, claimId, setClaimId, ownWords, setOwnWords, claim,
    gemini, useGemini, setUseGemini, asking, edit, covered, pages, answers, rounds, edited, check,
    selectEvidence, hidePrivate, resetSelection, evaluate, restored, applySuggestion,
    canUndo: undo.length > 0, openFile, openPair, openSet, addFiles, addSecond, removeSecond, openSample, close, start, toggle, settle, setWallpaper, drawCover, stepBack,
  }
}

/** A hand-drawn box also covers, for the referees, every region it touches. */
export function effective({ regions, hidden }: Pick<Edit, 'regions' | 'hidden'>): ReadonlySet<string> {
  const boxes = regions.filter((r) => r.kind === 'manual' && hidden.has(r.id))
  if (!boxes.length) return hidden
  const out = new Set(hidden)
  for (const r of regions) {
    if (r.kind === 'manual' || r.around) continue
    if (boxes.some((manual) => sourceOf(manual) === sourceOf(r) && overlaps(manual.box, r.box))) out.add(r.id)
  }
  return out
}
