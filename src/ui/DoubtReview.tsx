import { useEffect, useRef, useState } from 'react'
import { SIGNS } from '../lib/currency.ts'
import type { Doubt, Region } from '../lib/model.ts'

/** What to say about each thing the device was unsure of. The first one here is asked about first. */
export const ASK: Record<Doubt, { label: string; warning: string; stranger: string; title: string }> = {
  contact: { label: 'Review contact details', warning: 'Some contact details need a look.', stranger: 'There may be contact details that ShareCut couldn’t read properly.', title: 'Are these contact details?' },
  currency: { label: 'Check currency', warning: 'I couldn’t read the currency.', stranger: 'I found no more clues in the parts I could read.', title: 'Which currency is this?' },
  amount: { label: 'Check amount', warning: 'I’m not sure I read an amount correctly.', stranger: 'I found no more clues in the parts I could read.', title: 'Is this amount right?' },
  message: { label: 'Check a message', warning: 'I couldn’t read one of the messages.', stranger: 'I found no more clues, but one message couldn’t be read.', title: 'What does this message give away?' },
}
export type Answer = { cover: boolean } | { text: string } | { sign: string }

export function DoubtReview({ region, image, covered, onAnswer, onClose }: {
  region: Region; image: HTMLCanvasElement; covered: boolean; onAnswer: (answer: Answer) => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [amount, setAmount] = useState(region.text)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    const c = canvas.current!, { box } = region, around = Math.max(24, box.h * 0.8)
    const x = Math.max(0, box.x - around), y = Math.max(0, box.y - around)
    c.width = Math.min(image.width - x, box.x + box.w + around - x)
    c.height = Math.min(image.height - y, box.y + box.h + around - y)
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, -x, -y)
    ctx.strokeStyle = '#ff6b57'
    ctx.lineWidth = Math.max(3, image.width / 300)
    ctx.strokeRect(box.x - x - 6, box.y - y - 6, box.w + 12, box.h + 12)
  }, [region, image])
  const { title } = ASK[region.doubt!]
  return (
    <dialog ref={dialog} className="doubt" aria-labelledby="doubt-title" onClose={onClose}>
      <h2 id="doubt-title">{title}</h2>
      <canvas ref={canvas} role="img" aria-label="This part of your original" />
      {region.doubt === 'currency' ? <>
        <p>I can read {region.text}, but not the sign in front of it. Your answer counts for every amount on this picture.</p>
        <div className="signs">
          {SIGNS.map((sign) => <button key={sign} type="button" onClick={() => onAnswer({ sign })}>{sign}</button>)}
          <button type="button" onClick={() => onAnswer({ sign: '' })}>No sign</button>
        </div>
        <form method="dialog"><button>Not now</button></form>
      </> : region.doubt === 'amount' ? (
        <form onSubmit={(e) => { e.preventDefault(); if (/\d/.test(amount)) onAnswer({ text: amount.trim() }) }}>
          <input aria-label="Amount" inputMode="decimal" maxLength={20} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button className="primary" disabled={!/\d/.test(amount)}>That’s right</button>
        </form>
      ) : <>
        <p>{covered ? 'It’s covered now. Keep it that way unless you’re sure it’s safe to show.' : 'It’s visible in your copy. Cover it if it says who somebody is or how to reach them.'}</p>
        <form method="dialog">
          <button type="button" onClick={() => onAnswer({ cover: false })}>{covered ? 'Show it' : 'It’s fine to show'}</button>
          <button type="button" className="primary" autoFocus onClick={() => onAnswer({ cover: true })}>{covered ? 'Keep it covered' : 'Cover it'}</button>
        </form>
      </>}
    </dialog>
  )
}
