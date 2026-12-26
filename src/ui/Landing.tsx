import { useRef, type ReactNode } from 'react'
import { TEXT_SAMPLE } from '../lib/text/sample.ts'
import { Recipient, Stranger } from './Faces.tsx'
import { Receipt } from './Receipt.tsx'

const EXAMPLES = [['together', 'Two pictures'], ['text', 'A chat'], ['pdf', 'A PDF'], ['mix', 'A mix'], ['document', 'An ID']] as const

export function Landing({ onFile, onFiles, onSample, onText, busy, progress, stage, prompt, error }: {
  /** Which page of a PDF is being read. */
  stage: string
  /** A question about a PDF, shown in place of the choices. */
  prompt?: ReactNode
  /** One file or several of any kind. */
  onFiles: (files: Blob[]) => void
  /** Opens ShareCut Text, empty or with a conversation. */
  onText: (text: string) => void
  onFile: (f: Blob, document?: boolean) => void; onSample: (id: string) => void; busy: boolean; progress: number; error: string
}) {
  const doc = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLInputElement>(null)
  return (
    <main className="landing">
      <div className="night" aria-hidden="true" />
      <section className="half left">
        <h1>Show the proof.</h1>
        <div className="intro"><Recipient mood={busy ? 'busy' : 'idle'} /><p><b>The Recipient</b> checks your point still stands.</p></div>
      </section>
      <section className="half right">
        <h2>Keep the rest.</h2>
        <div className="intro"><Stranger mood={busy ? 'busy' : 'idle'} /><p><b>The Stranger</b> tries to work out who you are.</p></div>
      </section>
      <section className="dropsheet" aria-busy={busy}>
        {!busy && !prompt && <Receipt onTry={() => onSample('order')} />}
        {busy ? (
          <div className="reading" role="status">
            <p>Reading yours, right here on your device</p>
            <progress max={1} value={progress} aria-label="Reading progress" />
            {stage && <p className="stage">{stage}</p>}
          </div>
        ) : prompt ?? (
          <>
            <button className="choose" onClick={() => input.current?.click()}>Choose files</button>
            <p className="hint">Screenshots, PDFs or chats. Your files never leave your device.</p>
            {error && <p className="problem" role="alert">{error}</p>}
            <div className="doc-links">
              <button onClick={() => onText('')}>Paste a chat</button>
              <button onClick={() => doc.current?.click()}>Cover an ID</button>
            </div>
            <input ref={input} id="file" type="file" accept="image/*,application/pdf,.pdf,text/plain,.txt" multiple hidden aria-label="Choose files"
              onChange={(e) => { if (e.target.files?.length) onFiles([...e.target.files]); e.target.value = '' }} />
            <input ref={doc} type="file" accept="image/*,application/pdf,.pdf" hidden aria-label="Choose an ID"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file, true); e.target.value = '' }} />
            <div className="examples" role="group" aria-labelledby="examples">
              <p id="examples">See an example</p>
              {EXAMPLES.map(([id, name]) => <button key={id} onClick={() => (id === 'text' ? onText(TEXT_SAMPLE) : onSample(id))}>{name}</button>)}
            </div>
          </>
        )}
      </section>
    </main>
  )
}
