export type Role = 'secret' | 'clue' | 'evidence' | 'plain'
interface T { t: string; x: number; y: number; size?: number; bold?: boolean; color?: string; right?: boolean; role?: Role; mono?: boolean }
export interface Mark { text: string; role: Role }
export interface Sample { id: string; title: string; draw: () => HTMLCanvasElement }

const W = 780

/** Draws a believable screenshot. `role` is ground truth for the benchmark and is never used by the app. */
export function paint(height: number, bg: string, shapes: (c: CanvasRenderingContext2D) => void, texts: T[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = height
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = bg
  c.fillRect(0, 0, W, height)
  shapes(c)
  c.textBaseline = 'alphabetic'
  for (const t of texts) {
    c.font = `${t.bold ? 700 : 400} ${t.size ?? 26}px ${t.mono ? 'Menlo, Consolas, monospace' : 'Helvetica, Arial, sans-serif'}`
    c.fillStyle = t.color ?? '#1d1d22'
    c.textAlign = t.right ? 'right' : 'left'
    c.fillText(t.t, t.x, t.y)
  }
  return canvas
}

export const card = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, r = 20) => {
  c.fillStyle = fill
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}

const grey = '#6c6c76'

export const SAMPLES: Sample[] = [
  {
    id: 'order', title: 'A double charge',
    draw: () => paint(1180, '#f3f3f6', (c) => {
      card(c, 0, 0, W, 190, '#ffffff', 0)
      card(c, 28, 216, W - 56, 300, '#ffffff')
      card(c, 28, 540, W - 56, 270, '#ffffff')
      card(c, 28, 834, W - 56, 310, '#ffffff')
    }, [
      { t: 'Harbour Noodle Co.', x: 48, y: 76, size: 38, bold: true },
      { t: 'Elm Street branch', x: 48, y: 118, color: grey },
      { t: 'Order HNC-48213', x: 48, y: 160 },
      { t: 'Delivered 8:42 PM', x: W - 48, y: 160, right: true, color: '#1c7a45' },
      { t: 'Miso ramen', x: 56, y: 272 }, { t: '$14.50', x: W - 56, y: 272, right: true },
      { t: 'Pork gyoza', x: 56, y: 322 }, { t: '$7.90', x: W - 56, y: 322, right: true },
      { t: 'Delivery fee', x: 56, y: 372 }, { t: '$2.50', x: W - 56, y: 372, right: true },
      { t: 'Total', x: 56, y: 462, size: 32, bold: true }, { t: '$24.90', x: W - 56, y: 462, size: 32, bold: true, right: true },
      { t: 'Payments', x: 56, y: 598, size: 30, bold: true },
      { t: 'Card charged', x: 56, y: 662 }, { t: '$24.90', x: W - 56, y: 662, bold: true, right: true },
      { t: 'Card charged', x: 56, y: 716 }, { t: '$24.90', x: W - 56, y: 716, bold: true, right: true },
      { t: 'Visa ending in 7716', x: 56, y: 770, color: grey },
      { t: 'Deliver to', x: 56, y: 888, color: grey },
      { t: 'Maya Fernandes', x: 56, y: 932, bold: true },
      { t: '48 Juniper Lane, Apt 3B', x: 56, y: 976 },
      { t: 'Portland, OR 97214', x: 56, y: 1020 },
      { t: '(503) 555-0142', x: 56, y: 1064 },
      { t: 'Note: leave at the blue gate', x: 56, y: 1112, color: grey },
    ]),
  },
  {
    id: 'error', title: 'A crash report',
    draw: () => paint(820, '#ffffff', (c) => {
      card(c, 0, 0, W, 84, '#e9e9ee', 0)
      card(c, 28, 250, W - 56, 380, '#f5f5f8')
    }, [
      { t: 'Ledgerly', x: 40, y: 54, size: 28, bold: true },
      { t: 'Upload failed', x: 40, y: 156, size: 40, bold: true, color: '#b3261e' },
      { t: 'Signed in as noor.haddad@brightdesk.example', x: 40, y: 206, size: 24, color: grey },
      { t: 'Error: connection refused (status 502)', x: 52, y: 306, size: 23, mono: true },
      { t: 'at upload (sync.js:118)', x: 52, y: 356, size: 23, mono: true },
      { t: 'file: /Users/noorhaddad/taxes/2026.pdf', x: 52, y: 406, size: 23, mono: true },
      { t: 'host: 10.24.8.117:8443', x: 52, y: 456, size: 23, mono: true },
      { t: 'key: sk_live_9fQ2xT7bLm4Rz81K', x: 52, y: 506, size: 23, mono: true },
      { t: '2026-12-18 14:07:33', x: 52, y: 580, size: 23, mono: true, color: grey },
      { t: 'Version 4.2.1', x: 40, y: 700, size: 24, color: grey },
      { t: 'Try again', x: 40, y: 764, size: 28, bold: true },
    ]),
  },
  {
    id: 'chat', title: 'A group chat',
    draw: () => paint(1060, '#eef1f0', (c) => {
      card(c, 0, 0, W, 120, '#ffffff', 0)
      card(c, 32, 160, 560, 150, '#ffffff', 24)
      card(c, 32, 340, 620, 150, '#ffffff', 24)
      card(c, 188, 520, 560, 110, '#cfe8ff', 24)
      card(c, 32, 660, 640, 150, '#ffffff', 24)
      card(c, 188, 840, 560, 150, '#cfe8ff', 24)
    }, [
      { t: 'Weekend meetup', x: 40, y: 74, size: 34, bold: true },
      { t: 'Omar', x: 60, y: 204, size: 24, bold: true, color: '#8a3b12' },
      { t: 'The meetup moved to 7 PM.', x: 60, y: 248 }, { t: '7:14 PM', x: 60, y: 288, size: 21, color: grey },
      { t: 'Priya', x: 60, y: 384, size: 24, bold: true, color: '#1b5e8c' },
      { t: 'Use the gate by my apartment.', x: 60, y: 428 }, { t: '7:16 PM', x: 60, y: 468, size: 21, color: grey },
      { t: 'See you there!', x: 216, y: 570 }, { t: '7:20 PM', x: 216, y: 610, size: 21, color: grey },
      { t: 'Omar', x: 60, y: 704, size: 24, bold: true, color: '#8a3b12' },
      { t: 'My number is (415) 555-0178', x: 60, y: 748 }, { t: '7:21 PM', x: 60, y: 788, size: 21, color: grey },
      { t: 'Door code is 7734', x: 216, y: 890 }, { t: 'We meet every Friday anyway', x: 216, y: 930 },
      { t: '7:25 PM', x: 216, y: 970, size: 21, color: grey },
    ]),
  },
]

