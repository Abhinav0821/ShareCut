import { useRef } from 'react'
import { SAMPLES } from '../lib/samples.ts'
import { Recipient, Stranger } from './Faces.tsx'

export function Landing({ onFile, onSample, busy, progress, error }: {
  onFile: (f: Blob) => void; onSample: (id: string) => void; busy: boolean; progress: number; error: string
}) {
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
        <div className="scraps" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        {busy ? (
          <div className="reading" role="status">
            <p>Reading it on your device</p>
            <progress max={1} value={progress} aria-label="Reading progress" />
          </div>
        ) : (
          <>
            <button className="primary" onClick={() => input.current?.click()}>Choose a screenshot</button>
            <p className="hint">or drop it anywhere, or paste it</p>
            <input ref={input} id="file" type="file" accept="image/*" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
            {error && <p className="problem" role="alert">{error}</p>}
            <div className="samples">
              <p>Nothing handy? Try one of ours</p>
              {SAMPLES.map((s) => <button key={s.id} onClick={() => onSample(s.id)}>{s.title}</button>)}
            </div>
          </>
        )}
      </section>
    </main>
  )
}
