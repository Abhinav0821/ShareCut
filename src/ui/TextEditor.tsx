import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { TextAudience, TextFinding } from '../../shared/types.ts'
import { geminiAvailable, RefereeError } from '../lib/engine.ts'
import { unsure } from '../lib/text/entities.ts'
import { MAX_CHARS, MAX_MESSAGES, parse, type Message } from '../lib/text/parse.ts'
import { askGemini, type TextReview } from '../lib/text/remote.ts'
import { NEW_PLAN, TEXT_CLAIMS, build, deviceRecipient, deviceStranger, finalText, findingKey, openChanges, toTextDraft, typed, worth, type Plan } from '../lib/text/review.ts'
import { TEXT_SAMPLE } from '../lib/text/sample.ts'
import { Recipient, Stranger, type Mood } from './Faces.tsx'
import { Replacements } from './Replacements.tsx'
import { TextRow } from './TextRow.tsx'

const FOR: Record<TextAudience, string> = { public: 'a public forum', ai: 'an AI assistant', work: 'someone at work', support: 'official support', friends: 'my friends' }
const OWN = 'own'

/** Checks a paste before the editor opens, so a problem is explained instead of cutting the text short. */
function problemWith(text: string): string {
  if (!text.trim()) return 'Paste a conversation first.'
  if (text.length > MAX_CHARS) return `That is ${text.length.toLocaleString('en')} characters. Paste the part you need, up to ${MAX_CHARS.toLocaleString('en')}.`
  const n = parse(text).length
  return n > MAX_MESSAGES ? `That is ${n} messages. Paste the part you need, up to ${MAX_MESSAGES}.` : n ? '' : 'I couldn’t find any words in that.'
}

export function TextEditor({ initial }: { initial: string }) {
  const [source, setSource] = useState(() => (problemWith(initial) ? '' : initial))
  if (source) return <Editor messages={parse(source)} key={source} />
  return <Start initial={initial} onOpen={setSource} />
}

