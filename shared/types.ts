export const KINDS = [
  'name', 'phone', 'email', 'address', 'place', 'order', 'tracking', 'card', 'account', 'secret',
  'username', 'link', 'ip', 'amount', 'balance', 'date', 'time', 'error', 'text', 'unclear', 'picture', 'manual',
] as const
export type Kind = (typeof KINDS)[number]

export const AUDIENCES = ['support', 'friends', 'work', 'public'] as const
export type Audience = (typeof AUDIENCES)[number]

export const CATEGORIES = [
  'identity', 'contact', 'home_location', 'routine', 'workplace', 'finances', 'account_takeover', 'relationships', 'health',
] as const
export type Category = (typeof CATEGORIES)[number]

/** One region as the referees see it. `text` is null whenever the region is covered. */
export interface DraftItem {
  image?: 1 | 2
  id: string
  row: number
  kind: Kind
  text: string | null
}

export interface Draft {
  audience: Audience
  claim: string
  evidence?: string[]
  items: DraftItem[]
}

/** Something the Stranger worked out. */
export interface Finding {
  /** A tested cover for a cross-image finding, supplied by the client. */
  suggested?: string
  category: Category
  claim: string
  confidence: number
  clues: string[]
}

/** The Recipient's answer to "does this copy still prove the point?" */
export interface Verdict {
  satisfied: boolean
  say: string
  reliedOn: string[]
  needs: { id: string; why: string }[]
}
