import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Audience, Finding } from '../../shared/types.ts'
import { CLAIMS } from '../lib/claims.ts'
import { KIND_LABEL, toDraft } from '../lib/model.ts'
import { stackPictures, toBlob } from '../lib/render.ts'
import { Recipient, Stranger, type Mood } from './Faces.tsx'
import { DocumentEditor } from './DocumentEditor.tsx'
import { Landing } from './Landing.tsx'
import { Sheet } from './Sheet.tsx'
import { TogetherReview } from './TogetherReview.tsx'
import { acrossImages, sourceOf } from '../lib/together.ts'
import { TextEditor } from './TextEditor.tsx'
import { OWN_WORDS, useShareCut } from './useShareCut.ts'

const FOR: Record<Audience, string> = { support: 'official support', friends: 'my friends', work: 'someone at work', public: 'everyone online' }
const NONE: ReadonlySet<string> = new Set()

export function App() {
  const s = useShareCut()
  const { shot, openFile } = s
  /** Set while ShareCut Text is open. Holds the text it was opened with. */
  const [text, setText] = useState<string>()
  const [drawing, setDrawing] = useState(false)
  const [focus, setFocus] = useState<number>()
  const [view, setView] = useState<number>() // undefined: live; -1: original; n: round n
  const [note, setNote] = useState('')
  const [dropping, setDropping] = useState(false)
  const secondFile = useRef<HTMLInputElement>(null)
  const [link, setLink] = useState<Finding>()
  const consent = useRef<HTMLDialogElement>(null)
  const explanation = useRef<HTMLDialogElement>(null)
  const [why, setWhy] = useState<string>()
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof s.evaluate>>>()
  const [selecting, setSelecting] = useState(false)
  const [tools, setTools] = useState(false)
  const approved = toDraft(s.edit.regions, s.covered, s.audience, s.claim, s.edit.evidence)

  useEffect(() => {
    const receive = (files: File[]) => {
      if (document.querySelector('dialog[open]') || s.reading || s.asking || !files.length) return
      if (shot?.second) { s.setError('Remove the second screenshot or start a new review first.'); return }
      if (files.length > 1 && shot) { s.setError('Add one screenshot at a time or start a new review.'); return }
      if (files.length > 1) s.openPair(files)
      else if (shot && !shot.second && !shot.document) void s.addSecond(files[0]!)
      else openFile(files[0]!, !!shot?.document)
    }
    const paste = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return
      const files = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/'))
      if (text !== undefined) return
      if (files.length) { e.preventDefault(); receive(files); return }
      const words = e.clipboardData?.getData('text/plain') ?? ''
      if (!shot && !s.reading && words.trim() && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setText(words) }
    }
    const over = (e: DragEvent) => { if (text !== undefined) return; e.preventDefault(); setDropping(true) }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDropping(false) }
    const drop = (e: DragEvent) => {
      if (text !== undefined) return
      e.preventDefault(); setDropping(false)
      const files = [...(e.dataTransfer?.files ?? [])]
      const chat = !shot && !s.reading && files.length === 1 && (files[0]!.type === 'text/plain' || /\.txt$/i.test(files[0]!.name))
      if (chat) void files[0]!.text().then(setText)
      else receive(files)
    }
    addEventListener('paste', paste); addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
    return () => { removeEventListener('paste', paste); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) }
  }, [text, openFile, shot, s.reading, s.asking, s.addSecond, s.openPair, s.setError])
  useEffect(() => { setDrawing(false); setSelecting(false); setTools(false); setNote(''); setView(undefined); setFocus(undefined) }, [shot, s.claim, s.audience, s.useGemini])
  useEffect(() => { setNote(''); setFocus(undefined); setPreview(undefined); setWhy(undefined); setLink(undefined) }, [s.edit])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setDrawing(false); setSelecting(false); setTools(false) }
      if (s.asking || s.reading || document.querySelector('dialog[open]')) return
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === 'z' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); s.stepBack() }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [s.stepBack, s.asking, s.reading])

  const round = view !== undefined && view >= 0 ? s.rounds[view] : undefined
  const shown = round ?? s.answers
  const findings = view === -1 ? [] : shown?.findings ?? []
  const verdict = view === -1 ? undefined : shown?.verdict
  const hidden = view === -1 ? NONE : round ? round.hidden : s.covered
  const proof = useMemo(() => new Set([...(verdict?.satisfied && !selecting ? verdict.reliedOn : []), ...s.edit.evidence]), [verdict, s.edit.evidence, selecting])
  const clues = useMemo(() => new Set(focus !== undefined ? findings[focus]?.clues : findings.flatMap((f) => f.clues)), [findings, focus])
  const byId = useMemo(() => new Map(s.edit.regions.map((r) => [r.id, r])), [s.edit.regions])

  const home = () => { setText(undefined); s.close() }
  const header = (
    <header>
      <button className="logo" onClick={home} aria-label="ShareCut, start over"><span aria-hidden="true">ShareCut</span><span aria-hidden="true">ShareCut</span></button>
      {shot?.second && <strong className="pair-title">Together</strong>}
      {text !== undefined && <strong className="pair-title">Text</strong>}
      {text !== undefined && <button className="quiet" onClick={home}>Start over</button>}
      {shot && <button className="quiet" onClick={s.close}>{shot.document ? "New image" : "New screenshot"}</button>}
    </header>
  )
  const veil = dropping && <div className="veil" aria-hidden="true"><p>Drop it here</p></div>

  if (text !== undefined) return <>{header}<TextEditor initial={text} /></>

  if (!shot) return <>{header}<Landing onText={setText} onPair={s.openPair} onFile={openFile} onSample={s.openSample} busy={s.reading} progress={s.progress} error={s.error} />{veil}</>

  if (shot.document) return <>{header}<DocumentEditor shot={shot} />{veil}</>

  const waiting = !shown && !s.asking
  const rMood: Mood = s.asking ? 'busy' : !verdict ? 'idle' : verdict.satisfied ? 'good' : 'bad'
  const sMood: Mood = s.asking && !findings.length ? 'busy' : !shown ? 'idle' : findings.length ? 'good' : 'bad'
  const exposure = shown ? Math.min(1, findings.length / 5) : 0.5

  const links = s.answers?.findings.filter((f) => acrossImages(f, s.edit.regions)) ?? []
  const review = links[0] ?? s.answers?.findings[0]
  const visibleRisk = review && byId.get(review.clues[0]!)
  const selectedRows = new Set(s.edit.regions.filter((r) => s.edit.evidence.has(r.id)).map((r) => r.row))
  const selectedConflict = s.edit.regions.find((r) => selectedRows.has(r.row) && !s.covered.has(r.id) &&
    ['link', 'secret', 'phone', 'address', 'email', 'account', 'card', 'name', 'username', 'ip', 'tracking', 'order'].includes(r.kind))
  const check = s.check === 'failed' ? undefined : s.check
  const checked = check && !check.leaked.length && !check.lost.length && s.answers?.verdict.satisfied
  const picture = () => shot.second ? stackPictures(s.pages[0]!.output, s.pages[1]!.output) : s.pages[0]!.output
  const filename = shot.second ? 'sharecut-together.png' : 'sharecut.png'
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(picture()) })])
      setNote('Copied. Paste it anywhere.')
    } catch { setNote('This browser wouldn’t copy the picture. Use Save instead.') }
  }
  const save = async () => {
    const url = URL.createObjectURL(await toBlob(picture()))
    Object.assign(document.createElement('a'), { href: url, download: filename }).click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setNote('Saved as ' + filename + '.')
  }
  const share = async () => {
    const files = [new File([await toBlob(picture())], filename, { type: 'image/png' })]
    try { await navigator.share({ files }) } catch (e) { if ((e as Error).name !== 'AbortError') setNote('Sharing didn’t work here. Use Save instead.') }
  }
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] })

  const exportPicture = (action: () => Promise<void>) => {
    const issue = s.check === 'failed' ? 'The read-back failed.' : check?.leaked.length ? 'A covered value may still be visible.' :
      check?.lost.length ? 'Some evidence could not be read back.' : !s.answers ? 'The reviewers have not checked this copy.' :
      !check ? 'The read-back is still in progress.' : !s.answers.verdict.satisfied ? 'The Recipient could not confirm your point.' : ''
    if (s.reading || s.asking) return
    if (s.edit.keepOnly && !s.edit.evidence.size) {
      setNote('Select at least one line before exporting.')
      return
    }
    if (view !== undefined || selecting) {
      setSelecting(false)
      setView(undefined)
      setNote('Review the final copy before exporting.')
      return
    }
    if (issue || review || selectedConflict) {
      const message = [issue, ...(s.answers?.findings.map((f) => f.claim) ?? []), selectedConflict && 'Your selection includes private information.'].filter(Boolean).join(' ')
      if (!window.confirm(message + ' Export this copy anyway?')) return
    }
    void action().catch(() => setNote('Could not export this image. Try again.'))
  }
  const showCover = (id: string) => {
    setWhy(id)
    setPreview(undefined)
    explanation.current?.showModal()
    void s.evaluate(s.restored(id)).then(setPreview)
  }
  const reason = s.rounds.flatMap((r) => r.moves.filter((m) => m.id === why && m.action === 'cover').map((move) => ({
    move, clues: r.findings.find((f) => f.claim === move.why)?.clues ?? [],
  }))).at(-1)
  const whyRegion = why ? byId.get(why) : undefined
  const checkLine = s.reading ? 'Reading the second screenshot…' : s.asking ? 'Checking your copy…' : !s.answers ? (s.useGemini ? 'Review the visible words and ask Gemini.' : 'Choose what to show.') :
    s.check === 'failed' ? 'Read-back failed. Review the copy before sharing.' :
    !check ? 'Reading your copy back…' :
    check.leaked.length ? 'A covered value may still be visible elsewhere.' :
    check.lost.length ? 'Some evidence could not be read back.' :
    checked ? (shot.second ? 'Both screenshots checked. The evidence matches.' : 'Read back: the evidence matches.') : 'This copy may not prove your point yet.'

  return (
    <>
      {header}
      <main className={shot.second ? "work paired" : "work"} style={{ '--exposure': exposure } as CSSProperties}>
        <div className="night" aria-hidden="true" />

        <section className="brief" aria-label="Who it is for">
          <p className="sentence">
            <label>This is for <select id="audience" disabled={s.reading} value={s.audience} onChange={(e) => s.setAudience(e.target.value as Audience)}>
              {Object.entries(FOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>{' '}
            <label>to show <select id="claim" disabled={s.reading} value={s.claimId} onChange={(e) => s.setClaimId(e.target.value)}>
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
            {selectedConflict && !s.asking && !s.reading && <div className="asks"><button onClick={() => s.hidePrivate(selectedConflict.id)}>
              Hide {KIND_LABEL[selectedConflict.kind].toLowerCase()}<small>Your selection includes private information.</small>
            </button></div>}
            {verdict && !verdict.satisfied && view === undefined && !s.asking && !s.reading && verdict.needs.length > 0 && (
              <div className="asks">
                {verdict.needs.slice(0, 4).map((n) => byId.has(n.id) && (
                  <button key={n.id} onClick={() => showCover(n.id)}>Review {KIND_LABEL[byId.get(n.id)!.kind].toLowerCase()}<small>{n.why}</small></button>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="middle" aria-label={shot.second ? 'Both screenshots' : 'Your screenshot'}>
          <div className="pair-controls">
            {shot.second ? <button disabled={s.asking || s.reading} onClick={s.removeSecond}>Remove second screenshot</button> :
              <button disabled={s.asking || s.reading} onClick={() => secondFile.current?.click()}>
                {s.reading ? 'Reading second screenshot…' : '+ Add another screenshot'}
              </button>}
            <input ref={secondFile} type="file" accept="image/*" hidden aria-label="Add a second screenshot"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) void s.addSecond(file); e.target.value = '' }} />
          </div>
          {links.length > 0 && !s.asking && !s.reading && !selecting && view === undefined && <div className="link-alert">
            <strong>Connected clues</strong>
            {links.map((finding, index) => <button key={index} onClick={() => setLink(finding)}>
              {finding.claim} <b>Review link</b>
            </button>)}
          </div>}
          {s.rounds.length > 0 && (
            <nav className="tabs" aria-label="Steps">
              <button aria-pressed={view === -1} onClick={() => { setSelecting(false); setView(-1) }}>Original</button>
              {s.rounds.slice(0, -1).map((_, i) => (
                <button key={i} aria-pressed={view === i} onClick={() => { setSelecting(false); setView(i) }}>{i === 0 ? 'First pass' : `Round ${i + 1}`}</button>
              ))}
              <button aria-pressed={view === undefined} onClick={() => { setSelecting(false); setView(undefined) }}>{s.edited ? 'Your edit' : 'Final'}</button>
            </nav>
          )}
          <div className="selection-tools">
            <button aria-pressed={selecting} disabled={s.asking || s.reading} onClick={() => {
              setView(undefined); setDrawing(false); setSelecting(!selecting)
            }}>{selecting ? "Done selecting" : "Keep this visible"}</button>
            {(s.edit.keepOnly || s.edited) && <button disabled={s.asking || s.reading} onClick={() => {
              setSelecting(false); setView(undefined)
              s.resetSelection()
            }}>Reset selection</button>}
          </div>
          <div className={shot.second ? 'pair-pages' : 'single-page'}>
            {s.pages.map((page, index) => <div key={index} className="page">
              {shot.second && <h3>Screenshot {index + 1}</h3>}
              <Sheet keepOnly={!!s.edit.keepOnly && !selecting && view === undefined} selecting={selecting && view === undefined}
                image={s.edit.keepOnly && !selecting && view === undefined ? page.output : page.image}
                regions={page.regions} hidden={hidden} proof={proof} clues={clues}
                drawing={drawing && view === undefined} readOnly={view !== undefined || s.asking || s.reading}
                onToggle={(id) => selecting ? s.selectEvidence(id) : s.covered.has(id) ? showCover(id) : s.toggle(id)}
                onDraw={(box) => { s.drawCover(box, index === 0 ? 1 : 2); setDrawing(false) }} />
            </div>)}
          </div>
          <p className="caption">{selecting ? 'Select lines on the original. Only your selection goes into the copy.' : drawing ? 'Drag across anything you want to cover.' : view !== undefined ? 'You’re looking at an earlier step.' : 'Tap words to cover them. Tap a cover to see why.'}</p>
        </section>

        <section className="side stranger" aria-label="Stranger">
          <Stranger mood={sMood} look={drawing ? -1 : -0.6} />
          <div className="bubble" aria-live="polite">
            <h2>Stranger</h2>
            {s.asking && !shown && <p>Looking for a way in…</p>}
            {waiting && <p>{view === -1 ? 'If you sent this one, I’d have everything.' : 'Let’s see what you’ve left me.'}</p>}
            {shown && view !== -1 && !findings.length && <><p>I found no more clues.</p><p className="aside">Review the copy before you share it.</p></>}
            {findings.length > 0 && (
              <>
                <p>{view === undefined && !s.asking && !s.edited ? 'These details are still visible:' : 'Here’s what I can tell:'}</p>
                <ul onMouseLeave={() => setFocus(undefined)}>
                  {findings.slice(0, 6).map((f, i) => (
                    <li key={i}><button aria-pressed={focus === i} onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)} onClick={() => acrossImages(f, s.edit.regions) && view === undefined ? setLink(f) : setFocus(i)}>{f.claim}</button>
                      {view === undefined && !s.asking && !s.reading && (
                        <button className="cut" onClick={() => acrossImages(f, s.edit.regions) ? setLink(f) : s.toggle(f.clues[0]!)}>{acrossImages(f, s.edit.regions) ? "Review" : "Cover it"}</button>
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
            <label><input type="radio" disabled={s.reading || s.asking} name="engine" checked={!s.useGemini} onChange={() => s.setUseGemini(false)} /><span>Rules on this device</span></label>
            <label><input type="radio" name="engine" checked={s.useGemini} disabled={!s.gemini || s.reading || s.asking} onChange={() => s.setUseGemini(true)} /><span>Gemini</span></label>
            <p>{s.useGemini ? 'Sharper guesses. Gemini gets the words you leave visible, never the picture.' : s.gemini ? 'Nothing leaves this device. Gemini can spot subtler clues.' : 'Nothing leaves this device. Gemini isn’t set up on this server.'}</p>
            {s.useGemini && <button className="ask" disabled={s.reading || s.asking || !s.claim} onClick={() => consent.current?.showModal()}>{s.asking ? 'Checking…' : s.answers ? 'Ask again' : 'Ask Gemini'}</button>}
          </fieldset>
        </section>

        <footer className="bar">
          <div className="status">
            <p role="status" className={s.error || s.check === 'failed' || check?.leaked.length || check?.lost.length ? 'warn' : ''}>{s.error || note || checkLine}</p>
            {links.length > 0 && !s.asking && !s.reading && <button className="risk" onClick={() => setLink(links[0])}>Connected clues · Review</button>}
            {!links.length && (visibleRisk || selectedConflict) && !s.asking && <button className="risk" onClick={() => {
              setView(undefined)
              document.querySelector(selectedConflict ? '.recipient' : '.stranger')?.scrollIntoView({ block: 'start' })
            }}>{KIND_LABEL[(selectedConflict ?? visibleRisk)!.kind]} still visible · Review</button>}
          </div>
          <div>
            <button className="more" aria-expanded={tools} onClick={() => setTools(!tools)}>Tools</button>
            <div className={tools ? 'actions open' : 'actions'} onClick={() => setTools(false)}>
              <button onClick={s.stepBack} disabled={!s.canUndo || s.asking || s.reading}>Undo</button>
              <button aria-pressed={drawing} disabled={s.asking || s.reading} onClick={() => { setView(undefined); setSelecting(false); setDrawing(!drawing) }}>Draw<span className="long"> a cover</span></button>
              <button onClick={() => exportPicture(save)} disabled={s.asking || s.reading}>{shot.second ? "Save both" : "Save"}</button>
              {canShare && <button className="sharebtn" onClick={() => exportPicture(share)} disabled={s.asking || s.reading}>Share</button>}
            </div>
            <button className="primary" onClick={() => exportPicture(copy)} disabled={s.asking || s.reading}>{shot.second ? "Copy both" : "Copy picture"}</button>
          </div>
        </footer>
      </main>

      {link && s.answers && <TogetherReview finding={link} pages={s.pages} hidden={s.covered} verdict={s.answers.verdict}
        onClose={() => setLink(undefined)} onCover={(id) => { setLink(undefined); setView(undefined); setSelecting(false); s.applySuggestion(id, approved) }} />}
      <dialog ref={consent} aria-labelledby="consent-title">
        <h2 id="consent-title">Send these words to Gemini?</h2>
        <p>Only the visible words below, the audience, your claim and region labels go to Gemini. New words require another review. Google may retain requests for abuse monitoring.</p>
        <p className="brief-review">{FOR[approved.audience]} · {approved.claim}</p>
        <div className="words">
          {s.pages.map((_, index) => <div key={index} className="approval-page">
            {shot.second && <strong>Screenshot {index + 1}</strong>}
            {approved.items.filter((item) => sourceOf(item) === index + 1).map((i) =>
              i.text === null ? <i key={i.id}>{KIND_LABEL[i.kind]}</i> : <span key={i.id}>{i.text}</span>)}
          </div>)}
        </div>
        <form method="dialog">
          <button>Not now</button>
          <button className="primary" onClick={() => { setView(undefined); void s.start(s.edit, approved) }}>Send and check</button>
        </form>
      </dialog>
      <dialog ref={explanation} aria-labelledby="cover-title" onClose={() => setWhy(undefined)}>
        <h2 id="cover-title">Why this cover?</h2>
        {whyRegion && <>
          <p><strong>{KIND_LABEL[whyRegion.kind]}</strong> {reason?.move.why ?? (whyRegion.kind === 'manual' ? 'You drew this cover.' :
            s.edit.evidence.size ? 'Outside your selection.' : 'Covered for this audience or by your edit.')}</p>
          {reason && reason.clues.length > 1 && <p>Other clues involved: {reason.clues.filter((id) => id !== why).map((id) => byId.get(id)?.text).join(' · ')}</p>}
          <p><strong>Current copy</strong> {s.answers?.verdict.say ?? 'Awaiting review.'}</p>
          <div className="preview">
            <h3>Preview without this cover</h3>
            <p>{whyRegion.text || 'Your drawn cover would be removed.'}</p>
            {preview && <>
              <p>{preview.verdict.say}</p>
              {preview.findings.filter((f) => f.clues.includes(why!)).map((f, index) => <p key={index}>{f.claim}</p>)}
            </>}
            <small>Local preview. No words are sent to Gemini.</small>
          </div>
          <form method="dialog">
            <button>Keep covered</button>
            <button className="primary" disabled={!s.edit.hidden.has(whyRegion.id)} onClick={() => s.toggle(whyRegion.id)}>Uncover</button>
          </form>
        </>}
      </dialog>
      {veil}
    </>
  )
}
