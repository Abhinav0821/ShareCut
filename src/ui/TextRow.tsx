import { useMemo, useState } from 'react'
import { compare, type Change } from '../lib/text/meaning.ts'
import type { Entity, Segment } from '../lib/text/entities.ts'
import type { Row, View } from '../lib/text/review.ts'

function Changes({ changes }: { changes: Change[] }) {
  return <ul className="changes">{changes.map((c, i) => (
    <li key={i}>
      <p className="swap">{c.was && <s>{c.was}</s>} {c.now ? <ins>{c.now}</ins> : <em>removed</em>}</p>
      {c.why.map((w) => <p key={w}>{w}</p>)}
    </li>
  ))}</ul>
}

/** One message: the original on the left, the version to share on the right, and anything that needs a decision below. */
export function TextRow({ row, view, labels, flags, exposed, cited, editing, accepted, onEntity, onEdit, onSave, onRestore, onAccept, onLock, onOut, onHide, onFine }: {
  row: Row; view: View; labels: string[]; flags: Change[]; exposed: { entity: Entity; value: string }[]; cited: boolean; editing: boolean; accepted: boolean
  onEntity: (id: string) => void; onEdit: (on: boolean) => void; onSave: (text: string) => void; onRestore: () => void; onAccept: () => void
  onLock: (lock?: 'exact' | 'covered') => void; onOut: () => void; onHide: (value: string, as?: string) => void; onFine: (value: string) => void
}) {
  const same = !row.edited && row.speaker === row.message.speaker && row.after === row.message.text
  const words = (segments: Segment[], copy: boolean) => segments.map((s, i) => {
    if (!s.e || !view.hidden.has(s.e)) return <span key={i}>{s.t}</span>
    return copy ? <button key={i} className="token" title={`Stands for ${s.t}`} onClick={() => onEntity(s.e!)}>{view.labels.get(s.e)}</button> : <mark key={i}>{s.t}</mark>
  })
  const who = row.lock === 'exact' ? 'Locked, word for word' : row.lock ? 'Locked wording, details replaced' : ''
  const name = row.speaker ?? 'this line'
  return (
    <li id={`row-${row.id}`} className={`row${cited ? ' cited' : ''}${row.out ? ' out' : ''}${flags.length ? ' flagged' : ''}${same ? ' same' : ''}`}>
      <div className="cell source">
        <p className="speaker">{row.message.speaker}{row.message.time && <small> {row.message.time}</small>}</p>
        <p className="said">{words(row.original, false)}</p>
      </div>
      <div className={`cell target${row.lock ? ' locked' : ''}`}>
        {row.out ? <p className="gone">Left out. The copy marks the gap.</p> : <>
          <p className="speaker">{row.speaker}{who && <small> {who}</small>}</p>
          {editing ? <Edit row={row} labels={labels} onSave={onSave} onCancel={() => onEdit(false)} /> : <p>{words(row.copy, true)}</p>}
        </>}
      </div>

      {!editing && !row.out && flags.length > 0 && <div className="flag" role="group" aria-label="Change of meaning">
        <strong>This may not mean the same.</strong>
        <Changes changes={flags} />
        <div><button onClick={onRestore}>Restore the wording</button><button onClick={onAccept}>Keep my edit</button></div>
      </div>}
      {!editing && row.edited && !row.out && !flags.length && <p className="reworded">{accepted && row.changes.length ? 'You kept this change of meaning.' : 'Reworded. I found no change in certainty, denial, numbers, time or who.'}</p>}
      {!row.out && exposed.map((x) => <div key={x.value} className="flag mild">
        <p>{row.lock === 'exact' ? 'This quote still says ' : 'This could still name them: '}<b>{x.value}</b></p>
        <div>
          <button onClick={() => (row.lock === 'exact' ? onLock('covered') : onHide(x.value, x.entity.id))}>{row.lock === 'exact' ? 'Replace details, keep the wording' : `Replace with ${view.labels.get(x.entity.id)}`}</button>
          <button onClick={() => onFine(x.value)}>Leave it</button>
        </div>
      </div>)}

      {!editing && <div className="row-tools">
        {!row.out && <button aria-pressed={!!row.lock} aria-label={`${row.lock ? 'Unlock' : 'Lock'} the words of ${name}`} onClick={() => onLock(row.lock ? undefined : 'exact')}>{row.lock ? 'Unlock' : 'Lock words'}</button>}
        {!row.out && !row.lock && <button aria-label={`Edit the words of ${name}`} onClick={() => onEdit(true)}>Edit</button>}
        <button aria-label={row.out ? 'Put this message back' : `Leave out this message from ${name}`} onClick={onOut}>{row.out ? 'Put it back' : 'Leave out'}</button>
      </div>}
    </li>
  )
}

function Edit({ row, labels, onSave, onCancel }: { row: Row; labels: string[]; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(row.after)
  const changes = useMemo(() => compare(row.before, text.trim(), labels).filter((c) => c.why.length), [row.before, text, labels])
  return (
    <form className="edit" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSave(text.trim()) }}>
      <textarea autoFocus value={text} maxLength={20_000} aria-label="Your wording" rows={Math.min(10, Math.max(3, Math.ceil(text.length / 34)))} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form!.requestSubmit() }} />
      <div aria-live="polite">{!text.trim() ? <p>To drop the whole message, cancel and choose Leave out.</p> : changes.length > 0 && <><strong>This changes the meaning.</strong><Changes changes={changes} /></>}</div>
      <div><button type="button" onClick={onCancel}>Cancel</button><button className="primary" disabled={!text.trim()}>Save edit</button></div>
    </form>
  )
}
