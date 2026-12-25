export const KINDS = [
  'name', 'phone', 'email', 'address', 'place', 'order', 'tracking', 'card', 'account', 'secret',
  'username', 'link', 'ip', 'amount', 'balance', 'date', 'time', 'error', 'text', 'unclear', 'picture', 'manual',
] as const
export type Kind = (typeof KINDS)[number]

export const AUDIENCES = ['support', 'office', 'friends', 'work', 'public'] as const
export type Audience = (typeof AUDIENCES)[number]

export const CATEGORIES = [
  'identity', 'contact', 'home_location', 'routine', 'workplace', 'finances', 'account_takeover', 'relationships', 'health',
] as const
export type Category = (typeof CATEGORIES)[number]

/** The most regions a referee is asked about at once. */
export const MAX_ITEMS = 600

/** One region as the referees see it. `text` is null whenever the region is covered. */
export interface DraftItem {
  /** Which screenshot of a pair, page of a PDF, or page of a mixed set. Missing means the first. */
  image?: number
  id: string
  row: number
  kind: Kind
  text: string | null
}

export interface Draft {
  /** The items are pages of one file and not separate screenshots. */
  pdf?: boolean
  /** For a mixed set: which file each image or page belongs to, in order. */
  files?: number[]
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

/** ShareCut Text. An AI assistant is a reader of its own, so the list differs from the one for pictures. */
export const TEXT_AUDIENCES = ['public', 'ai', 'work', 'support', 'friends'] as const
export type TextAudience = (typeof TEXT_AUDIENCES)[number]

export interface TextMessage {
  id: string
  speaker: string | null
  text: string
  /** The wording before the user's edit, with the same replacements. Present only when the message was edited. */
  was?: string
  /** The user needs these exact words, so no rewording may be suggested. */
  locked?: boolean
}
export interface TextDraft { audience: TextAudience; claim: string; messages: TextMessage[] }

/** A stretch of a message, and a less revealing wording for it if there is one. */
export interface TextClue { id: string; quote: string; instead: string }
export interface TextFinding { category: Category; claim: string; confidence: number; clues: TextClue[] }
export interface TextVerdict { satisfied: boolean; say: string; changes: { id: string; why: string }[] }