function Start({ initial, onOpen }: { initial: string; onOpen: (text: string) => void }) {
  const [text, setText] = useState(initial)
  const [error, setError] = useState(() => (initial ? problemWith(initial) : ''))
  const file = useRef<HTMLInputElement>(null)
  const go = (value: string) => { const issue = problemWith(value); if (issue) { setText(value); setError(issue) } else onOpen(value) }
  const read = (f: File | undefined) => {
    if (!f) return
    if (f.type && !f.type.startsWith('text/')) return setError('That isn’t a text file. Export the chat as .txt, or paste it here.')
    void f.text().then(go).catch(() => setError('This file couldn’t be read. Try pasting the text.'))
  }
  return (
    <main className="text-start" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={(e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); read(f) } }}>
      <h1>Paste a conversation.</h1>
      <p>Get a copy that keeps who said what, the order and the exact words that matter, with the people in it replaced.</p>
      <textarea id="conversation" autoFocus value={text} spellCheck={false} aria-label="Conversation" aria-describedby="text-help"
        placeholder={'Maya: I might be able to approve it.\nDaniel: Great, thanks!'} onChange={(e) => { setText(e.target.value); setError('') }} />
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="text-actions">
        <button className="primary" onClick={() => go(text)}>Make a safe copy</button>
        <button onClick={() => onOpen(TEXT_SAMPLE)}>Try a sample</button>
        <button onClick={() => file.current?.click()}>Open a .txt export</button>
        <input ref={file} type="file" accept=".txt,text/plain" hidden aria-label="Choose a text file" onChange={(e) => { read(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      <p id="text-help" className="fineprint">Your text stays on this device unless you ask Gemini. Works with WhatsApp, Slack, Teams, Discord and plain “Name: message” chats in English.</p>
    </main>
  )
}

function Editor({ messages }: { messages: Message[] }) {
  const [fixed] = useState(messages)
  const [plan, setPlan] = useState<Plan>(NEW_PLAN)
  const [undo, setUndo] = useState<Plan[]>([])
  const [audience, setAudience] = useState<TextAudience>('public')
  const [claimId, setClaimId] = useState<string>(() => (fixed.some((m) => m.speaker) ? 'who' : 'order'))
  const [own, setOwn] = useState('')
  const [tab, setTab] = useState<'messages' | 'names' | 'final'>('messages')
  const [editing, setEditing] = useState<string>()
  const [cited, setCited] = useState<string>()
  const [focusEntity, setFocusEntity] = useState<string>()
  const [picked, setPicked] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [tools, setTools] = useState(false)
  const [gemini, setGemini] = useState(false)
  const [useGemini, setUseGemini] = useState(false)
  const [asking, setAsking] = useState(false)
  const [review, setReview] = useState<TextReview & { key: string }>()
  const approved = useRef('')
  const recheck = useRef('')
  const run = useRef<AbortController>(undefined)
  const consent = useRef<HTMLDialogElement>(null)
  const before = useRef<HTMLDialogElement>(null)
  const exporting = useRef<() => Promise<void>>(async () => {})

  useEffect(() => { void geminiAvailable().then(setGemini); return () => run.current?.abort() }, [])

  const claim = claimId === OWN ? own.trim() : TEXT_CLAIMS.find((c) => c.id === claimId)!.label
  const view = useMemo(() => build(fixed, plan, audience), [fixed, plan, audience])
  const labels = useMemo(() => [...view.labels.values()], [view])
  const maybe = useMemo(() => unsure(view.rows.filter((r) => !r.out).map((r) => r.copy)), [view])
  const draft = useMemo(() => toTextDraft(view, audience, claim), [view, audience, claim])
  const key = useMemo(() => JSON.stringify(draft), [draft])
  const answered = useGemini && review?.key === key ? review : undefined

  const change = useCallback((next: Plan) => {
    setUndo((u) => [...u.slice(-49), plan])
    setPlan(next); setNote(''); setCited(undefined)
  }, [plan])
  const stepBack = useCallback(() => {
    const last = undo.at(-1)
    if (!last) return
    setUndo((u) => u.slice(0, -1)); setPlan(last); setEditing(undefined); setNote('')
  }, [undo])

  const findings = useMemo(() => {
    const local = deviceStranger(view, audience)
    const all = answered ? [...worth(answered.findings, audience), ...local.filter((f) => !answered.findings.some((g) => (g.category === f.category || f.category === 'identity') && g.clues.some((c) => f.clues.some((d) => d.id === c.id))))] : local
    return all.filter((f) => !plan.fine.has(findingKey(f)))
  }, [view, audience, answered, plan.fine])
  const flags = useMemo(() => new Map(view.rows.map((r) => [r.id, openChanges(r, plan, answered?.verdict.changes)])), [view, plan, answered])
  const flagged = view.rows.filter((r) => flags.get(r.id)!.length)
  const exposed = view.rows.flatMap((r) => (r.out ? [] : r.exposed.filter((x) => !plan.fine.has(`exposed|${r.id}|${x.value}`)).map((x) => ({ row: r, ...x }))))
  const device = useMemo(() => (claim ? deviceRecipient(view, plan, claim) : undefined), [view, plan, claim])
  // A change of meaning on this device always outranks a satisfied answer from elsewhere.
  const verdict = answered && !(device && !device.satisfied && view.rows.some((r) => openChanges(r, plan).length)) ? answered.verdict : device
  const output = useMemo(() => finalText(view.rows, plan.times), [view, plan.times])

  const ask = useCallback(async (d: typeof draft) => {
    run.current?.abort()
    const ctl = new AbortController()
    run.current = ctl
    setAsking(true); setError('')
    try {
      const answer = await askGemini(d, approved.current, ctl.signal)
      if (!ctl.signal.aborted) setReview({ ...answer, key: JSON.stringify(d) })
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof RefereeError ? e.message : 'Gemini’s check stopped. The rules on this device still work.')
    }
    if (run.current === ctl) setAsking(false)
  }, [])
  // An answer about earlier words is no use, so the question is dropped as soon as they change.
  useEffect(() => {
    const agreed = recheck.current === key
    recheck.current = ''
    if (agreed) consent.current?.showModal()
    run.current?.abort(); setAsking(false); setError('')
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const reword = (f: TextFinding) => {
    const edits = new Map(plan.edits)
    let changed = false
    for (const id of new Set(f.clues.map((c) => c.id))) {
      const row = view.rows.find((r) => r.id === id)
      if (!row || row.lock || row.out) continue
      let text = row.after
      for (const c of f.clues) if (c.id === id && c.instead) text = text.split(c.quote).join(c.instead)
      if (text !== row.after) { edits.set(id, typed(text, view)); changed = true }
    }
    if (!changed) { setNote('That wording is no longer in the copy.'); return }
    const next = { ...plan, edits }
    if (answered) {
      const d = toTextDraft(build(fixed, next, audience), audience, claim)
      recheck.current = JSON.stringify(d)
    }
    change(next)
    setTab('messages')
  }

  const goTo = (id: string) => {
    setTab('messages'); setCited(id)
    requestAnimationFrame(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
  }
  const hide = (value: string, as?: string) => {
    const shown = new Map(plan.shown)
    if (as) shown.set(as, false)
    change({ ...plan, shown, extra: [...plan.extra, { value, ...(as && { as }) }] })
    getSelection()?.removeAllRanges(); setPicked('')
  }

  useEffect(() => {
    const selected = () => {
      const s = getSelection(), t = s?.toString().replace(/\s+/g, ' ').trim() ?? ''
      const inside = (n: Node | null | undefined) => (n instanceof Element ? n : n?.parentElement)?.closest('.said')
      setPicked(s && t.length >= 2 && t.length <= 80 && !s.isCollapsed && inside(s.anchorNode) && inside(s.anchorNode) === inside(s.focusNode) ? t : '')
    }
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === 'z') { e.preventDefault(); stepBack() }
    }
    document.addEventListener('selectionchange', selected); addEventListener('keydown', keys)
    return () => { document.removeEventListener('selectionchange', selected); removeEventListener('keydown', keys) }
  }, [stepBack])

  const issues = [
    ...flagged.map((r) => `${r.speaker ?? 'A line'}: “${r.after.length > 70 ? `${r.after.slice(0, 68)}…` : r.after}” may not mean what it did.`),
    ...exposed.map((x) => `“${x.value}” can still be read${x.row.lock === 'exact' ? ' in a locked quote' : ''}.`),
    ...findings.slice(0, 4).map((f) => f.claim),
    ...(findings.length > 4 ? [`And ${findings.length - 4} more clues.`] : []),
    ...(!claim ? ['You haven’t said what this should show.'] : verdict && !verdict.satisfied && !flagged.length ? [verdict.say] : []),
    ...(maybe.length ? [`Possible names left as they are: ${maybe.slice(0, 5).join(', ')}${maybe.length > 5 ? '…' : ''}.`] : []),
  ]
  const empty = view.rows.every((r) => r.out)
  const send = (action: () => Promise<void>) => {
    if (editing) { setTab('messages'); setNote('Save or cancel your edit first.'); return }
    exporting.current = action
    if (issues.length) before.current?.showModal()
    else void action()
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(output); setNote('Copied. Paste it anywhere.') } catch { setTab('final'); setNote('This browser wouldn’t copy it. Select the final text instead.') }
  }
  const save = async () => {
    const url = URL.createObjectURL(new Blob([output], { type: 'text/plain;charset=utf-8' }))
    Object.assign(document.createElement('a'), { href: url, download: 'sharecut.txt' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setNote('Saved as sharecut.txt.')
  }
  const share = async () => {
    try { await navigator.share({ text: output }) } catch (e) { if ((e as Error).name !== 'AbortError') setNote('Sharing didn’t work here. Use Copy instead.') }
  }

  const rMood: Mood = asking ? 'busy' : !verdict ? 'idle' : verdict.satisfied ? 'good' : 'bad'
  const sMood: Mood = asking ? 'busy' : findings.length ? 'good' : 'bad'
  const status = asking ? 'Gemini is reading your copy…' : flagged.length ? `${flagged.length === 1 ? 'One edit changes' : `${flagged.length} edits change`} the meaning.` :
    exposed.length ? 'A replaced name can still be read.' : useGemini && !answered ? 'Checked on this device. Ask Gemini for a closer look.' : issues.length ? 'Look at the clues before you share.' : 'Local checks finished. Review the copy for missed details.'

  return (
    <>
      <main className="work texting" style={{ '--exposure': Math.min(1, findings.length / 5) } as CSSProperties}>
        <div className="night" aria-hidden="true" />
        <section className="brief" aria-label="Who it is for">
          <p className="sentence">
            <label>This is for <select id="text-audience" value={audience} onChange={(e) => setAudience(e.target.value as TextAudience)}>
              {Object.entries(FOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>{' '}
            <label>to show <select id="text-claim" value={claimId} onChange={(e) => setClaimId(e.target.value)}>
              {TEXT_CLAIMS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              <option value={OWN}>something else</option>
            </select></label>
          </p>
          {claimId === OWN && <input className="own" value={own} maxLength={200} autoFocus placeholder="the refund was never approved" aria-label="What the conversation should show" onChange={(e) => setOwn(e.target.value)} />}
        </section>

        <section className="side recipient" aria-label="Recipient">
          <Recipient mood={rMood} />
          <div className="bubble" aria-live="polite">
            <h2>Recipient</h2>
            <p>{verdict?.say ?? 'Tell me what it should show.'}</p>
            {flagged.length > 0 && <div className="asks"><button onClick={() => goTo(flagged[0]!.id)}>Review the change<small>{flags.get(flagged[0]!.id)![0]!.why[0]}</small></button></div>}
          </div>
        </section>

        <section className="middle" aria-label="Conversation">
          <nav className="tabs" aria-label="Views">
            <button aria-pressed={tab === 'messages'} onClick={() => setTab('messages')}>Side by side</button>
            <button aria-pressed={tab === 'names'} onClick={() => { setFocusEntity(undefined); setTab('names') }}>Replaced ({view.hidden.size})</button>
            <button aria-pressed={tab === 'final'} onClick={() => setTab('final')}>Final text</button>
          </nav>
          {tab === 'messages' && <div className="talk">
            <div className="talk-head" aria-hidden="true"><span>Original</span><span>Your copy</span></div>
            <ul>
              {view.rows.map((row) => <TextRow key={row.id} row={row} view={view} labels={labels} flags={flags.get(row.id)!} cited={cited === row.id} editing={editing === row.id} accepted={plan.accepted.get(row.id) === row.after}
                exposed={exposed.filter((x) => x.row.id === row.id)}
                onEntity={(id) => { setFocusEntity(id); setTab('names') }}
                onEdit={(on) => setEditing(on ? row.id : undefined)}
                onSave={(text) => {
                  const edits = new Map(plan.edits)
                  if (text === row.before) edits.delete(row.id)
                  else edits.set(row.id, typed(text, view))
                  setEditing(undefined); change({ ...plan, edits })
                }}
                onRestore={() => { const edits = new Map(plan.edits); edits.delete(row.id); change({ ...plan, edits }) }}
                onAccept={() => change({ ...plan, accepted: new Map(plan.accepted).set(row.id, row.after) })}
                onLock={(lock) => {
                  const locks = new Map(plan.locks), edits = new Map(plan.edits)
                  if (lock) { locks.set(row.id, lock); edits.delete(row.id) } else locks.delete(row.id)
                  setEditing(undefined); change({ ...plan, locks, edits })
                }}
                onOut={() => { const out = new Set(plan.out); if (!out.delete(row.id)) out.add(row.id); setEditing(undefined); change({ ...plan, out }) }}
                onHide={hide} onFine={(value) => change({ ...plan, fine: new Set([...plan.fine, `exposed|${row.id}|${value}`]) })} />)}
            </ul>
          </div>}
          {tab === 'names' && <Replacements view={view} plan={plan} messages={fixed} maybe={maybe} focus={focusEntity} onChange={change} onHide={hide} />}
          {tab === 'final' && <pre className="final" tabIndex={0} aria-label="Final text">{empty ? 'Every message is left out.' : output}</pre>}
          <div className="caption">
            {picked ? <button className="pick" onPointerDown={(e) => e.preventDefault()} onClick={() => hide(picked)}>Replace “{picked.length > 32 ? `${picked.slice(0, 30)}…` : picked}” everywhere</button>
              : tab === 'messages' ? 'Select any words in the original to replace them everywhere.' : tab === 'names' ? 'The same person gets the same name all the way through.' : 'This is exactly what gets copied.'}
          </div>
        </section>

        <section className="side stranger" aria-label="Stranger">
          <Stranger mood={sMood} look={-0.6} />
          <div className="bubble" aria-live="polite">
            <h2>Stranger</h2>
            {!findings.length && <><p>I found no more clues.</p><p className="aside">Read the copy once before you share it.</p></>}
            {findings.length > 0 && <>
              <p>These words still give something away:</p>
              <ul>
                {findings.slice(0, 6).map((f) => {
                  const better = f.clues.filter((c) => c.instead && view.rows.some((r) => r.id === c.id && !r.lock))
                  return <li key={findingKey(f)} className="text-finding">
                    <button onClick={() => goTo(f.clues[0]!.id)}>{f.claim}</button>
                    {better.map((c, i) => <p key={i} className="swap"><s>{c.quote}</s> {c.instead}</p>)}
                    <div>
                      {better.length > 0 ? <button className="cut" disabled={asking || editing !== undefined} onClick={() => reword(f)}>Use this wording</button>
                        : <button className="cut" onClick={() => { goTo(f.clues[0]!.id); if (!view.rows.find((r) => r.id === f.clues[0]!.id)?.lock) setEditing(f.clues[0]!.id) }}>Reword it</button>}
                      <button className="cut" onClick={() => change({ ...plan, fine: new Set([...plan.fine, findingKey(f)]) })}>Fine to share</button>
                    </div>
                  </li>
                })}
              </ul>
              {findings.length > 6 && <p className="aside">And {findings.length - 6} more.</p>}
            </>}
          </div>
          <fieldset className="engine">
            <legend>Who’s checking</legend>
            <label><input type="radio" name="text-engine" checked={!useGemini} disabled={asking} onChange={() => setUseGemini(false)} /><span>Rules on this device</span></label>
            <label><input type="radio" name="text-engine" checked={useGemini} disabled={!gemini || asking} onChange={() => setUseGemini(true)} /><span>Gemini</span></label>
            <p>{useGemini ? 'Finds subtler clues and suggests safer wording. Gemini gets the copy with names replaced, after you review it.' : gemini ? 'Nothing leaves this device. Gemini can spot subtler clues.' : 'Nothing leaves this device. Gemini isn’t set up on this server.'}</p>
            {useGemini && <button className="ask" disabled={asking || !claim || empty || editing !== undefined} onClick={() => {
              if (approved.current === key) void ask(draft)
              else consent.current?.showModal()
            }}>{asking ? 'Checking…' : review ? 'Ask again' : 'Ask Gemini'}</button>}
          </fieldset>
        </section>

        <footer className="bar">
          <div className="status">
            <p role="status" className={error || flagged.length || exposed.length ? 'warn' : ''}>{error || note || status}</p>
          </div>
          <div>
            <button className="more" aria-expanded={tools} onClick={() => setTools(!tools)}>Tools</button>
            <div className={tools ? 'actions open' : 'actions'} onClick={() => setTools(false)}>
              <button onClick={stepBack} disabled={!undo.length || editing !== undefined}>Undo</button>
              <button onClick={() => send(save)} disabled={empty}>Save</button>
              {typeof navigator.share === 'function' && <button onClick={() => send(share)} disabled={empty}>Share</button>}
            </div>
            <button className="primary" onClick={() => send(copy)} disabled={empty}>Copy text</button>
          </div>
        </footer>
      </main>

      <dialog ref={before} aria-labelledby="before-title">
        <h2 id="before-title">Before you share this</h2>
        <ul className="issues">{issues.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <form method="dialog">
          <button autoFocus>Go back</button>
          <button className="primary" onClick={() => void exporting.current()}>Continue anyway</button>
        </form>
      </dialog>
      <dialog ref={consent} aria-labelledby="text-consent">
        <h2 id="text-consent">Send this text to Gemini?</h2>
        <p>Exactly this goes to Gemini, along with who it is for and your point. Known names are replaced here, even in locked quotes. Review the preview for missed details. Google may retain requests for abuse monitoring.</p>
        <p className="brief-review">{FOR[draft.audience]} · {draft.claim}</p>
        <div className="words outgoing">
          {draft.messages.map((m) => <div key={m.id}>
            <p>{m.speaker && <b>{m.speaker}: </b>}{m.text}</p>
            {m.was !== undefined && <p className="earlier">Wording before your edit: {m.was}</p>}
          </div>)}
        </div>
        <form method="dialog">
          <button>Not now</button>
          <button className="primary" onClick={() => { approved.current = key; void ask(draft) }}>Send and check</button>
        </form>
      </dialog>
    </>
  )
}
