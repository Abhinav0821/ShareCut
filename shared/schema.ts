import { z } from 'zod'
import { AUDIENCES, CATEGORIES, KINDS, MAX_ITEMS, TEXT_AUDIENCES } from './types.ts'

const id = z.string().regex(/^[a-z]\d{1,4}$/)

export const DraftSchema = z.object({
  pdf: z.boolean().optional(),
  files: z.array(z.number().int().min(1).max(10)).max(10).optional(),
  audience: z.enum(AUDIENCES),
  claim: z.string().trim().min(1).max(200),
  evidence: z.array(id).max(MAX_ITEMS).optional(),
  items: z.array(z.object({
    id,
    image: z.number().int().min(1).max(10).optional(),
    row: z.number().int().min(0).max(10000),
    kind: z.enum(KINDS),
    text: z.string().max(600).nullable(),
  })).min(1).max(MAX_ITEMS),
})

export const FindingsSchema = z.object({
  findings: z.array(z.object({
    category: z.enum(CATEGORIES),
    claim: z.string(),
    confidence: z.number(),
    clues: z.array(z.string()),
  })),
})

export const VerdictSchema = z.object({
  satisfied: z.boolean(),
  say: z.string(),
  reliedOn: z.array(z.string()),
  needs: z.array(z.object({ id: z.string(), why: z.string() })),
})

export const TextDraftSchema = z.object({
  audience: z.enum(TEXT_AUDIENCES),
  claim: z.string().trim().min(1).max(200),
  messages: z.array(z.object({
    id,
    speaker: z.string().max(80).nullable(),
    text: z.string().max(20_000),
    was: z.string().max(20_000).optional(),
    locked: z.boolean().optional(),
  })).min(1).max(400),
})

export const TextFindingsSchema = z.object({
  findings: z.array(z.object({
    category: z.enum(CATEGORIES),
    claim: z.string(),
    confidence: z.number(),
    clues: z.array(z.object({ id: z.string(), quote: z.string(), instead: z.string() })),
  })),
})

export const TextVerdictSchema = z.object({
  satisfied: z.boolean(),
  say: z.string(),
  changes: z.array(z.object({ id: z.string(), why: z.string() })),
})
