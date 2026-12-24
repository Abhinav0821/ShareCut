import { useEffect, useMemo, useRef, useState } from 'react'
import type { Finding, Verdict } from '../../shared/types.ts'
import { union, type Region } from '../lib/model.ts'
import { sourceOf } from '../lib/together.ts'
import { renderShared } from '../lib/render.ts'

interface Page {
  image: HTMLCanvasElement
  output: HTMLCanvasElement
  regions: Region[]
}

function Clue({ page, finding, preview, hidden, number }: {
  page: Page; finding: Finding; preview: boolean; hidden: ReadonlySet<string>; number: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const clues = useMemo(() => page.regions.filter((r) => finding.clues.includes(r.id)), [page, finding])
  useEffect(() => {
    const target = canvas.current!
    const bounds = union(clues.map((r) => r.box))
    const x = Math.max(0, Math.floor(bounds.x - 16))
    const y = Math.max(0, Math.floor(bounds.y - 16))
    target.width = Math.min(page.image.width - x, Math.ceil(bounds.w + 32))
    target.height = Math.min(page.image.height - y, Math.ceil(bounds.h + 32))
    const mask = new Set(hidden)
    if (preview && finding.suggested) mask.add(finding.suggested)
    const output = preview && finding.suggested
      ? renderShared(page.output, page.regions, new Set([finding.suggested]))
      : page.output
    const ctx = target.getContext('2d')!
    ctx.drawImage(output, -x, -y)
    ctx.strokeStyle = '#ff6b57'
    ctx.lineWidth = 3
    for (const { box, id } of clues) {
      if (mask.has(id)) continue
      ctx.strokeRect(box.x - x - 3, box.y - y - 3, box.w + 6, box.h + 6)
    }
  }, [page, clues, preview, finding.suggested, hidden])
  const description = clues.map((r) => preview && r.id === finding.suggested ? 'Covered' : r.text).join(' · ')
  return (
    <figure>
      <figcaption>Screenshot {number}</figcaption>
      <canvas ref={canvas} role="img" aria-label={description} />
      <p>{description}</p>
    </figure>
  )
}

export function TogetherReview({ finding, pages, hidden, verdict, onCover, onClose }: {
  finding: Finding; pages: Page[]; hidden: ReadonlySet<string>; verdict: Verdict
  onCover: (id: string) => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState(false)
  const choice = pages.flatMap((page) => page.regions).find((r) => r.id === finding.suggested)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="link-review" aria-labelledby="link-heading" onClose={onClose}>
      <h2 id="link-heading">What the two screenshots reveal</h2>
      <p>{finding.claim}</p>
      <div className="clue-pair">
        {pages.map((page, index) => <Clue key={index} page={page} finding={finding} preview={preview} hidden={hidden} number={index + 1} />)}
      </div>
      {choice ? <>
        <p>Cover <strong>“{choice.text}”</strong> in screenshot {sourceOf(choice)} to break this link.</p>
        <p className="proof-note">{verdict.satisfied ? 'The suggested cover keeps the evidence the Recipient used.' : 'The Recipient still needs more evidence for your claim.'}</p>
        <button className="quiet" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? 'Show current copy' : 'Preview the cover'}</button>
      </> : <p>Review the highlighted details. I couldn’t find a single cover that breaks this link while keeping the evidence.</p>}
      <form method="dialog">
        <button>Close</button>
        {choice && <button className="primary" onClick={() => onCover(choice.id)}>Apply cover</button>}
      </form>
    </dialog>
  )
}
