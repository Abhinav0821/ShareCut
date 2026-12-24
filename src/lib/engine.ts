import type { Draft, Finding, Verdict } from '../../shared/types.ts'
import { CLAIMS, judgeCustom } from './claims.ts'
import { localStranger } from './stranger.ts'

/** Both referees speak this interface; the negotiation does not know or care which one it has. */
export interface Engine {
  name: 'device' | 'gemini'
  attack(draft: Draft, signal?: AbortSignal): Promise<Finding[]>
  judge(draft: Draft, signal?: AbortSignal): Promise<Verdict>
}

export const deviceEngine: Engine = {
  name: 'device',
  attack: async (d) => localStranger(d),
  judge: async (d) => (CLAIMS.find((c) => c.label === d.claim)?.judge ?? judgeCustom)(d),
}

export class RefereeError extends Error {}

async function ask<T>(path: string, draft: Draft, signal?: AbortSignal): Promise<T> {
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
    const said = (f: Finding) => findings.some((g) => g.category === f.category && g.clues.some((c) => f.clues.includes(c)))
    return [...findings, ...localStranger(d).filter((f) => !said(f))]
  },
  judge: (d, s) => ask<Verdict>('/api/recipient', d, s),
}

export async function geminiAvailable(): Promise<boolean> {
  try {
    const res = await fetch('/api/health')
    return res.ok && (await res.json() as { gemini: boolean }).gemini
  } catch { return false }
}