export async function documentSample() {
  const { BarcodeFormat, QRCodeWriter } = await import('@zxing/library')
  const code = new QRCodeWriter().encode('SAMPLE ONLY', BarcodeFormat.QR_CODE, 180, 180, new Map())
  return paint(420, '#ffffff', (ctx) => {
    ctx.fillStyle = '#22142a'
    for (let y = 0; y < code.getHeight(); y++) {
      for (let x = 0; x < code.getWidth(); x++) {
        if (code.get(x, y)) ctx.fillRect(552 + x, 130 + y, 1, 1)
      }
    }
  }, [
    { t: 'SAMPLE — Aadhaar demo', x: 36, y: 60, bold: true, size: 32 },
    { t: 'Name: Maya Fernandes', x: 36, y: 145 },
    { t: 'Date of birth: 12 May 1998', x: 36, y: 202 },
    { t: 'Address: 48 Juniper Lane', x: 36, y: 262 },
    { t: 'XXXX XXXX 4821', x: 36, y: 350, bold: true, size: 36 },
  ])
}

export function togetherSample() {
  const announcement = paint(390, '#eaf3f1', (ctx) => {
    card(ctx, 22, 104, 736, 245, '#fff')
  }, [
    { t: 'Film club', x: 48, y: 66, size: 36, bold: true },
    { t: 'The meeting moved to 7:30 PM', x: 48, y: 169, size: 32, bold: true },
    { t: "I’m the only one opening up", x: 48, y: 233, size: 30 },
    { t: 'See you there!', x: 48, y: 306, color: grey },
  ])
  const roster = paint(390, '#fff5dc', (ctx) => {
    card(ctx, 22, 104, 736, 245, '#fff')
  }, [
    { t: 'Film club roster', x: 48, y: 66, size: 36, bold: true },
    { t: 'Opening shift', x: 48, y: 169, size: 30, bold: true },
    { t: '7:30 PM', x: 280, y: 169, size: 30 },
    { t: 'Badge: Blue Fox', x: 492, y: 169, size: 28 },
    { t: 'Closing shift', x: 48, y: 245, size: 30 },
    { t: '10:00 PM', x: 280, y: 245, size: 30 },
    { t: 'Badge: Red Owl', x: 492, y: 245, size: 28 },
    { t: 'Contact: (503) 555-0142', x: 48, y: 310, color: grey },
  ])
  return [announcement, roster]
}
