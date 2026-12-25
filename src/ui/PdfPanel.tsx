import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MAX_PAGES } from '../lib/pdf/open.ts'
import { coverage, pageRange, summary, type PdfReport } from '../lib/pdf/report.ts'
import { midway } from '../lib/fileset.ts'
import type { PdfQuestion } from './useShareCut.ts'

/** What the file says beyond its pages. Everything in here stays on the device. */
export function PdfFindings({ report, name = 'This file', open, onOpen, onClose }: {
  /** Says which file is meant when several are open. */
  name?: string; report: PdfReport; open: boolean; onOpen: () => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const groups = summary(report)
  const { about, links, scope: { first } } = report
  const { partial, clear, checked, notes } = coverage(report)
  useEffect(() => { if (open) dialog.current?.showModal(); else dialog.current?.close() }, [open])
  return (
    <>
      {groups.length > 0 ? (
        <div className="link-alert file-alert">
          <strong>{name} says more than it shows</strong>
          <button onClick={onOpen}>{groups.map((g) => g.title).slice(0, 3).join('. ')}{groups.length > 3 ? `, and ${groups.length - 3} more` : ''}. <b>See what’s inside</b></button>
          {partial && <p>{checked} {notes[0]}</p>}
        </div>
      ) : (
        <p className="file-clear">{clear} <button onClick={onOpen}>See what I checked</button></p>
      )}
      <dialog ref={dialog} className="inside" aria-labelledby="inside-title" onClose={onClose}>
        <h2 id="inside-title">Inside your PDF</h2>
        {(groups.length > 0 || about.length > 0 || links.length > 0) &&
          <p>Anyone who gets this file can read these. None of it goes into your ShareCut copy, and none of it is sent to Gemini.</p>}
        {groups.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            <p>{g.detail}</p>
            <ul>{g.leaks.slice(0, 12).map((l, i) => (
              <li key={i}>{l.image && <small>Page {first + l.image - 1}{l.by && `, by ${l.by}`}</small>}<q>{l.text}</q></li>
            ))}</ul>
            {g.leaks.length > 12 && <p>And {g.leaks.length - 12} more.</p>}
          </section>
        ))}
        {about.length > 0 && <section>
          <h3>About the file</h3>
          <dl>{about.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>}
        {links.length > 0 && <section>
          <h3>{links.length === 1 ? '1 link' : `${links.length} links`} behind the words</h3>
          <ul>{links.slice(0, 8).map((l) => <li key={l}><q>{l}</q></li>)}</ul>
          {links.length > 8 && <p>And {links.length - 8} more.</p>}
        </section>}
        <section>
          <h3>What I checked</h3>
          <p>{[checked, ...notes].join(' ')}</p>
        </section>
        <form method="dialog"><button className="primary">Got it</button></form>
      </dialog>
    </>
  )
}

/** Pages of the file, with a way to leave some of them out. */
export function PageStrip({ pages, current, marked, busy, onGo, onToggle, children }: {
  children: ReactNode
  pages: { number: number; name: string; short: string; out: boolean; skipped: boolean }[]; current: number
  /** Pages with something that needs a look. */
  marked: ReadonlySet<number>; busy: boolean; onGo: (n: number) => void; onToggle: (n: number) => void
}) {
  const page = pages[current - 1]!
  const tabs = useRef<HTMLDivElement>(null)
  // On a phone the tabs of a set scroll sideways. The open one stays in sight.
  useEffect(() => {
    const list = tabs.current, tab = list?.children[current - 1] as HTMLElement | undefined
    if (list && tab) list.scrollLeft = tab.offsetLeft - list.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2
  }, [current, pages.length])
  return (
    <nav className="page-strip" aria-label="Pages">
      {pages.length > 1 && <div ref={tabs}>{pages.map((p) => (
        <button key={p.number} aria-pressed={p.number === current} className={`${p.skipped ? 'skipped' : ''} ${marked.has(p.number) && !p.skipped ? 'marked' : ''}`}
          aria-label={`${p.name}${p.skipped ? ', left out' : ''}${marked.has(p.number) && !p.skipped ? ', has something to review' : ''}`} onClick={() => onGo(p.number)}>{p.short}</button>
      ))}</div>}
      {children}
      {pages.length > 1 && <button className="leave" disabled={busy || (page.skipped && !page.out)} onClick={() => onToggle(current)}>
        {page.out ? `Put ${midway(page.name)} back` : page.skipped ? 'Nothing selected here' : `Leave out ${midway(page.name)}`}</button>}
    </nav>
  )
}

/** Asks for a password, or where to start in a long file. */
export function PdfPrompt({ question, onAnswer, onCancel }: {
  question: PdfQuestion; onAnswer: (a: { password?: string; first?: number }) => void; onCancel: () => void
}) {
  const [password, setPassword] = useState('')
  const [first, setFirst] = useState('1')
  const pages = question.ask === 'pages' ? question.pages : 1
  const start = Math.min(pages, Math.max(1, Math.floor(Number(first)) || 1))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (question.ask === 'pages') onAnswer({ password: question.password, first: start })
    else if (password) onAnswer({ first: question.first, password })
  }
  return (
    <form className="pdf-ask" onSubmit={submit}>
      {question.ask === 'password' ? <>
        <label htmlFor="pdf-password">{question.wrong ? 'That password didn’t open it. Try again.' : 'This PDF has a password.'}</label>
        <input id="pdf-password" type="password" autoComplete="off" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        <p>It is used once, on this device. Your copy won’t have a password.</p>
      </> : <>
        <label htmlFor="pdf-first">This PDF has {pages} pages. ShareCut checks {MAX_PAGES} at a time. Which page should it start on?</label>
        <input id="pdf-first" type="number" inputMode="numeric" min={1} max={pages} autoFocus value={first} onChange={(e) => setFirst(e.target.value)} />
        <p>That covers {pageRange(start, Math.min(pages, start + MAX_PAGES - 1))}. The copy will have only those pages.</p>
      </>}
      <div>
        <button type="button" className="quiet" onClick={onCancel}>Cancel</button>
        <button className="choose" disabled={question.ask === 'password' && !password}>Open</button>
      </div>
    </form>
  )
}
