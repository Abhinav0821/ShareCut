import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Audience, Finding, Verdict } from '../../shared/types.ts'
import { CLAIMS, guessAudience, guessClaim } from '../lib/claims.ts'
import { detect } from '../lib/detect.ts'
import { geminiAvailable, geminiEngine, deviceEngine, RefereeError } from '../lib/engine.ts'
import { loadImage } from '../lib/load.ts'
import { firstPass, toDraft, type Box, type Region } from '../lib/model.ts'
import { negotiate, relevant, type Outcome, type Round } from '../lib/negotiate.ts'
import { readImage, warmUp } from '../lib/ocr.ts'
import { findPictures } from '../lib/pictures.ts'
import { checkExport, renderShared, type ExportCheck } from '../lib/render.ts'
import { SAMPLES } from '../lib/samples.ts'

export interface Shot { image: HTMLCanvasElement; regions: Region[] }
interface Edit { hidden: ReadonlySet<string>; locked: ReadonlySet<string>; regions: Region[] }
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
  const [edit, setEdit] = useState<Edit>({ hidden: new Set(), locked: new Set(), regions: [] })
  const [undo, setUndo] = useState<Edit[]>([])
  const [answers, setAnswers] = useState<Answers>()
  const [rounds, setRounds] = useState<Round[]>([])
  const [requests, setRequests] = useState<Outcome['requests']>([])
  const [edited, setEdited] = useState(false)
  const [check, setCheck] = useState<ExportCheck>()
  const run = useRef<AbortController>(undefined)
  const loading = useRef(0)

  const claim = claimId === OWN_WORDS ? ownWords.trim() : CLAIMS.find((c) => c.id === claimId)!.label
  const engine = useGemini ? geminiEngine : deviceEngine

  useEffect(() => { warmUp(); void geminiAvailable().then(setGemini) }, [])

  const open = useCallback(async (get: () => Promise<HTMLCanvasElement>) => {
    const ticket = ++loading.current
    run.current?.abort()
    setShot(undefined); setReading(true); setProgress(0); setError('')
    try {
      const image = await get()
      const segments = await readImage(image, setProgress)
      if (ticket !== loading.current) return
      const words = detect(segments)
      const regions = [...words, ...findPictures(image, words)]
      if (!regions.length) throw new Error('I couldn’t find any text in that picture. ShareCut works on screenshots with words in them.')
      const guess = guessClaim(regions)
      setClaimId(guess); setAudience(guessAudience(guess)); setUseGemini(false)
      setShot({ image, regions })
    } catch (e) {
      if (ticket === loading.current) setError(e instanceof Error ? e.message : 'Something went wrong while reading that picture.')
    } finally {
      if (ticket === loading.current) setReading(false)
    }
  }, [])
  const openFile = useCallback((f: Blob) => void open(() => loadImage(f)), [open])
  const openSample = useCallback((id: string) => void open(async () => SAMPLES.find((s) => s.id === id)!.draw()), [open])
  const close = useCallback(() => { loading.current++; run.current?.abort(); setShot(undefined); setError(''); setReading(false) }, [])

  const start = useCallback(async (from?: Edit) => {
    if (!shot || !claim) return
    run.current?.abort()
    const ctl = new AbortController()
    run.current = ctl
    const base: Edit = from ?? { hidden: firstPass(shot.regions, audience), locked: new Set(), regions: shot.regions }
    setAsking(true); setError(''); setRounds([]); setRequests([]); setAnswers(undefined); setEdited(false); setCheck(undefined)
    if (!from) { setEdit(base); setUndo([]) }
    // Rounds arrive instantly on the device; a short beat between them makes each cut visible.
    let beat = Promise.resolve<unknown>(undefined)
    const pace = calm() || engine.name === 'gemini' ? 0 : 850
    try {
      const out = await negotiate({
        regions: base.regions, audience, claim, engine, start: base.hidden, locked: base.locked, signal: ctl.signal,
        onRound: (r) => {
          beat = beat.then(async () => {
            if (ctl.signal.aborted) return
            setRounds((all) => [...all, r]); setEdit((e) => ({ ...e, hidden: r.hidden })); setAnswers(r)
            await wait(pace)
          })
        },
      })
      await beat
      if (ctl.signal.aborted) return
      setRounds(out.rounds); setRequests(out.requests)
      setEdit((e) => ({ ...e, hidden: out.hidden })); setAnswers({ findings: out.tradeoffs, verdict: out.verdict })
    } catch (e) {
      if (ctl.signal.aborted) return
      ctl.abort()
      setError(e instanceof RefereeError ? e.message : 'The check stopped unexpectedly. Your covers are unchanged.')
    }
    if (run.current === ctl) setAsking(false)
  }, [shot, claim, audience, engine])

  // The on-device referees are free and instant, so they rerun whenever the brief changes.
  // Gemini is only ever asked when the user presses the button.
  useEffect(() => {
    if (!shot) return
    if (useGemini || !claim) {
      run.current?.abort()
      setAsking(false); setRounds([]); setAnswers(undefined); setRequests([]); setUndo([]); setEdited(false); setCheck(undefined)
      setEdit({ hidden: firstPass(shot.regions, audience), locked: new Set(), regions: shot.regions })
      return
    }
    const t = setTimeout(() => void start(), claimId === OWN_WORDS ? 500 : 0)
    return () => clearTimeout(t)
  }, [shot, claim, audience, useGemini, claimId, start])

  const apply = useCallback(async (next: Edit, remember = true) => {
    run.current?.abort()
    setAsking(false)
    if (remember) setUndo((u) => [...u.slice(-49), edit])
    setEdit(next); setEdited(true); setCheck(undefined)
    setRequests((q) => q.filter((r) => next.hidden.has(r.id)))
    if (!claim) return
    if (!useGemini) {
      const d = toDraft(next.regions, effective(next), audience, claim)
      const [found, verdict] = await Promise.all([deviceEngine.attack(d), deviceEngine.judge(d)])
      const visible = new Set(d.items.filter((i) => i.text !== null).map((i) => i.id))
      setAnswers({ findings: relevant(found, audience, (id) => visible.has(id)), verdict })
    } else {
      // Without another request, the evidence Gemini relied on still tells us when an edit breaks the proof.
      const now = effective(next)
      setAnswers((a) => a && ({
        findings: a.findings.filter((f) => f.clues.every((c) => !now.has(c))),
        verdict: a.verdict.satisfied && a.verdict.reliedOn.some((id) => now.has(id))
          ? { satisfied: false, say: 'You covered something I was relying on. I can no longer confirm this.', reliedOn: a.verdict.reliedOn, needs: a.verdict.reliedOn.filter((id) => now.has(id)).map((id) => ({ id, why: 'it was part of the proof' })) }
          : a.verdict,
      }))
    }
  }, [edit, claim, audience, useGemini])

  const toggle = useCallback((id: string) => {
    const hidden = new Set(edit.hidden)
    if (id.startsWith('m')) { hidden.delete(id); return void apply({ ...edit, hidden, regions: edit.regions.filter((r) => r.id !== id) }) }
    if (!hidden.delete(id)) hidden.add(id)
    void apply({ ...edit, hidden, locked: new Set([...edit.locked, id]) })
  }, [edit, apply])
  const drawCover = useCallback((box: Box) => {
    const id = `m${edit.regions.filter((r) => r.kind === 'manual').reduce((n, r) => Math.max(n, Number(r.id.slice(1)) + 1), 0)}`
    void apply({ ...edit, regions: [...edit.regions, { id, kind: 'manual', text: '', row: 5000, box }], hidden: new Set([...edit.hidden, id]) })
  }, [edit, apply])
  const stepBack = useCallback(() => {
    const last = undo.at(-1)
    if (last) { setUndo((u) => u.slice(0, -1)); void apply(last, false) }
  }, [undo, apply])

  // Read the finished picture back once things settle.
  const covered = useMemo(() => effective(edit), [edit])
  useEffect(() => {
    if (!shot || asking || !answers) return
    let live = true
    const t = setTimeout(async () => {
      try {
        const result = await checkExport(renderShared(shot.image, edit.regions, covered), edit.regions, covered, answers.verdict.reliedOn)
        if (live) setCheck(result)
      } catch { /* the export still works; the read-back is a second opinion */ }
    }, 700)
    return () => { live = false; clearTimeout(t) }
  }, [shot, asking, answers, edit.regions, covered])

  return {
    shot, reading, progress, error, setError, audience, setAudience, claimId, setClaimId, ownWords, setOwnWords, claim,
    gemini, useGemini, setUseGemini, asking, edit, covered, answers, rounds, requests, edited, check,
    canUndo: undo.length > 0, openFile, openSample, close, start, toggle, drawCover, stepBack,
  }
}

/** A hand-drawn box also covers, for the referees, every region it mostly hides. */
export function effective({ regions, hidden }: Pick<Edit, 'regions' | 'hidden'>): ReadonlySet<string> {
  const boxes = regions.filter((r) => r.kind === 'manual' && hidden.has(r.id)).map((r) => r.box)
  if (!boxes.length) return hidden
  const out = new Set(hidden)
  for (const r of regions) {
    if (r.kind === 'manual') continue
    const best = Math.max(...boxes.map((b) =>
      Math.max(0, Math.min(b.x + b.w, r.box.x + r.box.w) - Math.max(b.x, r.box.x)) *
      Math.max(0, Math.min(b.y + b.h, r.box.y + r.box.h) - Math.max(b.y, r.box.y))))
    if (best > r.box.w * r.box.h * 0.4) out.add(r.id)
  }
  return out
}
