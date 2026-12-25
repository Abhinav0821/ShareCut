import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Audience, Finding } from '../../shared/types.ts'
import { CLAIMS, leftOut } from '../lib/claims.ts'
import { KIND_LABEL, toDraft, type Region } from '../lib/model.ts'
import { pad, renderShared, stackPictures, toBlob, toJpeg } from '../lib/render.ts'
import { Recipient, Stranger, type Mood } from './Faces.tsx'
import { DocumentEditor } from './DocumentEditor.tsx'
import { Landing } from './Landing.tsx'
import { Sheet } from './Sheet.tsx'
import { ASK, DoubtReview } from './DoubtReview.tsx'
import { TogetherReview } from './TogetherReview.tsx'
import { acrossImages, sourceOf } from '../lib/together.ts'
import { MAX_PAGES, copyIsClean } from '../lib/pdf/open.ts'
import { writePictures, type FlatPage } from '../lib/pdf/file.ts'
import { pageRange } from '../lib/pdf/report.ts'
import { PageStrip, PdfFindings, PdfPrompt } from './PdfPanel.tsx'
import { chatText } from '../lib/chat.ts'
import { fileLabel, fileNumbers, isChat, saveName, startOf } from '../lib/fileset.ts'
import { AddFiles, SaveFiles, type Ready } from './SetPanel.tsx'
import { sameWallpaper } from '../lib/wallpaper.ts'
import { takeShared } from '../lib/shared.ts'
import { TextEditor } from './TextEditor.tsx'
import { OWN_WORDS, useShareCut } from './useShareCut.ts'

