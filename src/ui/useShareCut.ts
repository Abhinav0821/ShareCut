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
import { findPictures, overlaps } from '../lib/pictures.ts'
import { compareExport, readCopy, renderShared, type ExportCheck } from '../lib/render.ts'
import { LockedPdf, LongPdf, isPdf, openPdf, type PdfPage } from '../lib/pdf/open.ts'
import type { PdfReport } from '../lib/pdf/report.ts'
import { joinPages, joinRegions, sourceOf } from '../lib/together.ts'
import { SAMPLES, documentSample, togetherSample } from '../lib/samples.ts'

export interface Shot {
  /** One screenshot, a pair, or the pages of a PDF. */
  images: HTMLCanvasElement[]
  regions: Region[]
  document?: Segment[]
  pdf?: { pages: Omit<PdfPage, 'image' | 'segments'>[]; first: number; total: number; report: PdfReport }
}
/** What must be known before a PDF can be read. */
export type PdfQuestion = { file: Blob; isDocument: boolean; password?: string; first?: number } & ({ ask: 'password'; wrong: boolean } | { ask: 'pages'; pages: number })
interface Edit {
  /** Pages of a PDF that stay out of the copy. */
  out?: ReadonlySet<number>
   keepOnly?: boolean; evidence: ReadonlySet<string>; hidden: ReadonlySet<string>; locked: ReadonlySet<string>; regions: Region[] }
interface Answers { findings: Finding[]; verdict: Verdict }
export const OWN_WORDS = 'own'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const readShot = async (image: HTMLCanvasElement, progress: (n: number) => void, isDocument = false): Promise<Shot> => {
  const segments = await readImage(image, progress)
  if (isDocument || documentType(segments) !== 'Other ID or document') return { images: [image], regions: [], document: segments }
  const words = detect(segments)
  if (!words.length) throw new Error('I couldn’t find readable text. Try a clearer screenshot.')
  return { images: [image], regions: [...words, ...findPictures(image, words)] }
}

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
  const show = useCallback((next: Shot) => {
    setUseGemini(false); setOwnWords(''); setAsking(false)
    const guess = guessClaim(next.regions, !!next.pdf)
    // Whoever asks for a bill or a statement is an office far more often than a friend.
    const reader = next.pdf && (guess === 'cost' || guess === 'said') ? 'office' : guessAudience(guess)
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
      const regions = joinPages(markBalances(pages.map((p) => { const words = detect(p.segments); return [...words, ...findPictures(p.image, words)] })))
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
        if (first.document || second.document) throw new Error('Open identity documents separately in ID & Documents.')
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
  const openFile = useCallback(async (f: Blob, isDocument = false) => {
    if (await isPdf(f)) await openPdfFile(f, isDocument)
    else await open(async () => [await loadImage(f)], isDocument)
  }, [open, openPdfFile])
  const openSample = useCallback((id: string) => void (id === 'pdf' ? import('../lib/pdf/sample.ts').then(({ samplePdf }) => openPdfFile(new Blob([samplePdf()], { type: 'application/pdf' }))) : open(async () => {
    if (id === 'together') return togetherSample()
    if (id === 'document') return [await documentSample()]
    return [SAMPLES.find((sample) => sample.id === id)!.draw()]
  }, id === 'document')), [open, openPdfFile])
  const openPair = useCallback((files: Blob[]) => {
    if (files.some((f) => f.type === 'application/pdf')) { setError('Open a PDF on its own. ShareCut checks its pages together.'); return }
    if (files.length !== 2) { setError('Choose exactly two screenshots to review together.'); return }
    void open(() => Promise.all(files.map(loadImage)))
  }, [open])
  const addSecond = useCallback(async (file: Blob) => {
    if (!shot || shot.document || shot.pdf || shot.images.length > 1 || reading || asking) return
    if (file.type === 'application/pdf') { setError('Start a new review to open a PDF.'); return }
    const ticket = ++loading.current
    setReading(true); setProgress(0); setError('')
    try {
      const image = await loadImage(file)
      const second = await readShot(image, setProgress)
      if (ticket !== loading.current) return
      if (second.document) throw new Error('Open identity documents separately in ID & Documents.')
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
    if (!shot || shot.pdf || shot.images.length < 2) return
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
        regions: kept(base), pdf: !!shot.pdf, audience, claim, engine, start: initial, locked, evidence: base.evidence, signal: ctl.signal,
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
    const d = toDraft(regions, mask, audience, claim, next.evidence, !!shot?.pdf)
    const [found, verdict] = await Promise.all([deviceEngine.attack(d), deviceEngine.judge(d)])
    const findings = relevant(found, audience, (id) => !mask.has(id))
    if (!shot || shot.images.length < 2) return { findings, verdict }
    const protectedIds = new Set([...next.locked, ...verdict.reliedOn, ...next.evidence])
    const proposed = await suggestCovers(findings, regions, protectedIds, mask, async (hidden) => {
      const draft = toDraft(regions, hidden, audience, claim, next.evidence, !!shot.pdf)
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
    // Files repeat things in headers and footers. Covering a detail once covers it on every page.
    const region = edit.regions.find((r) => r.id === id)
    const same = shot?.pdf && region && region.kind !== 'picture' && region.kind !== 'manual' && value(region).length > region.kind.length + 2
      ? edit.regions.filter((r) => value(r) === value(region) && !edit.evidence.has(r.id)).map((r) => r.id) : []
    for (const each of [id, ...same]) hidden.add(each)
    void apply({ ...edit, hidden, locked: new Set([...edit.locked, id, ...same]) })
  }, [edit, apply, restored, shot])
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
    return shot.images.map((image, index) => {
      const regions = edit.regions.filter((r) => sourceOf(r) === index + 1)
      let output: HTMLCanvasElement | undefined
      return {
        image, regions, number: index + 1,
        name: shot.pdf ? `Page ${shot.pdf.first + index}` : `Screenshot ${index + 1}`,
        out: !!edit.out?.has(index + 1),
        /** Not in the copy: left out by hand, or nothing on it was selected. */
        skipped: !!edit.out?.has(index + 1) || (!!shot.pdf && !!edit.keepOnly && !regions.some((r) => edit.evidence.has(r.id) && !covered.has(r.id))),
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
        const result: ExportCheck = { leaked: [], lost: [] }
        for (const page of pages.filter((p) => !p.skipped)) {
          if (!live) return
          const after = await readCopy(page.image, page.regions, covered, edit.keepOnly)
          const checked = compareExport(after, page.regions, covered, answers.verdict.reliedOn, kept(edit), shot?.pdf?.pages[page.number - 1]?.read)
          result.leaked.push(...checked.leaked.filter((r) => !result.leaked.includes(r)))
          result.lost.push(...checked.lost)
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
    canUndo: undo.length > 0, openFile, openPair, addSecond, removeSecond, openSample, close, start, toggle, drawCover, stepBack,
  }
}

/** A hand-drawn box also covers, for the referees, every region it touches. */
export function effective({ regions, hidden }: Pick<Edit, 'regions' | 'hidden'>): ReadonlySet<string> {
  const boxes = regions.filter((r) => r.kind === 'manual' && hidden.has(r.id))
  if (!boxes.length) return hidden
  const out = new Set(hidden)
  for (const r of regions) {
    if (r.kind === 'manual') continue
    if (boxes.some((manual) => sourceOf(manual) === sourceOf(r) && overlaps(manual.box, r.box))) out.add(r.id)
  }
  return out
}
