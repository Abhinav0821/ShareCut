import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Audience, Draft, Finding, Verdict } from '../../shared/types.ts'
import { CLAIMS, guessAudience, guessClaim } from '../lib/claims.ts'
import { documentType } from '../lib/documents.ts'
import { detect } from '../lib/detect.ts'
import { geminiAvailable, approvedEngine, deviceEngine, RefereeError } from '../lib/engine.ts'
import { loadImage } from '../lib/load.ts'
import { firstPass, toDraft, type Box, type Region, type Segment } from '../lib/model.ts'
import { negotiate, relevant, type Round } from '../lib/negotiate.ts'
import { readImage, warmUp } from '../lib/ocr.ts'
import { findPictures, overlaps } from '../lib/pictures.ts'
import { checkExport, renderShared, type ExportCheck } from '../lib/render.ts'
import { SAMPLES, documentSample } from '../lib/samples.ts'

export interface Shot { image: HTMLCanvasElement; regions: Region[]; document?: Segment[] }
interface Edit { keepOnly?: boolean; evidence: ReadonlySet<string>; hidden: ReadonlySet<string>; locked: ReadonlySet<string>; regions: Region[] }
interface Answers { findings: Finding[]; verdict: Verdict }
export const OWN_WORDS = 'own'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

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

  const claim = claimId === OWN_WORDS ? ownWords.trim() : CLAIMS.find((c) => c.id === claimId)!.label
  const covered = useMemo(() => effective(edit), [edit])

  useEffect(() => { warmUp(); void geminiAvailable().then(setGemini) }, [])

  const open = useCallback(async (get: () => Promise<HTMLCanvasElement>, isDocument = false) => {
    const ticket = ++loading.current
    run.current?.abort()
    setShot(undefined); setReading(true); setProgress(0); setError('')
    try {
      const image = await get()
      const segments = await readImage(image, setProgress)
      if (ticket !== loading.current) return
      setUseGemini(false)
      setOwnWords('')
      setUndo([])
      setAnswers(undefined)
      setCheck(undefined)
      setAsking(false)
      setRounds([])
      if (isDocument || documentType(segments) !== 'Other ID or document') {
        setEdit({ regions: [], evidence: new Set(), hidden: new Set(), locked: new Set() })
        setShot({ image, regions: [], document: segments })
        return
      }
      const words = detect(segments)
      const regions = [...words, ...findPictures(image, words)]
      if (!regions.length) throw new Error('I couldn’t find any text in that picture. ShareCut works on screenshots with words in them.')
      const guess = guessClaim(regions)
      setClaimId(guess); setAudience(guessAudience(guess))
      setEdit({ hidden: firstPass(regions, guessAudience(guess)), locked: new Set(), evidence: new Set(), regions })
      setShot({ image, regions })
    } catch (e) {
      if (ticket === loading.current) setError(e instanceof Error ? e.message : 'Something went wrong while reading that picture.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [])
  const openFile = useCallback((f: Blob, isDocument = false) => void open(() => loadImage(f), isDocument), [open])
  const openSample = useCallback((id: string) => void open(async () => id === 'document' ? documentSample() : SAMPLES.find((s) => s.id === id)!.draw(), id === 'document'), [open])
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
    const hidden = previous.keepOnly ? new Set(previous.hidden) : firstPass(shot.regions, audience)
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
    return { findings: relevant(found, audience, (id) => !mask.has(id)), verdict }
  }, [audience, claim])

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
  const drawCover = useCallback((box: Box) => {
    const id = `m${edit.regions.filter((r) => r.kind === 'manual').reduce((n, r) => Math.max(n, Number(r.id.slice(1)) + 1), 0)}`
    void apply({ ...edit, regions: [...edit.regions, { id, kind: 'manual', text: '', row: 5000, box }], hidden: new Set([...edit.hidden, id]) })
  }, [edit, apply])
  const stepBack = useCallback(() => {
    const last = undo.at(-1)
    if (last) { setUndo((u) => u.slice(0, -1)); void apply(last, false) }
  }, [undo, apply])

  const output = useMemo(() => {
    if (!shot || shot.document) return
    return renderShared(shot.image, edit.regions, covered, edit.keepOnly)
  }, [shot, edit, covered])

  // Read the finished picture back once things settle.
  useEffect(() => {
    if (!output || asking || !answers) return
    let live = true
    const t = setTimeout(async () => {
      try {
        const result = await checkExport(output, edit.regions, covered, answers.verdict.reliedOn)
        if (live) setCheck(result)
      } catch { if (live) setCheck('failed') }
    }, 700)
    return () => { live = false; clearTimeout(t) }
  }, [output, asking, answers, edit.regions, covered])

  return {
    shot, reading, progress, error, setError, audience, setAudience, claimId, setClaimId, ownWords, setOwnWords, claim,
    gemini, useGemini, setUseGemini, asking, edit, covered, output, answers, rounds, edited, check,
    selectEvidence, hidePrivate, resetSelection, evaluate, restored,
    canUndo: undo.length > 0, openFile, openSample, close, start, toggle, drawCover, stepBack,
  }
}

/** A hand-drawn box also covers, for the referees, every region it touches. */
export function effective({ regions, hidden }: Pick<Edit, 'regions' | 'hidden'>): ReadonlySet<string> {
  const boxes = regions.filter((r) => r.kind === 'manual' && hidden.has(r.id)).map((r) => r.box)
  if (!boxes.length) return hidden
  const out = new Set(hidden)
  for (const r of regions) {
    if (r.kind === 'manual') continue
    if (boxes.some((box) => overlaps(box, r.box))) out.add(r.id)
  }
  return out
}
