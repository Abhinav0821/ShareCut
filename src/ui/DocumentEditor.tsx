import { useEffect, useMemo, useRef, useState } from 'react'
import { DOCUMENTS, documentCopy, documentFields, documentType, hasCode, type DocumentType } from '../lib/documents.ts'
import { readImage } from '../lib/ocr.ts'
import { toBlob } from '../lib/render.ts'
import type { Shot } from './useShareCut.ts'

export function DocumentEditor({ shot }: { shot: Shot }) {
  const segments = shot.document!
  const [type, setType] = useState(() => documentType(segments))
  const [selected, setSelected] = useState(new Set<number>())
  const [code, setCode] = useState('Looking for QR codes and barcodes…')
  const [status, setStatus] = useState('')
  const [review, setReview] = useState(false)
  const [showSource, setShowSource] = useState(false)
  const original = useRef<HTMLCanvasElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const fields = useMemo(() => documentFields(segments, type), [segments, type])
  const chosen = useMemo(() => fields.filter((f) => selected.has(f.id)), [fields, selected])

  const [verified, setVerified] = useState<typeof chosen>()

  useEffect(() => {
    let active = true
    hasCode(shot.images[0]!).then((found) => {
      if (active) setCode(found ? 'A QR code or barcode was found. It stays out of your copy.' : 'The copy excludes QR codes and barcodes.')
    }).catch(() => { if (active) setCode('Code detection was unavailable. Only selected text goes into the copy.') })
    return () => { active = false }
  }, [shot])

  useEffect(() => {
    if (!showSource) return
    const canvas = original.current!
    canvas.width = shot.images[0]!.width
    canvas.height = shot.images[0]!.height
    canvas.getContext('2d')!.drawImage(shot.images[0]!, 0, 0)
  }, [showSource, shot])

  useEffect(() => {
    setReview(false)
    setVerified(undefined)
    if (!chosen.length) { setStatus('Select a field to preview your copy.'); return }
    const canvas = preview.current!
    canvas.width = 0
    let active = true
    setStatus('Checking the selected text…')
    const timer = setTimeout(async () => {
      try {
        const lines = chosen.map((field) => field.text)
        const output = documentCopy(lines)
        canvas.width = output.width
        canvas.height = output.height
        canvas.getContext('2d')!.drawImage(output, 0, 0)
        const result = await readImage(output)
        if (!active) return
        const actual = result.flatMap((s) => s.words.map((w) => w.text)).join(' ')
        const normalize = (s: string) => s.toLowerCase().replace(/\s/g, '')
        const matches = normalize(actual) === normalize('Redacted copy for sharing ' + lines.join(' '))
        setVerified(matches ? chosen : undefined)
        setStatus(matches ? 'The selected text matches the copy.' : 'Some text could not be verified. Check it against the original.')
      } catch {
        if (active) setStatus('Unable to check this copy. Try fewer or shorter fields.')
      }
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [chosen])

  const save = async () => {
    if (verified !== chosen || !review) return
    try {
      const url = URL.createObjectURL(await toBlob(preview.current!))
      Object.assign(document.createElement('a'), { href: url, download: 'sharecut-redacted.png' }).click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch { setStatus('Could not save the copy. Try again.') }
  }

  return (
    <main className="documents">
      <section>
        <h1>ID &amp; Documents</h1>
        <p>On this device only. Choose what to show. Everything else stays covered.</p>
        <label className="doc-type">Document type
          <select value={type} onChange={(e) => { setSelected(new Set()); setType(e.target.value as DocumentType) }}>
            {DOCUMENTS.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button className="quiet" onClick={() => setShowSource(!showSource)}>{showSource ? 'Hide original' : 'View original privately'}</button>
        {showSource && <canvas ref={original} aria-label="Original document" />}
        <h2>What do you need to show?</h2>
        <div className="fields">
          {segments.some((s) => s.words.some((w) => /^X{3,}$/i.test(w.text))) && <p>Fields marked XXXX are missing and cannot be selected.</p>}
          {fields.map((f) => <button key={f.id} aria-pressed={selected.has(f.id)} onClick={() => {
            const next = new Set(selected)
            if (!next.delete(f.id)) next.add(f.id)
            setSelected(next)
          }}><small>{f.label}</small>{f.text}</button>)}
        </div>
        {!fields.length && <p>No readable fields found. Try a clear, front-facing image.</p>}
      </section>
      <section className="doc-preview">
        <h2>Sharing copy</h2>
        <p>{code}</p>
        <p>Only selected text appears here. Photos, signatures and machine-readable zones stay out.</p>
        {chosen.length > 0 && <canvas ref={preview} aria-label="Redacted copy" />}
        <p role="status">{status}</p>
        <p>Check the text against the original. For identity verification, follow the recipient’s document requirements.</p>
        {verified === chosen && <label><input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} /> I checked the selected fields.</label>}
        <button className="primary" disabled={verified !== chosen || !review} onClick={() => void save()}>Save redacted copy</button>
      </section>
    </main>
  )
}
