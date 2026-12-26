import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from './Icon.tsx'
import { isChat } from '../lib/fileset.ts'

/** Adds more files, or a chat that was copied, to what is open. */
export function AddFiles({ busy, reading, full, onFiles, onRemove }: { busy: boolean; reading: boolean; full: boolean; onFiles: (files: Blob[]) => void; /** Takes the second screenshot of a pair away again. */ onRemove?: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [chat, setChat] = useState('')
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', away); addEventListener('keydown', away)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', away) }
  }, [open])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    dialog.current?.close()
    if (chat.trim()) onFiles([new Blob([chat], { type: 'text/plain' })])
    setChat('')
  }
  return (
    <>
      <div ref={menu} className="adding">
        <button disabled={busy} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="add" />{reading ? 'Reading…' : 'Add'}</button>
        {open && <div onClick={() => setOpen(false)}>
          {full ? <p>10 pages open, the most I can check.</p> : <>
            <button onClick={() => input.current?.click()}>Add a file</button>
            <button onClick={() => dialog.current?.showModal()}>Paste a chat</button>
          </>}
          {onRemove && <button onClick={onRemove}>Remove second screenshot</button>}
        </div>}
      </div>
      <input ref={input} type="file" accept="image/*,application/pdf,.pdf,text/plain,.txt" multiple hidden aria-label="Add files to this review"
        onChange={(e) => { const files = [...(e.target.files ?? [])]; if (files.length) onFiles(files); e.target.value = '' }} />
      <dialog ref={dialog} aria-labelledby="add-chat">
        <h2 id="add-chat">Add a chat</h2>
        <p>I’ll replace the people first, then check it with your other files.</p>
        <form className="add-chat" onSubmit={submit}>
          <textarea aria-label="Chat to add" rows={8} value={chat} placeholder={'Maya: Are you free on Friday?\nTom: Yes, after 6.'} onChange={(e) => setChat(e.target.value)} />
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={!chat.trim()}>Add chat</button>
        </form>
      </dialog>
    </>
  )
}

export interface Ready { label: string; name: string; blob: Blob; note: string }

/** The finished files. They are made before this opens, so that saving and sharing happen at once. */
export function SaveFiles({ files, left, onClose }: { files: Ready[]; left: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [said, setSaid] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  const shareable = files.map((f) => new File([f.blob], f.name, { type: f.blob.type }))
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: shareable })
  const save = (f: Ready) => {
    const url = URL.createObjectURL(f.blob)
    Object.assign(document.createElement('a'), { href: url, download: f.name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setSaid(`Saved ${f.name}.`)
  }
  const copy = async (f: Ready) => {
    try {
      await (isChat(f.blob) ? navigator.clipboard.writeText(await f.blob.text()) : navigator.clipboard.write([new ClipboardItem({ [f.blob.type]: f.blob })]))
      setSaid(`${f.label} copied.`)
    } catch { setSaid('This browser wouldn’t copy it. Use Save instead.') }
  }
  const share = async () => {
    try { await navigator.share({ files: shareable }) } catch (e) { if ((e as Error).name !== 'AbortError') setSaid('Sharing didn’t work here. Save the files instead.') }
  }
  return (
    <dialog ref={dialog} className="save-files" aria-labelledby="save-title" onClose={onClose}>
      <h2 id="save-title">{files.length === 1 ? 'Your file is ready' : `Your ${files.length} files are ready`}</h2>
      <p>Send these copies, not the originals. They have new file names, because a file name can hold your name too.{left > 0 && ` ${left === 1 ? 'One file is' : `${left} files are`} left out.`}</p>
      <ul>{files.map((f) => (
        <li key={f.name}>
          <div><strong>{f.label}</strong><small>{f.note}</small></div>
          {f.blob.type !== 'application/pdf' && <button aria-label={`Copy ${f.label}`} onClick={() => void copy(f)}>Copy</button>}
          <button aria-label={`Save ${f.label}`} onClick={() => save(f)}>Save</button>
        </li>
      ))}</ul>
      <p role="status">{said}</p>
      <form method="dialog">
        <button>Done</button>
        {canShare && <button type="button" className="primary" onClick={() => void share()}>Share {files.length === 1 ? 'it' : 'all'}</button>}
      </form>
    </dialog>
  )
}
