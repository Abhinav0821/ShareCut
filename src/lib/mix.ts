import { samplePayslip } from './pdf/sample.ts'
import { card, paint } from './samples.ts'
import { toBlob } from './render.ts'

const CHAT = `Maya: Anyone awake? Ovens are on.
Tom: At 4 am? No.
Maya: I'm the only night baker at Elm Street now, so it's just me and the radio.
Tom: They still haven't raised the night rate?
Maya: No. That's why I'm posting my pay.`

/** Three files for one anonymous post about pay. None of them says whose payslip it is. Together they do. */
export async function mixSample(): Promise<Blob[]> {
  const post = paint(430, '#eef1f0', (c) => card(c, 28, 104, 724, 290, '#fff'), [
    { t: 'Pay talk', x: 48, y: 66, size: 36, bold: true },
    { t: 'What do night shifts pay near you?', x: 56, y: 172, size: 30, bold: true },
    { t: 'Post your payslip, but hide your name.', x: 56, y: 232 },
    { t: '214 replies', x: 56, y: 340, color: '#6c6c76' },
  ])
  return [new Blob([samplePayslip()], { type: 'application/pdf' }), new Blob([CHAT], { type: 'text/plain' }), await toBlob(post)]
}
