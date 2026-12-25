import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { KIND_LABEL, type Box, type Region } from '../lib/model.ts'
import { pad, paintBackground } from '../lib/render.ts'

export function Sheet({ image, regions, hidden, proof, clues, drawing, selecting, keepOnly, readOnly, ghosts = [], onGhost, onToggle, onDraw }: {
  /** Places where the file holds words that the page does not show. */
  ghosts?: Box[]
  onGhost?: () => void
  selecting: boolean
  keepOnly: boolean
  image: HTMLCanvasElement; regions: Region[]; hidden: ReadonlySet<string>; proof: ReadonlySet<string>; clues: ReadonlySet<string>
  drawing: boolean; readOnly: boolean; onToggle: (id: string) => void; onDraw: (box: Box) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ x: number; y: number; box: Box }>()

  const plain = keepOnly ? undefined : regions.find((r) => r.around && hidden.has(r.id))
  useEffect(() => {
    const c = canvas.current!
    c.width = image.width
    c.height = image.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    if (plain) paintBackground(ctx, image, plain)
  }, [image, plain])

  const place = (b: Box): CSSProperties => ({
    left: `${(b.x / image.width) * 100}%`, top: `${(b.y / image.height) * 100}%`,
    width: `${(b.w / image.width) * 100}%`, height: `${(b.h / image.height) * 100}%`,
  })
  const point = (e: PointerEvent) => {
    const r = frame.current!.getBoundingClientRect()
    const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n))
    return { x: clamp((e.clientX - r.left) / r.width, 1) * image.width, y: clamp((e.clientY - r.top) / r.height, 1) * image.height }
  }

  return (
    <div className="sheet" style={{ '--ratio': image.width / image.height } as CSSProperties}>
      <div ref={frame} className={`frame ${keepOnly ? 'kept-only' : ''} ${drawing ? 'drawing' : ''} ${selecting ? 'picking' : ''}`}
        onPointerDown={(e) => {
          if (!drawing) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = point(e)
          setDrag({ ...p, box: { ...p, w: 0, h: 0 } })
        }}
        onPointerMove={(e) => {
          if (!drag) return
          const p = point(e)
          setDrag({ ...drag, box: { x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) } })
        }}
        onPointerUp={() => { if (drag && drag.box.w > 6 && drag.box.h > 6) onDraw(drag.box); setDrag(undefined) }}
        onPointerCancel={() => setDrag(undefined)}>
        <canvas ref={canvas} role="img" aria-label="Your screenshot" />
        {regions.filter((r) => !r.around).map((r) => {
          const covered = hidden.has(r.id)
          return (
            <button key={r.id} type="button" disabled={drawing || readOnly || (selecting && ['manual', 'picture'].includes(r.kind))}
              className={`region ${r.kind === 'manual' ? 'manual' : ''} ${covered ? 'tape' : ''} ${!covered && proof.has(r.id) ? 'proof' : ''} ${!covered && clues.has(r.id) ? 'clue' : ''}`}
              style={place(pad(r))} aria-pressed={selecting ? proof.has(r.id) : covered}
              aria-label={`${KIND_LABEL[r.kind]}, ${selecting ? (proof.has(r.id) ? 'selected ' + r.text + '. Remove' : 'select ' + r.text) : covered ? 'covered. Why this cover?' : `visible: ${r.text}. Cover`}`}
              title={`${KIND_LABEL[r.kind]}: ${selecting ? 'select this line' : covered ? 'why this cover?' : 'tap to cover'}`}
              onClick={() => onToggle(r.id)} />
          )
        })}
        {ghosts.map((b, i) => (
          <button key={`ghost${i}`} type="button" className="region ghost" disabled={drawing || selecting} style={place({ x: b.x - 6, y: b.y - 6, w: b.w + 12, h: b.h + 12 })}
            aria-label="Hidden words are stored here. See what’s inside" title="Hidden words are stored here" onClick={onGhost} />
        ))}
        {drag && <div className="region tape" style={place(drag.box)} />}
      </div>
    </div>
  )
}
