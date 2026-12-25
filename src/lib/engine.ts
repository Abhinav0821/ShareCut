import type { Draft, Finding, Verdict } from '../../shared/types.ts'
import { CLAIMS, judgeCustom } from './claims.ts'
import { localStranger } from './stranger.ts'
import { acrossImages } from './together.ts'

/** Both referees speak this interface; the negotiation does not know or care which one it has. */
export interface Engine {
  name: 'device' | 'gemini'
  attack(draft: Draft, signal?: AbortSignal): Promise<Finding[]>
  judge(draft: Draft, signal?: AbortSignal): Promise<Verdict>
}

export const deviceEngine: Engine = {
  name: 'device',
  attack: async (d) => localStranger(d),
  judge: async (d) => {
    const verdict = (CLAIMS.find((c) => c.label === d.claim)?.judge ?? judgeCustom)(d)
    if (!d.evidence?.length) return verdict
    const missing = d.evidence.filter((id) => !d.items.some((item) => item.id === id && item.text !== null))
    if (missing.length) return {
      satisfied: false, say: 'Part of your selection is covered.', reliedOn: d.evidence,
      needs: missing.map((id) => ({ id, why: 'you selected it as evidence' })),
    }
    if (d.claim === 'what was said') return {
      satisfied: true, say: 'Your selected words are visible. Check that they include enough context.',
      reliedOn: d.evidence, needs: [],
    }
    return { ...verdict, reliedOn: [...new Set([...verdict.reliedOn, ...d.evidence])] }
  },
}

export class RefereeError extends Error {}

/** Every probe must be a subset of the exact draft the user reviewed. */
export function approvedEngine(approved: Draft): Engine {
  const allowed = new Map(approved.items.map((item) => [item.id, item]))
  const verify = (draft: Draft) => {
    if (draft.audience !== approved.audience || draft.pdf !== approved.pdf || String(draft.files) !== String(approved.files) || draft.claim !== approved.claim ||
        draft.items.some((item) => {
          const source = allowed.get(item.id)
          return !source || item.image !== source.image || item.row !== source.row ||
            item.kind !== source.kind || (item.text !== null && item.text !== source.text)
        })) {
      throw new RefereeError('The visible words changed. Review them before asking Gemini again.')
    }
    return draft
  }
  return {
    name: 'gemini',
    attack: (draft, signal) => geminiEngine.attack(verify(draft), signal),
    judge: (draft, signal) => geminiEngine.judge(verify(draft), signal),
  }
}

export async function ask<T>(path: string, draft: object, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft), signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new RefereeError('The Gemini referees could not be reached.')
  }
  const body = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) throw new RefereeError(body.error ?? 'The Gemini referees could not answer.')
  return body
}

export const geminiEngine: Engine = {
  name: 'gemini',
  // Rules and model miss different things, and the rules are free, so the Stranger gets both.
  attack: async (d, s) => {
    const { findings } = await ask<{ findings: Finding[] }>('/api/stranger', d, s)
    // A link between screenshots and a clue inside one of them are handled differently, so neither stands in for the other.
    const same = (f: Finding, g: Finding) => g.category === f.category && acrossImages(f, d.items) === acrossImages(g, d.items) && g.clues.some((c) => f.clues.includes(c))
    const rules = localStranger(d)
    // When both find the same link, the rule's wording stays: it says what connects the two pictures.
    const links = rules.filter((f) => acrossImages(f, d.items))
    const model = findings.filter((f) => !links.some((l) => same(f, l)))
    return [...model, ...rules.filter((f) => links.includes(f) || !model.some((g) => same(f, g)))]
  },
  judge: (d, s) => ask<Verdict>('/api/recipient', d, s),
}

export async function geminiAvailable(): Promise<boolean> {
  try {
    const res = await fetch('/api/health')
    return res.ok && (await res.json() as { gemini: boolean }).gemini
  } catch { return false }
}
