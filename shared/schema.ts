import { z } from 'zod'
import { AUDIENCES, CATEGORIES, KINDS } from './types.ts'

const id = z.string().regex(/^[a-z]\d{1,4}$/)

export const DraftSchema = z.object({
  audience: z.enum(AUDIENCES),
  claim: z.string().trim().min(1).max(200),
  evidence: z.array(id).max(400).optional(),
  items: z.array(z.object({
    id,
    row: z.number().int().min(0).max(5000),
    kind: z.enum(KINDS),
    text: z.string().max(600).nullable(),
  })).min(1).max(400),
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
