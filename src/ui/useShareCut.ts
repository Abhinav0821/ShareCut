import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Audience, Draft, Finding, Verdict } from '../../shared/types.ts'
import { CLAIMS, guessAudience, guessClaim } from '../lib/claims.ts'
import { documentType } from '../lib/documents.ts'
import { detect } from '../lib/detect.ts'
import { geminiAvailable, approvedEngine, deviceEngine, RefereeError } from '../lib/engine.ts'
import { loadImage } from '../lib/load.ts'
import { firstPass, toDraft, type Box, type Region, type Segment } from '../lib/model.ts'
import { negotiate, relevant, suggestCovers, type Round } from '../lib/negotiate.ts'
import { readImage, warmUp } from '../lib/ocr.ts'
import { findPictures, overlaps } from '../lib/pictures.ts'
import { checkExport, renderShared, type ExportCheck } from '../lib/render.ts'
import { joinRegions, sourceOf } from '../lib/together.ts'
import { SAMPLES, documentSample, togetherSample } from '../lib/samples.ts'

export interface Shot { image: HTMLCanvasElement; second?: HTMLCanvasElement; regions: Region[]; document?: Segment[] }
interface Edit { keepOnly?: boolean; evidence: ReadonlySet<string>; hidden: ReadonlySet<string>; locked: ReadonlySet<string>; regions: Region[] }
interface Answers { findings: Finding[]; verdict: Verdict }
export const OWN_WORDS = 'own'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const readShot = async (image: HTMLCanvasElement, progress: (n: number) => void, isDocument = false): Promise<Shot> => {
  const segments = await readImage(image, progress)
  if (isDocument || documentType(segments) !== 'Other ID or document') return { image, regions: [], document: segments }
  const words = detect(segments)
  if (!words.length) throw new Error('I couldn’t find readable text. Try a clearer screenshot.')
  return { image, regions: [...words, ...findPictures(image, words)] }
}

