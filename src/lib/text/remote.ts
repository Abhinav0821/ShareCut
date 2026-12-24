import type { TextDraft, TextFinding, TextVerdict } from '../../../shared/types.ts'
import { ask } from '../engine.ts'

export interface TextReview { findings: TextFinding[]; verdict: TextVerdict }

export async function askGemini(draft: TextDraft, approved: string, signal: AbortSignal): Promise<TextReview> {
  if (JSON.stringify(draft) !== approved) throw new Error('The text changed. Review it before asking Gemini again.')
  const [{ findings }, verdict] = await Promise.all([
    ask<{ findings: TextFinding[] }>('/api/text/stranger', draft, signal),
    ask<TextVerdict>('/api/text/recipient', draft, signal),
  ])
  return { findings, verdict }
}
