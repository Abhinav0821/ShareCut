import type { Audience, Draft, Kind } from '../../shared/types.ts'
import { hasRawIdentifier } from '../../shared/patterns.ts'

export interface Box { x: number; y: number; w: number; h: number }
export interface Word { text: string; conf: number; box: Box }
/** Words that sit together on one visual row. */
export interface Segment { row: number; words: Word[]; box: Box }
export interface Region { image?: number; id: string; kind: Kind; text: string; row: number; box: Box }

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
  if (audience === 'friends') cover.delete('name')
  return new Set(regions.filter((r) => cover.has(r.kind)).map((r) => r.id))
}

/**
 * The only thing a referee ever receives. Covered text becomes null. If the user chose to leave a raw
 * email, card or key visible, the referee learns that it is visible but not its value.
 */
export function toDraft(regions: Region[], hidden: ReadonlySet<string>, audience: Audience, claim: string, evidence?: ReadonlySet<string>, pdf = false, files?: number[]): Draft {
  return {
    audience, claim, ...(pdf && { pdf }), ...(files && { files }), ...(evidence?.size ? { evidence: [...evidence] } : {}),
    items: regions.filter((r) => r.kind !== 'manual').map((r) => ({
      ...(r.image ? { image: r.image } : {}), id: r.id, row: r.row, kind: r.kind,
      text: hidden.has(r.id) ? null
        : hasRawIdentifier(r.text) ? `(${KIND_LABEL[r.kind].toLowerCase()} visible)`
        : r.text.slice(0, 600),
    })),
  }
}