export function useShareCut() {
  const [shot, setShot] = useState<Shot>()
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState(0)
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

  const open = useCallback(async (get: () => Promise<HTMLCanvasElement[]>, isDocument = false) => {
    const ticket = ++loading.current
    run.current?.abort()
    setShot(undefined); setReading(true); setProgress(0); setError('')
    setEdit({ regions: [], evidence: new Set(), hidden: new Set(), locked: new Set() })
    setAnswers(undefined); setUndo([]); setCheck(undefined); setRounds([])
    try {
      const images = await get()
      const first = await readShot(images[0]!, (n) => setProgress(n / images.length), isDocument)
      if (ticket !== loading.current) return
      if (images.length > 1) {
        const second = await readShot(images[1]!, (n) => setProgress((1 + n) / 2))
        if (ticket !== loading.current) return
        if (first.document || second.document) throw new Error('Open identity documents separately in ID & Documents.')
        first.second = second.image
        first.regions = joinRegions(first.regions, second.regions)
      }
      setUseGemini(false)
      setOwnWords('')
      setAsking(false)
      const guess = guessClaim(first.regions)
      setClaimId(guess); setAudience(guessAudience(guess))
      setEdit({ hidden: firstPass(first.regions, guessAudience(guess)), locked: new Set(), evidence: new Set(), regions: first.regions })
      setShot(first)
    } catch (e) {
      if (ticket === loading.current) setError(e instanceof Error ? e.message : 'Something went wrong while reading that picture.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [])
  const openFile = useCallback((f: Blob, isDocument = false) => void open(async () => [await loadImage(f)], isDocument), [open])
  const openSample = useCallback((id: string) => void open(async () => {
    if (id === 'together') return togetherSample()
    if (id === 'document') return [await documentSample()]
    return [SAMPLES.find((sample) => sample.id === id)!.draw()]
  }, id === 'document'), [open])
  const openPair = useCallback((files: Blob[]) => {
    if (files.length !== 2) { setError('Choose exactly two screenshots to review together.'); return }
    void open(() => Promise.all(files.map(loadImage)))
  }, [open])
  const addSecond = useCallback(async (file: Blob) => {
    if (!shot || shot.document || shot.second || reading || asking) return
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
      setShot({ ...shot, second: image, regions })
      if (claimId === 'said' && !edit.evidence.size) setClaimId(guessClaim(regions))
      setUseGemini(false)
    } catch (error) {
      if (ticket === loading.current) setError(error instanceof Error ? error.message : 'Could not read the second screenshot.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [shot, reading, asking, edit, audience, claimId])
  const removeSecond = () => {
    if (!shot?.second) return
    setError('')
    const regions = edit.regions.filter((r) => sourceOf(r) === 1)
    const ids = new Set(regions.map((r) => r.id))
    const retain = (values: ReadonlySet<string>) => new Set([...values].filter((id) => ids.has(id)))
    keepCovers.current = true
    setEdit({ ...edit, regions, hidden: retain(edit.hidden), locked: retain(edit.locked), evidence: retain(edit.evidence) })
    setShot({ image: shot.image, regions: shot.regions.filter((r) => sourceOf(r) === 1) })
    setUseGemini(false)
  }
  const close = useCallback(() => {
    loading.current++
    run.current?.abort()
    setShot(undefined)
    setEdit({ regions: [], evidence: new Set(), hidden: new Set(), locked: new Set() })
    setUndo([]); setAnswers(undefined); setRounds([]); setOwnWords('')
    setError(''); setReading(false); setCheck(undefined)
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
        regions: base.regions, audience, claim, engine, start: initial, locked, evidence: base.evidence, signal: ctl.signal,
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
    const d = toDraft(next.regions, mask, audience, claim, next.evidence)
    const [found, verdict] = await Promise.all([deviceEngine.attack(d), deviceEngine.judge(d)])
    const findings = relevant(found, audience, (id) => !mask.has(id))
    if (!shot?.second) return { findings, verdict }
    const protectedIds = new Set([...next.locked, ...verdict.reliedOn, ...next.evidence])
    const proposed = await suggestCovers(findings, next.regions, protectedIds, mask, async (hidden) => {
      const draft = toDraft(next.regions, hidden, audience, claim, next.evidence)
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
    hidden.add(id)
    void apply({ ...edit, hidden, locked: new Set([...edit.locked, id]) })
  }, [edit, apply, restored])
  const drawCover = useCallback((box: Box, image: 1 | 2 = 1) => {
    const id = `m${edit.regions.filter((r) => r.kind === 'manual').reduce((n, r) => Math.max(n, Number(r.id.slice(1)) + 1), 0)}`
    void apply({ ...edit, regions: [...edit.regions, { id, image, kind: 'manual', text: '', row: 5000, box }], hidden: new Set([...edit.hidden, id]) })
  }, [edit, apply])
  const stepBack = useCallback(() => {
    const last = undo.at(-1)
    if (last) { setUndo((u) => u.slice(0, -1)); void apply(last, false) }
  }, [undo, apply])

  const pages = useMemo(() => {
    if (!shot || shot.document) return []
    return [shot.image, ...(shot.second ? [shot.second] : [])].map((image, index) => {
      const regions = edit.regions.filter((r) => sourceOf(r) === index + 1)
      return { image, regions, output: renderShared(image, regions, covered, edit.keepOnly) }
    })
  }, [shot, edit, covered])

  // Read the finished picture back once things settle.
  useEffect(() => {
    if (!pages.length || asking || !answers) return
    let live = true
    const t = setTimeout(async () => {
      try {
        const result: ExportCheck = { leaked: [], lost: [] }
        for (const page of pages) {
          if (!live) return
          const checked = await checkExport(page.output, page.regions, covered, answers.verdict.reliedOn, edit.regions)
          result.leaked.push(...checked.leaked.filter((r) => !result.leaked.includes(r)))
          result.lost.push(...checked.lost)
        }
        if (live) setCheck(result)
      } catch { if (live) setCheck('failed') }
    }, 700)
    return () => { live = false; clearTimeout(t) }
  }, [asking, answers, pages, covered, edit.regions])

  return {
    shot, reading, progress, error, setError, audience, setAudience, claimId, setClaimId, ownWords, setOwnWords, claim,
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
