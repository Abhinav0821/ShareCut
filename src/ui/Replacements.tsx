import { useEffect, useRef, useState } from 'react'
import type { Entity } from '../lib/text/entities.ts'
import type { Message } from '../lib/text/parse.ts'
import type { Plan, View } from '../lib/text/review.ts'

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Who and what was replaced, by what, and the words the rules were not sure about. */
export function Replacements({ view, plan, messages, maybe, focus, onChange, onHide }: {
  view: View; plan: Plan; messages: Message[]; maybe: string[]; focus?: string; onChange: (p: Plan) => void; onHide: (value: string) => void
}) {
  const [phrase, setPhrase] = useState('')
  const [miss, setMiss] = useState('')
  const everything = messages.map((m) => `${m.speaker ?? ''}\n${m.text}`).join('\n')
  const add = () => {
    const value = phrase.replace(/\s+/g, ' ').trim()
    if (value.length < 2) return setMiss('Type at least two characters.')
    if (!everything.replace(/\s+/g, ' ').toLowerCase().includes(value.toLowerCase())) return setMiss('Those words aren’t in the conversation.')
    setMiss(''); setPhrase(''); onHide(value)
  }
  /** A new name must not collide with anything a reader could confuse it with. */
  const problem = (e: Entity, label: string): string => {
    if (!label) return 'It needs a name.'
    if (view.entities.some((x) => x.id !== e.id && same(view.labels.get(x.id)!, label))) return 'Someone or something else already has that name.'
    if (view.entities.some((x) => x.values.some((v) => same(v, label)))) return 'That is one of the names being replaced.'
    if (new RegExp(`(?<![\\p{L}\\p{N}])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(everything)) return 'Those words are already in the conversation, so readers could mix them up.'
    return ''
  }
  return (
    <div className="talk names">
      {maybe.length > 0 && <section>
        <h3>Names or places? I wasn’t sure.</h3>
        <div className="chips">{maybe.map((w) => <button key={w} onClick={() => onHide(w)}>Replace {w}</button>)}</div>
      </section>}
      <section>
        <h3>Replaced everywhere</h3>
        {!view.entities.length && <p>I found no names or details. Add any I missed below.</p>}
        <ul>{view.entities.map((e) => <One key={e.id} entity={e} label={view.labels.get(e.id)!} hidden={view.hidden.has(e.id)} focus={focus === e.id} problem={problem}
          onLabel={(label) => { const labels = new Map(plan.labels); if (label === e.label) labels.delete(e.id); else labels.set(e.id, label); onChange({ ...plan, labels }) }}
          onToggle={() => onChange({ ...plan, shown: new Map(plan.shown).set(e.id, view.hidden.has(e.id)) })} />)}</ul>
      </section>
      <form onSubmit={(e) => { e.preventDefault(); add() }}>
        <h3><label htmlFor="phrase">Also replace</label></h3>
        <div><input id="phrase" value={phrase} maxLength={80} placeholder="a name, place or phrase" onChange={(e) => { setPhrase(e.target.value); setMiss('') }} /><button>Replace</button></div>
        {miss && <p className="miss" role="alert">{miss}</p>}
      </form>
      {messages.some((m) => m.time) && <label className="times"><input type="checkbox" checked={plan.times} onChange={(e) => onChange({ ...plan, times: e.target.checked })} /> Include the date and time of each message. The order is kept either way.</label>}
    </div>
  )
}

function One({ entity, label, hidden, focus, problem, onLabel, onToggle }: {
  entity: Entity; label: string; hidden: boolean; focus: boolean; problem: (e: Entity, label: string) => string; onLabel: (label: string) => void; onToggle: () => void
}) {
  const [text, setText] = useState(label)
  const [issue, setIssue] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { setText(label); setIssue('') }, [label])
  useEffect(() => { if (focus) input.current?.focus() }, [focus])
  const commit = () => {
    const next = text.replace(/\s+/g, ' ').trim()
    if (next === label) { setText(label); setIssue(''); return }
    const p = problem(entity, next)
    setIssue(p)
    if (!p) onLabel(next)
  }
  const fixed = entity.id.startsWith('either:')
  return (
    <li className={hidden ? '' : 'shown'}>
      <span>{entity.values.join(', ')}{fixed && <small>More than one person has this name.</small>}</span>
      {hidden ? fixed ? <b>{label}</b> : <input ref={input} value={text} maxLength={40} aria-label={`Replacement for ${entity.values[0]}`} aria-invalid={!!issue}
        onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(label); setIssue('') } }} /> : <b>stays readable</b>}
      <button aria-label={`${hidden ? 'Show' : 'Replace'} ${entity.values[0]}`} onClick={onToggle}>{hidden ? 'Show' : 'Replace'}</button>
      {issue && <p className="miss" role="alert">{issue}</p>}
    </li>
  )
}