const FOR: Record<Audience, string> = { support: 'official support', office: 'a landlord or bank', friends: 'my friends', work: 'someone at work', public: 'everyone online' }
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
  const [link, setLink] = useState<Finding>()
  const [doubt, setDoubt] = useState<Region>()
  /** Details that the second reading noticed and the user is happy to show. */
  const [fine, setFine] = useState<ReadonlySet<string>>(NONE)
  const consent = useRef<HTMLDialogElement>(null)
  const explanation = useRef<HTMLDialogElement>(null)
  const [why, setWhy] = useState<string>()
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof s.evaluate>>>()
  const [selecting, setSelecting] = useState(false)
  const [tools, setTools] = useState(false)
  const pdf = shot?.pdf
  const files = shot?.files
  /** Shown one page at a time: a PDF, or a mixed set. */
  const paged = !!(pdf ?? files)
  const paired = !!shot && !paged && shot.images.length > 1
  /** The page on screen, when a PDF or a set is open. */
  const [current, setCurrent] = useState(1)
  /** Which PDF's findings are open. */
  const [inside, setInside] = useState<number>()
  const [ready, setReady] = useState<Ready[]>()
  const [saving, setSaving] = useState(false)
  const approved = toDraft(s.regions, s.covered, s.audience, s.claim, s.edit.evidence, !!pdf, files && fileNumbers(files))

  /** Two pictures stay side by side. Any other mix becomes a set. */
  const openFiles = (files: Blob[]) => {
    if (files.length === 1) {
      if (isChat(files[0]!)) void files[0]!.text().then(setText)
      else void openFile(files[0]!)
    } else if (files.length === 2 && files.every((f) => f.type.startsWith('image/'))) s.openPair(files)
    else if (files.length) void s.openSet(files)
  }
  const addFiles = (files: Blob[]) => {
    if (shot && !paged && shot.images.length === 1 && files.length === 1 && files[0]!.type.startsWith('image/')) void s.addSecond(files[0]!)
    else void s.addFiles(files)
  }

  useEffect(() => {
    void takeShared().then(async (files) => {
      if (!files) return
      if (!files.length) s.setError('That didn’t arrive. Open ShareCut and choose the file here.')
      else openFiles(files)
    }).catch((e) => s.setError(e instanceof Error && e.message.startsWith('Choose up to 10') ? e.message : 'That didn’t arrive. Open ShareCut and choose the file here.'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const receive = (files: Blob[]) => {
      if (document.querySelector('dialog[open]') || s.reading || s.asking || !files.length) return
      if (shot?.document) void openFile(files[0]!, true)
      else if (shot) addFiles(files)
      else openFiles(files)
    }
    const paste = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return
      const files = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/') || x.type === 'application/pdf' || isChat(x))
      if (text !== undefined) return
      if (files.length) { e.preventDefault(); receive(files); return }
      const words = e.clipboardData?.getData('text/plain') ?? ''
      if (s.reading || !words.trim() || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (!shot) { e.preventDefault(); setText(words) }
      else if (!shot.document && /\S\s*\n\s*\S/.test(words)) { e.preventDefault(); receive([new Blob([words], { type: 'text/plain' })]) }
    }
    const over = (e: DragEvent) => { if (text !== undefined) return; e.preventDefault(); setDropping(true) }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDropping(false) }
    const drop = (e: DragEvent) => {
      if (text !== undefined) return
      e.preventDefault(); setDropping(false)
      receive([...(e.dataTransfer?.files ?? [])])
    }
    addEventListener('paste', paste); addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
    return () => { removeEventListener('paste', paste); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) }
  }, [text, openFile, shot, s.reading, s.asking, s.addSecond, s.addFiles])
  const before = useRef(shot)
  useEffect(() => {
    // After adding a file, turn to it.
    const old = before.current
    const grown = old && shot && old.images[0] === shot.images[0] && shot.images.length > old.images.length
    setCurrent(grown ? old.images.length + 1 : 1); setInside(undefined); setSaving(false); setReady(undefined); setFine(NONE)
    before.current = shot
  }, [shot])
  useEffect(() => { setDrawing(false); setSelecting(false); setTools(false); setNote(''); setView(undefined); setFocus(undefined) }, [shot, s.claim, s.audience, s.useGemini])
  useEffect(() => { setNote(''); setFocus(undefined); setPreview(undefined); setWhy(undefined); setLink(undefined); setDoubt(undefined) }, [s.edit])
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

  const turnToPage = (page: number) => { if (paged) setCurrent(page) }
  /** Turns to the page that a region is on. */
  const turnTo = (id?: string) => { const at = id && paged && byId.get(id); if (at) setCurrent(sourceOf(at)) }

  const home = () => { setText(undefined); s.close() }
  const header = (
    <header>
      <button className="logo" onClick={home} aria-label="ShareCut, start over"><span aria-hidden="true">ShareCut</span><span aria-hidden="true">ShareCut</span></button>
      {paired && <strong className="pair-title">Together</strong>}
      {pdf && <strong className="pair-title">PDF</strong>}
      {files && <strong className="pair-title">{files.length} files</strong>}
      {text !== undefined && <strong className="pair-title">Text</strong>}
      {text !== undefined && <button className="quiet" onClick={home}>Start over</button>}
      {shot && <button className="quiet" onClick={s.close}>{files ? 'New review' : pdf ? 'New file' : shot.document ? 'New image' : 'New screenshot'}</button>}
    </header>
  )
  const veil = dropping && <div className="veil" aria-hidden="true"><p>Drop it here</p></div>

  if (text !== undefined) return <>{header}<TextEditor initial={text} /></>

  if (!shot) return <>{header}<Landing onText={setText} onPair={s.openPair} onFiles={openFiles} onFile={(f, isDocument) => void openFile(f, isDocument)} onSample={s.openSample} busy={s.reading} progress={s.progress} stage={s.stage}
    prompt={s.question && <PdfPrompt key={s.question.ask} question={s.question} onCancel={s.close} onAnswer={(a) => void s.openPdfFile(s.question!.file, s.question!.isDocument, a)} />} error={s.error} />{veil}</>

  if (shot.document) return <>{header}<DocumentEditor shot={shot} />{veil}</>

  const waiting = !shown && !s.asking
  const rMood: Mood = s.asking ? 'busy' : !verdict ? 'idle' : verdict.satisfied ? 'good' : 'bad'
  const sMood: Mood = s.asking && !findings.length ? 'busy' : !shown ? 'idle' : findings.length ? 'good' : 'bad'
  const exposure = shown ? Math.min(1, findings.length / 5) : 0.5

  const links = s.answers?.findings.filter((f) => acrossImages(f, s.regions)) ?? []
  const review = links[0] ?? s.answers?.findings[0]
  const visibleRisk = review && byId.get(review.clues[0]!)
  const selectedRows = new Set(s.edit.regions.filter((r) => s.edit.evidence.has(r.id)).map((r) => r.row))
  const selectedConflict = s.regions.find((r) => selectedRows.has(r.row) && !s.covered.has(r.id) &&
    ['link', 'secret', 'phone', 'address', 'email', 'account', 'card', 'name', 'username', 'ip', 'tracking', 'order'].includes(r.kind))
  const check = s.check === 'failed' ? undefined : s.check
  const missed = (check?.missed ?? []).filter((r) => !fine.has(sourceOf(r) + r.text))
  const order = Object.keys(ASK)
  const doubts = [...missed, ...s.regions.filter((r) => r.doubt && !(s.edit.keepOnly && s.covered.has(r.id)))].sort((a, b) => order.indexOf(a.doubt!) - order.indexOf(b.doubt!) || Number(!!s.answers?.verdict.reliedOn.includes(b.id)) - Number(!!s.answers?.verdict.reliedOn.includes(a.id)))
  const unsure = !s.asking && !s.reading && view === undefined ? doubts[0] : undefined
  const askAbout = unsure && <button className="risk" onClick={() => { turnToPage(sourceOf(unsure)); setDoubt(unsure) }}>{ASK[unsure.doubt!].label}</button>
  /** A copy must not prove a payment that the original shows as failed or refunded. */
  const omitted = s.answers?.verdict.satisfied && ['cost', 'paid', 'double'].includes(s.claimId)
    ? leftOut(toDraft(s.regions, NONE, s.audience, s.claim, undefined, !!pdf, files && fileNumbers(files)), approved, s.answers.verdict.reliedOn) : undefined
  const checked = check && !check.leaked.length && !check.lost.length && s.answers?.verdict.satisfied
  const picture = () => paired ? stackPictures(s.pages[0]!.output, s.pages[1]!.output) : s.pages[0]!.output
  const filename = pdf ? 'sharecut.pdf' : paired ? 'sharecut-together.png' : 'sharecut.png'
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(picture()) })])
      setNote('Copied. Paste it anywhere.')
    } catch { setNote('This browser wouldn’t copy the picture. Use Save instead.') }
  }
  /** Flattens each page, builds a new file, and then opens that file to make sure nothing else is in it. */
  const buildPdf = async (pages = s.pages, info = pdf!) => {
    const flat: FlatPage[] = []
    for (const page of pages) {
      if (page.skipped) continue
      const { width, height } = page.image
      flat.push({ width, height, paper: info.pages[page.number - pages[0]!.number]!.paper, jpeg: await toJpeg(renderShared(page.image, page.regions, s.covered, s.edit.keepOnly)) })
    }
    const bytes = writePictures(flat)
    if (!await copyIsClean(bytes, flat.length)) throw new Error('unclean')
    return new Blob([bytes], { type: 'application/pdf' })
  }
  /** The PDFs that are open, each with the number of its first page in the set. */
  const pdfs = pdf ? [{ file: 0, start: 1, info: pdf }] : (files ?? []).flatMap((f, i) => (f.pdf ? [{ file: i, start: startOf(files!, i), info: f.pdf }] : []))
  const here = s.pages[current - 1]?.file ?? 0
  // On a page of a PDF, only that file is described. Elsewhere, any PDF that holds something it does not show.
  const described = pdfs.some((p) => p.file === here) ? pdfs.filter((p) => p.file === here) : pdfs.filter((p) => p.info.report.leaks.length)
  const leaky = pdfs.flatMap(({ start, info }) => (info.report.leaks.length ? info.report.leaks.map((l) => start + (l.image ?? 1) - 1) : []))
  const ghosts = pdfs.find((p) => p.file === here)
  /** Makes every file of the set, then shows them ready to send. */
  const buildSet = async () => {
    const made: Ready[] = []
    for (const [i, file] of files!.entries()) {
      const pages = s.pages.filter((p) => p.file === i), label = fileLabel(files!, i), name = saveName(files!, i)
      if (pages.every((p) => p.skipped)) continue
      if (file.kind === 'pdf') made.push({ label, name, blob: await buildPdf(pages, file.pdf!), note: 'I opened the copy: no hidden text, comments or author details.' })
      else if (file.kind === 'chat') {
        const words = chatText(pages.map((p, k) => ({ lines: file.lines![k]!, regions: p.regions, skipped: p.skipped })), s.covered, s.edit.keepOnly)
        made.push({ label, name, blob: new Blob([words], { type: 'text/plain' }), note: 'As text. The people are replaced.' })
      } else made.push({ label, name, blob: await toBlob(renderShared(pages[0]!.image, pages[0]!.regions, s.covered, s.edit.keepOnly)), note: 'A new picture without location or camera details.' })
    }
    if (!made.length) throw new Error('empty')
    setReady(made)
  }
  const output = () => pdf ? buildPdf() : toBlob(picture())
  const save = async () => {
    const url = URL.createObjectURL(await output())
    Object.assign(document.createElement('a'), { href: url, download: filename }).click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setNote(pdf ? 'Saved as sharecut.pdf. I opened the copy: no hidden text, comments or author details.' : 'Saved as ' + filename + '.')
  }
  const share = async () => {
    const files = [new File([await output()], filename, { type: pdf ? 'application/pdf' : 'image/png' })]
    try { await navigator.share({ files }) } catch (e) { if ((e as Error).name !== 'AbortError') setNote('Sharing didn’t work here. Use Save instead.') }
  }
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdf ? new File([], 'x.pdf', { type: 'application/pdf' }) : new File([], 'x.png', { type: 'image/png' })] })

  const exportPicture = (action: () => Promise<void>) => {
    const issue = s.check === 'failed' ? 'The read-back failed.' : check?.leaked.length ? 'A covered value may still be visible.' :
      check?.lost.length ? 'Some evidence could not be read back.' : !s.answers ? 'The reviewers have not checked this copy.' :
      !check ? 'The read-back is still in progress.' : !s.answers.verdict.satisfied ? 'The Recipient could not confirm your point.' : ''
    if (s.reading || s.asking || saving) return
    if (s.pages.every((p) => p.out)) {
      setNote(files ? 'Everything is left out. Put at least one page back.' : 'Every page is left out. Put at least one back.')
      return
    }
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
    if (issue || review || selectedConflict || doubts.length || omitted || alike.length) {
      const message = [issue, ...(s.answers?.findings.map((f) => f.claim) ?? []), selectedConflict && 'Your selection includes private information.', omitted, alike.length && 'The same wallpaper connects these chats.', ...new Set(doubts.map((r) => ASK[r.doubt!].warning))].filter(Boolean).join(' ')
      if (!window.confirm(message + ' Export this copy anyway?')) return
    }
    setSaving(true)
    void action().catch(() => setNote(files ? 'Could not make the copies. Nothing was saved. Try again.' : pdf ? 'Could not make the PDF. Nothing was saved. Try again.' : 'Could not export this image. Try again.')).finally(() => setSaving(false))
  }
  const showCover = (id: string) => {
    turnTo(id)
    setWhy(id)
    setPreview(undefined)
    explanation.current?.showModal()
    void s.evaluate(s.restored(id)).then(setPreview)
  }
  const reason = s.rounds.flatMap((r) => r.moves.filter((m) => m.id === why && m.action === 'cover').map((move) => ({
    move, clues: r.findings.find((f) => f.claim === move.why)?.clues ?? [],
  }))).at(-1)
  const whyRegion = why ? byId.get(why) : undefined
  /** Counts only what goes into the copy, the same way as the list of finished files. */
  const whatWasChecked = () => {
    const some = (n: number, all: number, unit: string) => (n === all ? all === 2 && files ? 'Both files checked.' : `All ${files ? `${all} ` : ''}${unit}s checked.` : `${n} ${unit}${n === 1 ? '' : 's'} checked, ${all - n} left out.`)
    if (files) {
      const going = files.filter((_, i) => s.pages.some((p) => p.file === i && !p.skipped)).length
      const partly = pdfs.some((p) => p.info.report.scope.count < p.info.total) || s.pages.some((p) => p.skipped && s.pages.some((o) => o.file === p.file && !o.skipped))
      return some(going, files.length, 'file') + (partly ? ' Some of their pages aren’t included.' : '')
    }
    if (pdf) {
      const { count } = pdf.report.scope, going = s.pages.filter((p) => !p.skipped).length
      return going === count && count < pdf.total ? `${pageRange(pdf.first, pdf.first + count - 1).replace('p', 'P')} checked.` : some(going, count, 'page')
    }
    return 'Both screenshots checked.'
  }
  const checkLine = saving ? (files ? 'Making your copies…' : 'Making your copy…') : s.reading ? s.stage || 'Reading what you added…' : s.asking ? 'Checking your copy…' : !s.answers ? (s.useGemini ? 'Review the visible words and ask Gemini.' : 'Choose what to show.') :
    s.check === 'failed' ? 'Read-back failed. Review the copy before sharing.' :
    !check ? 'Reading your copy back…' :
    check.leaked.length ? 'A covered value may still be visible elsewhere.' :
    check.lost.length ? 'Some evidence could not be read back.' :
    omitted ? omitted :
    checked && check.pixelsOnly ? 'Selected pixels match the original. Check the wording yourself.' :
    checked ? paged || paired ? `${whatWasChecked()} The evidence matches.` : 'Read back: the evidence matches.' : 'This copy may not prove your point yet.'

  const wallpapers = s.pages.filter((p) => !paged || p.number === current).flatMap((p) => p.regions.filter((r) => r.around).map((r) => r.id))
  const plain = wallpapers.every((id) => s.covered.has(id))
  // Friends, colleagues and a shop know who sent it anyway.
  const behind = s.edit.keepOnly || s.audience !== 'public' ? [] : s.pages.filter((p) => !p.skipped).flatMap((p) => p.regions.filter((r) => r.look && !s.covered.has(r.id)))
  const alike = behind.filter((r) => behind.some((o) => o !== r && sameWallpaper(r.look!, o.look!))).map((r) => r.id)
  const hideAlike = () => { setView(undefined); s.setWallpaper(alike, true) }
  const selection = (
    <div className="selection-tools">
      <button aria-pressed={selecting} disabled={s.asking || s.reading} onClick={() => {
        setView(undefined); setDrawing(false); setSelecting(!selecting)
      }}>{selecting ? "Done selecting" : "Keep this visible"}</button>
      {(s.edit.keepOnly || s.edited) && <button disabled={s.asking || s.reading} onClick={() => {
        setSelecting(false); setView(undefined)
        s.resetSelection()
      }}>Reset selection</button>}
      {wallpapers.length > 0 && !s.edit.keepOnly && !selecting && <button aria-pressed={plain} disabled={s.asking || s.reading} onClick={() => { setView(undefined); s.setWallpaper(wallpapers, !plain) }}>{plain ? 'Show wallpaper' : 'Hide wallpaper'}</button>}
    </div>
  )

  return (
    <>
      {header}
      <main className={paired ? 'work paired' : files ? 'work filing mixed' : pdf ? 'work filing' : 'work'} style={{ '--exposure': exposure } as CSSProperties}>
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

        <section className="middle" aria-label={files ? 'Your files' : pdf ? 'Your PDF' : paired ? 'Both screenshots' : 'Your screenshot'}>
          <div className="pair-controls">
            {paired && <button disabled={s.asking || s.reading} onClick={s.removeSecond}>Remove second screenshot</button>}
            <AddFiles busy={s.asking || s.reading} reading={s.reading} full={shot.images.length >= MAX_PAGES} onFiles={addFiles} />
          </div>
          {described.map((p) => <PdfFindings key={p.file} report={p.info.report} name={files ? `The ${fileLabel(files, p.file)}`.replace(/^The (PDF \d)/, '$1') : undefined} open={inside === p.file} onOpen={() => setInside(p.file)} onClose={() => setInside(undefined)} />)}
          {(links.length > 0 || alike.length > 0) && !s.asking && !s.reading && !selecting && view === undefined && <div className="link-alert">
            <strong>Connected clues</strong>
            {alike.length > 0 && <button onClick={hideAlike}>The same wallpaper is behind {alike.length > 2 ? `${alike.length} chats` : 'both chats'}, so they may come from the same phone. <b>Hide wallpaper</b></button>}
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
          {!paged && selection}
          {paged && <PageStrip pages={s.pages} current={current} busy={s.asking || s.reading} onGo={setCurrent} onToggle={s.togglePage}
            marked={new Set([...(pdf ? pdf.report.leaks.flatMap((l) => l.image ?? []) : leaky), ...findings.flatMap((f) => f.clues.map((id) => byId.get(id)).filter((r) => r !== undefined).map(sourceOf))])}>{selection}</PageStrip>}
          <div className={paired ? 'pair-pages' : 'single-page'}>
            {s.pages.filter((p) => !paged || p.number === current).map((page) => <div key={page.number} className={page.out ? 'page out' : 'page'}>
              {paired && <h3>{page.name}</h3>}
              <Sheet keepOnly={!!s.edit.keepOnly && !selecting && view === undefined} selecting={selecting && view === undefined}
                image={s.edit.keepOnly && !selecting && view === undefined ? page.output : page.image}
                regions={page.regions} hidden={hidden} proof={proof} clues={clues}
                drawing={drawing && view === undefined} readOnly={view !== undefined || s.asking || s.reading || page.out}
                ghosts={ghosts && !s.edit.keepOnly ? ghosts.info.report.leaks.flatMap((l) => (l.image === page.number - ghosts.start + 1 && l.box ? [l.box] : [])) : undefined} onGhost={() => setInside(here)}
                onToggle={(id) => selecting ? s.selectEvidence(id) : s.covered.has(id) ? showCover(id) : s.toggle(id)}
                onDraw={(box) => { s.drawCover(box, page.number); setDrawing(false) }} />
            </div>)}
          </div>
          <p className="caption">{selecting ? 'Select lines on the original. Only your selection goes into the copy.' : drawing ? 'Drag across anything you want to cover.' : view !== undefined ? 'You’re looking at an earlier step.' : files ? 'Tap words to cover them in every file. Tap a cover to see why.' : pdf ? 'Tap words to cover them on every page. Tap a cover to see why.' : 'Tap words to cover them. Tap a cover to see why.'}</p>
        </section>

        <section className="side stranger" aria-label="Stranger">
          <Stranger mood={sMood} look={drawing ? -1 : -0.6} />
          <div className="bubble" aria-live="polite">
            <h2>Stranger</h2>
            {s.asking && !shown && <p>Looking for a way in…</p>}
            {waiting && <p>{view === -1 ? 'If you sent this one, I’d have everything.' : 'Let’s see what you’ve left me.'}</p>}
            {shown && view === undefined && !s.asking && alike.length > 0 && <p>I recognize the wallpaper. These chats look like they come from the same phone.</p>}
            {shown && view !== -1 && !findings.length && !(alike.length && view === undefined) && (unsure
              ? <><p>{ASK[unsure.doubt!].stranger}</p><p>{askAbout}</p></>
              : <><p>I found no more clues.</p><p className="aside">Review the copy before you share it.</p></>)}
            {findings.length > 0 && (
              <>
                <p>{view === undefined && !s.asking && !s.edited ? 'These details are still visible:' : 'Here’s what I can tell:'}</p>
                <ul onMouseLeave={() => setFocus(undefined)}>
                  {findings.slice(0, 6).map((f, i) => (
                    <li key={i}><button aria-pressed={focus === i} onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)} onClick={() => { turnTo(f.clues[0]); if (acrossImages(f, s.edit.regions) && view === undefined) setLink(f); else setFocus(i) }}>{f.claim}</button>
                      {view === undefined && !s.asking && !s.reading && (
                        <button className="cut" onClick={() => acrossImages(f, s.edit.regions) ? setLink(f) : s.toggle(f.clues[0]!)}>{acrossImages(f, s.edit.regions) ? "Review" : "Cover it"}</button>
                      )}</li>
                  ))}
                </ul>
                {findings.length > 6 && <p>And {findings.length - 6} more.</p>}
              </>
            )}
            {shown && view === undefined && !s.asking && leaky.length > 0 && <p className="aside">{files ? 'Your original PDF tells me more. Send the copies instead.' : 'Your original file tells me more. Send the copy instead.'}</p>}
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
            <p>{s.useGemini ? 'Sharper guesses. Gemini gets the words you leave visible, never the ' + (files ? 'files' : pdf ? 'file' : 'picture') + '.' : s.gemini ? 'Nothing leaves this device. Gemini can spot subtler clues.' : 'Nothing leaves this device. Gemini isn’t set up on this server.'}</p>
            {s.useGemini && <button className="ask" disabled={s.reading || s.asking || !s.claim || s.tooMany} onClick={() => consent.current?.showModal()}>{s.asking ? 'Checking…' : s.answers ? 'Ask again' : 'Ask Gemini'}</button>}
            {s.useGemini && s.tooMany && <p>That’s too much text for one check. Leave out pages you don’t need to share.</p>}
          </fieldset>
        </section>

        <footer className="bar">
          <div className="status">
            <p role="status" className={s.error || s.check === 'failed' || check?.leaked.length || check?.lost.length || omitted ? 'warn' : ''}>{s.error || note || checkLine}</p>
            {askAbout}
            {links.length > 0 && !s.asking && !s.reading && <button className="risk" onClick={() => setLink(links[0])}>Connected clues · Review</button>}
            {!links.length && alike.length > 0 && !s.asking && !s.reading && <button className="risk" onClick={hideAlike}>Same wallpaper · Hide</button>}
            {!links.length && (visibleRisk || selectedConflict) && !s.asking && <button className="risk" onClick={() => {
              setView(undefined)
              turnTo(selectedConflict?.id ?? review?.clues[0])
              document.querySelector(selectedConflict ? '.recipient' : '.stranger')?.scrollIntoView({ block: 'start' })
            }}>{KIND_LABEL[(selectedConflict ?? visibleRisk)!.kind]} still visible · Review</button>}
          </div>
          <div>
            <button className="more" aria-expanded={tools} onClick={() => setTools(!tools)}>Tools</button>
            <div className={tools ? 'actions open' : 'actions'} onClick={() => setTools(false)}>
              <button onClick={s.stepBack} disabled={!s.canUndo || s.asking || s.reading}>Undo</button>
              <button aria-pressed={drawing} disabled={s.asking || s.reading} onClick={() => { setView(undefined); setSelecting(false); setDrawing(!drawing) }}>Draw<span className="long"> a cover</span></button>
              {!paged && <button onClick={() => exportPicture(save)} disabled={s.asking || s.reading}>{paired ? "Save both" : "Save"}</button>}
              {canShare && !files && <button className="sharebtn" onClick={() => exportPicture(share)} disabled={s.asking || s.reading}>Share</button>}
            </div>
            <button className="primary" onClick={() => exportPicture(files ? buildSet : pdf ? save : copy)} disabled={s.asking || s.reading || saving}>{files ? 'Get files' : pdf ? 'Save PDF' : paired ? "Copy both" : "Copy picture"}</button>
          </div>
        </footer>
      </main>

      {ready && <SaveFiles files={ready} left={(files?.length ?? 0) - ready.length} onClose={() => setReady(undefined)} />}
      {doubt && <DoubtReview key={doubt.id} region={doubt} image={shot.images[sourceOf(doubt) - 1]!} covered={s.covered.has(doubt.id)} onClose={() => setDoubt(undefined)}
        onAnswer={(answer) => {
          setDoubt(undefined)
          if (!missed.includes(doubt)) s.settle(doubt.id, answer)
          else if ('cover' in answer && answer.cover) s.drawCover(pad(doubt), sourceOf(doubt))
          else setFine(new Set([...fine, sourceOf(doubt) + doubt.text]))
        }} />}
      {link && s.answers && <TogetherReview finding={link} pages={s.pages} hidden={s.covered} verdict={s.answers.verdict}
        onClose={() => setLink(undefined)} onCover={(id) => { setLink(undefined); setView(undefined); setSelecting(false); s.applySuggestion(id, approved) }} />}
      <dialog ref={consent} aria-labelledby="consent-title">
        <h2 id="consent-title">Send these words to Gemini?</h2>
        <p>Only the visible words below, the audience, your claim and region labels go to Gemini. New words require another review. Google may retain requests for abuse monitoring.</p>
        <p className="brief-review">{FOR[approved.audience]} · {approved.claim}</p>
        <div className="words">
          {s.pages.filter((page) => !page.out).map((page) => <div key={page.number} className="approval-page">
            {s.pages.length > 1 && <strong>{page.name}</strong>}
            {approved.items.filter((item) => sourceOf(item) === page.number).map((i) =>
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
            <button className="primary" disabled={!s.edit.hidden.has(whyRegion.id)} onClick={() => { explanation.current?.close(); s.toggle(whyRegion.id) }}>Uncover</button>
          </form>
        </>}
      </dialog>
      {veil}
    </>
  )
}
