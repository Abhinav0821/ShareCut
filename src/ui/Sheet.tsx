import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { KIND_LABEL, type Box, type Region } from '../lib/model.ts'
import { pad } from '../lib/render.ts'

export function Sheet({ image, regions, hidden, proof, clues, drawing, readOnly, onToggle, onDraw }: {
  image: HTMLCanvasElement; regions: Region[]; hidden: ReadonlySet<string>; proof: ReadonlySet<string>; clues: ReadonlySet<string>
  drawing: boolean; readOnly: boolean; onToggle: (id: string) => void; onDraw: (box: Box) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ x: number; y: number; box: Box }>()

  useEffect(() => {
    const c = canvas.current!
    c.width = image.width
    c.height = image.height
    c.getContext('2d')!.drawImage(image, 0, 0)
  }, [image])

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
      <div ref={frame} className={`frame ${drawing ? 'drawing' : ''}`}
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
        {regions.map((r) => {
          const covered = hidden.has(r.id)
          return (
            <button key={r.id} type="button" disabled={drawing || readOnly}
              className={`region ${covered ? 'tape' : ''} ${!covered && proof.has(r.id) ? 'proof' : ''} ${!covered && clues.has(r.id) ? 'clue' : ''}`}
              style={place(pad(r))} aria-pressed={covered}
              aria-label={`${KIND_LABEL[r.kind]}, ${covered ? 'covered. Uncover' : `visible: ${r.text}. Cover`}`}
              title={`${KIND_LABEL[r.kind]}: ${covered ? 'tap to uncover' : 'tap to cover'}`}
              onClick={() => onToggle(r.id)} />
          )
        })}
        {drag && <div className="region tape" style={place(drag.box)} />}
      </div>
    </div>
  )
}
