import type { Audience, Draft, Kind } from '../../shared/types.ts'
import { hasRawIdentifier } from '../../shared/patterns.ts'

import type { Look } from './wallpaper.ts'

export interface Box { x: number; y: number; w: number; h: number }
/** Something the device could not settle by itself, so the user is asked to look. */
export type Doubt = 'contact' | 'currency' | 'amount' | 'message'
export interface Word {
  text: string; conf: number; box: Box; doubt?: Doubt
  /** Another reading saw a rupee sign: in front of this number, or where its first digit was read. */
  rupee?: 'before' | 'inside'
}
/** Words that sit together on one visual row. */
export interface Segment { row: number; words: Word[]; box: Box }
export interface Region {
  image?: number; id: string; kind: Kind; text: string; row: number; box: Box
  doubt?: Doubt
  /** Only for the artwork behind a chat: the messages and pictures it goes around. It is never covered by itself. */
  around?: Box[]
  /** The colours of that artwork, to notice the same one behind another chat. It never leaves the device. */
  look?: Look
}

export const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x, y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  }
}

export const KIND_LABEL: Record<Kind, string> = {
  name: 'Name', phone: 'Phone', email: 'Email', address: 'Address', place: 'Place', order: 'Order no.',
  tracking: 'Tracking', card: 'Card', account: 'Account no.', secret: 'Secret', username: 'Username',
  link: 'Link', ip: 'IP address', amount: 'Amount', balance: 'Balance', date: 'Date', time: 'Time',
  error: 'Error', text: 'Text', unclear: 'Unreadable', picture: 'Picture', manual: 'Your cover',
}

/** Follows an amount whose currency sign could not be read. The reviewers must not guess it. */
export const UNSURE_CURRENCY = '(currency unclear)'

/** Never uncovered without the user saying so, whatever a referee asks for. */
export const GUARDED: ReadonlySet<Kind> = new Set<Kind>([
  'card', 'secret', 'phone', 'email', 'address', 'account', 'name', 'balance', 'unclear', 'picture', 'manual',
])

const COVER: Record<Audience, Kind[]> = {
  support: ['ip', 'username'],
  office: ['ip', 'username', 'order', 'tracking', 'link'],
  friends: ['ip', 'username', 'order', 'tracking'],
  work: ['username', 'order', 'tracking'],
  public: ['ip', 'username', 'order', 'tracking', 'link'],
}

/** First pass: decided entirely on the device, before any referee sees a thing. */
export function firstPass(regions: Region[], audience: Audience): Set<string> {
  const cover = new Set<Kind>([...GUARDED, ...COVER[audience]])
  return new Set(regions.filter((r) => cover.has(r.kind) && !r.around).map((r) => r.id))
}

/**
 * The only thing a referee ever receives. Covered text becomes null. If the user chose to leave a raw
 * email, card or key visible, the referee learns that it is visible but not its value.
 */
export function toDraft(regions: Region[], hidden: ReadonlySet<string>, audience: Audience, claim: string, evidence?: ReadonlySet<string>, pdf = false, files?: number[]): Draft {
  return {
    audience, claim, ...(pdf && { pdf }), ...(files && { files }), ...(evidence?.size ? { evidence: [...evidence] } : {}),
    items: regions.filter((r) => r.kind !== 'manual' && !r.around).map((r) => ({
      ...(r.image ? { image: r.image } : {}), id: r.id, row: r.row, kind: r.kind,
      text: hidden.has(r.id) ? null
        : hasRawIdentifier(r.text) ? `(${KIND_LABEL[r.kind].toLowerCase()} visible)`
        : r.doubt === 'currency' ? `${r.text} ${UNSURE_CURRENCY}`
        : r.text.slice(0, 600),
    })),
  }
}
