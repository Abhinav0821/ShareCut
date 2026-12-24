import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Audience } from '../../shared/types.ts'
import { CLAIMS } from '../lib/claims.ts'
import { KIND_LABEL, toDraft } from '../lib/model.ts'
import { renderShared, toBlob } from '../lib/render.ts'
import { Recipient, Stranger, type Mood } from './Faces.tsx'
import { Landing } from './Landing.tsx'
import { Sheet } from './Sheet.tsx'
import { OWN_WORDS, useShareCut } from './useShareCut.ts'

const FOR: Record<Audience, string> = { support: 'official support', friends: 'my friends', work: 'someone at work', public: 'everyone online' }
const NONE: ReadonlySet<string> = new Set()

export function App() {
  const s = useShareCut()
  const { shot, openFile } = s
  const [drawing, setDrawing] = useState(false)
  const [focus, setFocus] = useState<number>()
  const [view, setView] = useState<number>() // undefined: live; -1: original; n: round n
  const [note, setNote] = useState('')
  const [dropping, setDropping] = useState(false)
  const consent = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'))
      if (f) { e.preventDefault(); openFile(f) }
    }
    const over = (e: DragEvent) => { e.preventDefault(); setDropping(true) }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDropping(false) }
    const drop = (e: DragEvent) => { e.preventDefault(); setDropping(false); const f = e.dataTransfer?.files[0]; if (f) openFile(f) }
    addEventListener('paste', paste); addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
    return () => { removeEventListener('paste', paste); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) }
  }, [openFile])
  useEffect(() => { setDrawing(false); setNote(''); setView(undefined); setFocus(undefined) }, [shot, s.claim, s.audience, s.useGemini])
  useEffect(() => { setNote(''); setFocus(undefined) }, [s.edit])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawing(false)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === 'z' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); s.stepBack() }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [s.stepBack])

  const round = view !== undefined && view >= 0 ? s.rounds[view] : undefined
  const shown = round ?? s.answers
  const findings = view === -1 ? [] : shown?.findings ?? []
  const verdict = view === -1 ? undefined : shown?.verdict
  const hidden = view === -1 ? NONE : round ? round.hidden : s.covered
  const proof = useMemo(() => new Set(verdict?.satisfied ? verdict.reliedOn : []), [verdict])
  const clues = useMemo(() => new Set(focus !== undefined ? findings[focus]?.clues : findings.flatMap((f) => f.clues)), [findings, focus])
  const byId = useMemo(() => new Map(s.edit.regions.map((r) => [r.id, r])), [s.edit.regions])

  const header = (
    <header>
      <button className="logo" onClick={s.close} aria-label="ShareCut, start over"><span aria-hidden="true">ShareCut</span><span aria-hidden="true">ShareCut</span></button>
      {shot && <button className="quiet" onClick={s.close}>New screenshot</button>}
    </header>
  )
  const veil = dropping && <div className="veil" aria-hidden="true"><p>Drop it here</p></div>

  if (!shot) return <>{header}<Landing onFile={openFile} onSample={s.openSample} busy={s.reading} progress={s.progress} error={s.error} />{veil}</>

  const waiting = !shown && !s.asking
  const rMood: Mood = s.asking ? 'busy' : !verdict ? 'idle' : verdict.satisfied ? 'good' : 'bad'
  const sMood: Mood = s.asking && !findings.length ? 'busy' : !shown ? 'idle' : findings.length ? 'good' : 'bad'
  const exposure = shown ? Math.min(1, findings.length / 5) : 0.5

  const picture = () => renderShared(shot.image, s.edit.regions, s.covered)
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(picture()) })])
      setNote('Copied. Paste it anywhere.')
    } catch { setNote('This browser wouldn’t copy the picture. Use Save instead.') }
  }
  const save = async () => {
    const url = URL.createObjectURL(await toBlob(picture()))
    Object.assign(document.createElement('a'), { href: url, download: 'sharecut.png' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setNote('Saved as sharecut.png.')
  }
  const share = async () => {
    const files = [new File([await toBlob(picture())], 'sharecut.png', { type: 'image/png' })]
    try { await navigator.share({ files }) } catch (e) { if ((e as Error).name !== 'AbortError') setNote('Sharing didn’t work here. Use Save instead.') }
  }
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] })

  const checkLine = s.asking || !s.answers ? '' : !s.check ? 'Reading your copy back…'
    : s.check.leaked.length ? `Something you covered can still be read elsewhere: ${KIND_LABEL[s.check.leaked[0]!.kind].toLowerCase()}. Look closely before you send it.`
    : s.check.lost.length ? 'I had trouble rereading part of the proof. Zoom in and make sure it’s clear.'
    : `Read back: ${s.covered.size} ${s.covered.size === 1 ? 'cover holds' : 'covers hold'}${s.answers.verdict.reliedOn.length ? ' and the proof is legible' : ''}.`

  return (
    <>
      {header}
      <main className="work" style={{ '--exposure': exposure } as CSSProperties}>
        <div className="night" aria-hidden="true" />

        <section className="brief" aria-label="Who it is for">
          <p className="sentence">
            <label>This is for <select id="audience" value={s.audience} onChange={(e) => s.setAudience(e.target.value as Audience)}>
              {Object.entries(FOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>{' '}
            <label>to show <select id="claim" value={s.claimId} onChange={(e) => s.setClaimId(e.target.value)}>
              {CLAIMS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              <option value={OWN_WORDS}>something else</option>
            </select></label>
          </p>
          {s.claimId === OWN_WORDS && (
            <input id="own" className="own" value={s.ownWords} maxLength={200} autoFocus placeholder="the refund was refused"
              aria-label="What the screenshot should show" onChange={(e) => s.setOwnWords(e.target.value)} />
          )}
        </section>

        <section className="side recipient" aria-label="Recipient">
          <Recipient mood={rMood} look={drawing ? 1 : 0.6} />
          <div className="bubble" aria-live="polite">
            <h2>Recipient</h2>
            <p>{s.asking && !verdict ? 'Reading what’s left…' : verdict?.say ?? (view === -1 ? 'This is your original.' : !s.claim ? 'Tell me what it should show.' : 'Ready when you are.')}</p>
            {verdict && !verdict.satisfied && view === undefined && !s.asking && verdict.needs.length > 0 && (
              <div className="asks">
                {verdict.needs.slice(0, 4).map((n) => byId.has(n.id) && (
                  <button key={n.id} onClick={() => s.toggle(n.id)}>Uncover {KIND_LABEL[byId.get(n.id)!.kind].toLowerCase()}<small>{n.why}</small></button>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="middle" aria-label="Your screenshot">
          {s.rounds.length > 0 && (
            <nav className="tabs" aria-label="Steps">
              <button aria-pressed={view === -1} onClick={() => setView(-1)}>Original</button>
              {s.rounds.slice(0, -1).map((_, i) => (
                <button key={i} aria-pressed={view === i} onClick={() => setView(i)}>{i === 0 ? 'First pass' : `Round ${i + 1}`}</button>
              ))}
              <button aria-pressed={view === undefined} onClick={() => setView(undefined)}>{s.edited ? 'Your edit' : 'Final'}</button>
            </nav>
          )}
          <Sheet image={shot.image} regions={s.edit.regions} hidden={hidden} proof={proof} clues={clues}
            drawing={drawing && view === undefined} readOnly={view !== undefined || s.asking} onToggle={s.toggle} onDraw={(b) => { s.drawCover(b); setDrawing(false) }} />
          <p className="caption">{drawing ? 'Drag across anything you want to cover.' : view !== undefined ? 'You’re looking at an earlier step.' : 'Tap any words to cover or uncover them. The coloured marks aren’t in your copy.'}</p>
        </section>

        <section className="side stranger" aria-label="Stranger">
          <Stranger mood={sMood} look={drawing ? -1 : -0.6} />
          <div className="bubble" aria-live="polite">
            <h2>Stranger</h2>
            {s.asking && !shown && <p>Looking for a way in…</p>}
            {waiting && <p>{view === -1 ? 'If you sent this one, I’d have everything.' : 'Let’s see what you’ve left me.'}</p>}
            {shown && view !== -1 && !findings.length && <><p>I’ve got nothing on you.</p><p className="aside">My best try, not a guarantee. Give it one last look.</p></>}
            {findings.length > 0 && (
              <>
                <p>{view === undefined && !s.asking && !s.edited ? 'I still have this, but your proof depends on it:' : 'Here’s what I can tell:'}</p>
                <ul onMouseLeave={() => setFocus(undefined)}>
                  {findings.slice(0, 6).map((f, i) => (
                    <li key={i}><button aria-pressed={focus === i} onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)} onClick={() => setFocus(i)}>{f.claim}</button>
                      {view === undefined && !s.asking && (
                        <button className="cut" onClick={() => s.toggle(f.clues[0]!)}>Cover it</button>
                      )}</li>
                  ))}
                </ul>
                {findings.length > 6 && <p>And {findings.length - 6} more.</p>}
              </>
            )}
          </div>
          {round && round.moves.length > 0 && (
            <div className="moves"><h3>What changed next</h3>
              <ul>{round.moves.map((m) => <li key={m.id}>{m.action === 'cover' ? 'Covered' : 'Uncovered'} <b>{byId.get(m.id)?.text}</b></li>)}</ul>
            </div>
          )}
          <fieldset className="engine">
            <legend>Who’s checking</legend>
            <label><input type="radio" name="engine" checked={!s.useGemini} onChange={() => s.setUseGemini(false)} /><span>Rules on this device</span></label>
            <label><input type="radio" name="engine" checked={s.useGemini} disabled={!s.gemini} onChange={() => s.setUseGemini(true)} /><span>Gemini</span></label>
            <p>{s.useGemini ? 'Sharper guesses. Gemini gets the words you leave visible, never the picture.' : s.gemini ? 'Nothing leaves this device. Gemini can spot subtler clues.' : 'Nothing leaves this device. Gemini isn’t set up on this server.'}</p>
            {s.useGemini && <button className="ask" disabled={s.asking || !s.claim} onClick={() => consent.current?.showModal()}>{s.asking ? 'Checking…' : s.answers ? 'Ask again' : 'Ask Gemini'}</button>}
          </fieldset>
        </section>

        <footer className="bar">
          <p role="status" className={s.error || s.check?.leaked.length ? 'warn' : ''}>{s.error || note || (verdict && !verdict.satisfied && view === undefined && !s.asking ? 'This copy may not prove your point yet.' : checkLine)}</p>
          <div>
            <button onClick={s.stepBack} disabled={!s.canUndo}>Undo</button>
            <button aria-pressed={drawing} disabled={s.asking} onClick={() => { setView(undefined); setDrawing(!drawing) }}>Draw<span className="long"> a cover</span></button>
            <button onClick={() => void save()} disabled={s.asking}>Save</button>
            {canShare && <button className="sharebtn" onClick={() => void share()} disabled={s.asking}>Share</button>}
            <button className="primary" onClick={() => void copy()} disabled={s.asking}>Copy picture</button>
          </div>
        </footer>
      </main>

      <dialog ref={consent} aria-labelledby="consent-title">
        <h2 id="consent-title">Send these words to Gemini?</h2>
        <p>Not the picture, and nothing under a cover. If the Recipient needs a reference number, it may be uncovered for a later check. Google may keep requests for a limited time to check for abuse.</p>
        <div className="words">
          {toDraft(s.edit.regions, s.covered, s.audience, s.claim).items.map((i) => i.text === null ? <i key={i.id}>{KIND_LABEL[i.kind]}</i> : <span key={i.id}>{i.text}</span>)}
        </div>
        <form method="dialog">
          <button>Not now</button>
          <button className="primary" onClick={() => { setView(undefined); void s.start(s.edit) }}>Send and check</button>
        </form>
      </dialog>
      {veil}
    </>
  )
}
