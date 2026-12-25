import { useEffect, useRef, type ReactNode } from 'react'
import { SAMPLES, type Sample } from '../lib/samples.ts'
import { TEXT_SAMPLE } from '../lib/text/sample.ts'
import { Recipient, Stranger } from './Faces.tsx'
import { PairDemo } from './PairDemo.tsx'

/** A real miniature of the sample, drawn from the same source the app will read. */
function Thumb({ sample }: { sample: Sample }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const full = sample.draw(), c = ref.current!
    c.width = 260
    c.height = 250
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(full, 0, 0, 260, (full.height / full.width) * 260)
  }, [sample])
  return <canvas ref={ref} aria-hidden="true" />
}

export function Landing({ onFile, onFiles, onPair, onSample, onText, busy, progress, stage, prompt, error }: {
  /** Which page of a PDF is being read. */
  stage: string
  /** A question about a PDF, shown in place of the choices. */
  prompt?: ReactNode
  onPair: (files: Blob[]) => void
  /** One file or several of any kind. */
  onFiles: (files: Blob[]) => void
  /** Opens ShareCut Text, empty or with a conversation. */
  onText: (text: string) => void
  onFile: (f: Blob, document?: boolean) => void; onSample: (id: string) => void; busy: boolean; progress: number; error: string
}) {
  const pair = useRef<HTMLInputElement>(null)
  const doc = useRef<HTMLInputElement>(null)
  const mix = useRef<HTMLInputElement>(null)
  const pdf = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLInputElement>(null)
  return (
    <main className="landing">
      <div className="night" aria-hidden="true" />
      <section className="half left">
        <h1>Show the proof.</h1>
        <div className="intro"><Recipient mood={busy ? 'busy' : 'idle'} /><p><b>The Recipient</b> checks that your screenshot still makes its point.</p></div>
      </section>
      <section className="half right">
        <h2>Keep the rest.</h2>
        <div className="intro"><Stranger mood={busy ? 'busy' : 'idle'} /><p><b>The Stranger</b> tries to work out who you are from what’s left.</p></div>
      </section>
      <section className="dropsheet" aria-busy={busy}>
        {!busy && !prompt && <PairDemo onTry={() => onSample('together')} />}
        {busy ? (
          <div className="reading" role="status">
            <p>Reading yours, right here on your device</p>
            <progress max={1} value={progress} aria-label="Reading progress" />
            {stage && <p className="stage">{stage}</p>}
          </div>
        ) : prompt ?? (
          <>
            <button className="choose" onClick={() => input.current?.click()}>Choose a screenshot or PDF</button>
            <div className="modes">
              <div>
                <button aria-label="ShareCut Together" onClick={() => pair.current?.click()}>Together</button>
                <p>Two screenshots, checked as a pair.</p>
                <button onClick={() => onSample('together')}>Try a pair</button>
              </div>
              <div>
                <button aria-label="ShareCut Text" onClick={() => onText('')}>Text</button>
                <p>A chat, with the people replaced.</p>
                <button onClick={() => onText(TEXT_SAMPLE)}>Try a chat</button>
              </div>
              <div>
                <button aria-label="ShareCut PDF" onClick={() => pdf.current?.click()}>PDF</button>
                <p>Finds what a black box left behind.</p>
                <button onClick={() => onSample('pdf')}>Try a PDF</button>
              </div>
              <div>
                <button aria-label="ShareCut Mix" onClick={() => mix.current?.click()}>Mix</button>
                <p>Pictures, PDFs and chats, checked as one.</p>
                <button onClick={() => onSample('mix')}>Try a mix</button>
              </div>
            </div>
            <input ref={pair} type="file" accept="image/*" multiple hidden aria-label="Choose two screenshots"
              onChange={(e) => { if (e.target.files?.length) onPair([...e.target.files]); e.target.value = '' }} />
            <input ref={pdf} type="file" accept="application/pdf,.pdf" hidden aria-label="Choose a PDF"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file); e.target.value = '' }} />
            <input ref={mix} type="file" accept="image/*,application/pdf,.pdf,text/plain,.txt" multiple hidden aria-label="Choose up to 10 files"
              onChange={(e) => { if (e.target.files?.length) onFiles([...e.target.files]); e.target.value = '' }} />
            <div className="doc-links">
              <button onClick={() => doc.current?.click()}>ID &amp; Documents</button>
              <button onClick={() => onSample('document')}>Try a sample ID</button>
            </div>
            <input ref={doc} type="file" accept="image/*,application/pdf,.pdf" hidden aria-label="Choose a document image"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file, true); e.target.value = '' }} />
            <p className="hint"><span className="desk">Or drop or paste screenshots, PDFs and chats. </span>Your files never leave your device.</p>
            <input ref={input} id="file" type="file" accept="image/*,application/pdf,.pdf,text/plain,.txt" multiple hidden aria-label="Choose a screenshot"
              onChange={(e) => { if (e.target.files?.length) onFiles([...e.target.files]); e.target.value = '' }} />
            {error && <p className="problem" role="alert">{error}</p>}
            <div className="samples">
              <p>Just looking? Try one of these</p>
              <div>{SAMPLES.map((s) => <button key={s.id} onClick={() => onSample(s.id)}><Thumb sample={s} />{s.title}</button>)}</div>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
