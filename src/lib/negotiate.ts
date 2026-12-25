import type { Audience, Category, Finding, Kind, Verdict } from '../../shared/types.ts'
import { acrossImages, sourceOf } from './together.ts'
import type { Engine } from './engine.ts'
import { GUARDED, KIND_LABEL, firstPass, toDraft, type Region } from './model.ts'

export interface Move { id: string; action: 'cover' | 'uncover'; why: string }
export interface Round {
  hidden: ReadonlySet<string>
  findings: Finding[]
  verdict: Verdict
  /** What was changed after reading this round's answers. Empty in the final round. */
  moves: Move[]
}
export interface Outcome {
  rounds: Round[]
  hidden: ReadonlySet<string>
  verdict: Verdict
  /** Still inferable, because the Recipient needs the very thing that gives it away. */
  tradeoffs: Finding[]
  /** Guarded regions the Recipient asked for. Only the user may uncover these. */
  requests: { id: string; why: string }[]
}

const MAX_ROUNDS = 4
const MAX_PROBES = 5
const THRESHOLD = 0.5

/** Things the audience already knows are not leaks. */
const KNOWN: Record<Audience, Category[]> = {
  support: ['identity'], office: ['identity', 'workplace'], friends: ['identity', 'relationships'], work: ['workplace', 'identity'], public: [],
}

/** What covering a region costs the reader: scraps are cheap, evidence is dear. */
const COST: Partial<Record<Kind, number>> = { place: 1, time: 1, order: 1, tracking: 1, ip: 1, username: 1, name: 1, date: 2, link: 2, text: 3, amount: 6, error: 6 }
const cost = (r: Region) => COST[r.kind] ?? 1

export const relevant = (findings: Finding[], audience: Audience, visible: (id: string) => boolean): Finding[] =>
  findings
    .filter((f) => f.confidence >= THRESHOLD && !KNOWN[audience].includes(f.category))
    // A referee may only cite regions it could actually see.
    .map((f) => ({ ...f, clues: f.clues.filter(visible) }))
    .filter((f) => f.clues.length > 0)

/**
 * The same inference is considered still alive if its category survives on any of the same clues.
 * A link between two screenshots only survives as another link: a clue left in one image is a separate finding.
 */
const survives = (f: Finding, after: Finding[], regions: Region[]) => {
  const linked = acrossImages(f, regions)
  return after.some((g) => g.category === f.category && g.clues.some((c) => f.clues.includes(c)) && (!linked || acrossImages(g, regions)))
}

export async function negotiate(opts: {
  regions: Region[]
  audience: Audience
  claim: string
  engine: Engine
  /** Regions the user has decided about by hand. The referees must not override them. */
  locked?: ReadonlySet<string>
  start?: ReadonlySet<string>
  evidence?: ReadonlySet<string>
  /** The regions are pages of one PDF. */
  pdf?: boolean
  /** For a mixed set: the file that each image belongs to. */
  files?: number[]
  signal?: AbortSignal
  onRound?: (round: Round) => void
}): Promise<Outcome> {
  const { regions, audience, claim, engine, signal, onRound } = opts
  const locked = new Set([...(opts.locked ?? []), ...(opts.evidence ?? [])])
  const byId = new Map(regions.map((r) => [r.id, r]))
  let hidden = new Set(opts.start ?? firstPass(regions, audience))
  const strangerCovered = new Set<string>()
  const rounds: Round[] = []
  const requests = new Map<string, string>()

  const draft = (mask: ReadonlySet<string>) => toDraft(regions, mask, audience, claim, opts.evidence, opts.pdf, opts.files)
  const attack = async (h: ReadonlySet<string>) =>
    relevant(await engine.attack(draft(h), signal), audience, (id) => byId.has(id) && !h.has(id))

  for (let n = 0; n < MAX_ROUNDS; n++) {
    const at = hidden
    const [findings, raw] = await Promise.all([attack(at), engine.judge(draft(at), signal)])
    signal?.throwIfAborted()
    const verdict: Verdict = {
      ...raw,
      reliedOn: raw.reliedOn.filter((id) => byId.has(id) && !at.has(id)),
      needs: raw.needs.filter((x) => at.has(x.id) && byId.has(x.id)),
    }
    if (opts.evidence?.size) {
      verdict.reliedOn = [...new Set([...verdict.reliedOn, ...opts.evidence])]
      if ([...opts.evidence].some((id) => at.has(id))) {
        verdict.satisfied = false
        verdict.say = 'Part of your selection is covered.'
      }
    }
    const moves: Move[] = []
    const next = new Set(at)
    const needed = new Set(verdict.reliedOn)

    for (const { id, why } of verdict.satisfied ? [] : verdict.needs) {
      const r = byId.get(id)!
      if (engine.name === 'gemini' || GUARDED.has(r.kind) || locked.has(id)) { requests.set(id, why); continue }
      next.delete(id)
      needed.add(id)
      moves.push({ id, action: 'uncover', why: `Recipient needs the ${KIND_LABEL[r.kind].toLowerCase()} ${why}` })
    }

    // Review a link between images explicitly. Ordinary single-image cuts remain automatic.
    const linked = findings.filter((f) => acrossImages(f, regions))
    const automatic = findings.filter((f) => !linked.includes(f))
    for (const cut of await chooseCuts(automatic, next, needed)) {
      if (next.has(cut.id)) continue
      next.add(cut.id)
      strangerCovered.add(cut.id)
      moves.push(cut)
    }

    const round: Round = { hidden: at, findings, verdict, moves: n === MAX_ROUNDS - 1 ? [] : moves }
    rounds.push(round)
    onRound?.(round)
    if (!round.moves.length) break
    hidden = next
  }

  let last = rounds.at(-1)!
  // Minimality: hand back any Stranger cut that turned out to be unnecessary.
  let restored = false
  let remaining = last.findings
  for (const id of [...strangerCovered].filter((x) => hidden.has(x)).slice(0, engine.name === 'device' ? 40 : 2)) {
    const without = new Set(hidden)
    without.delete(id)
    const after = await attack(without)
    if (after.every((finding) => survives(finding, remaining, regions))) {
      remaining = after
      hidden = without
      restored = true
    }
  }
  if (restored) {
    last = { ...last, hidden, findings: remaining, moves: [] }
    rounds[rounds.length - 1] = last
  }
  if (new Set(regions.map(sourceOf)).size > 1) {
    const protectedIds = new Set([...locked, ...last.verdict.reliedOn])
    const proposed = await suggestCovers(last.findings, regions, protectedIds, hidden, attack, engine.name === 'gemini' ? MAX_PROBES : Infinity)
    signal?.throwIfAborted()
    last = { ...last, findings: proposed }
    rounds[rounds.length - 1] = last
  }
  return {
    rounds, hidden, verdict: last.verdict, tradeoffs: last.findings,
    requests: [...requests].filter(([id]) => hidden.has(id)).map(([id, why]) => ({ id, why })),
  }

  /**
   * Counterfactual probing. For each inference, cover one suspected clue at a time and attack again.
   * A clue "breaks" an inference if the Stranger can no longer make it. Then take the cheapest set of
   * covers that breaks everything (greedy weighted set cover).
   */
  async function chooseCuts(findings: Finding[], from: ReadonlySet<string>, needed: ReadonlySet<string>): Promise<Move[]> {
    const free = (id: string) => !needed.has(id) && !locked.has(id)
    const suspects = [...new Set(findings.flatMap((f) => f.clues))].filter(free)
      .sort((a, b) => cost(byId.get(a)!) - cost(byId.get(b)!))
    const probed = engine.name === 'device' ? suspects : suspects.slice(0, MAX_PROBES)
    const breaks = new Map<string, Set<Finding>>()
    await Promise.all(probed.map(async (id) => {
      const after = await attack(new Set([...from, id]))
      breaks.set(id, new Set(findings.filter((f) => f.clues.includes(id) && !survives(f, after, regions))))
    }))
    const cuts: Move[] = []
    let open = findings
    while (open.length) {
      const best = probed
        .filter((id) => !cuts.some((c) => c.id === id))
        .map((id) => ({ id, broken: open.filter((f) => breaks.get(id)!.has(f)) }))
        .filter((x) => x.broken.length)
        .sort((a, b) => b.broken.length / cost(byId.get(b.id)!) - a.broken.length / cost(byId.get(a.id)!))[0]
      if (!best) break
      cuts.push({ id: best.id, action: 'cover', why: best.broken[0]!.claim })
      open = open.filter((f) => !best.broken.includes(f))
    }
    // No single clue was decisive: cover all the free ones together and let the next round check.
    for (const f of open) for (const id of f.clues.filter(free))
      if (!cuts.some((c) => c.id === id)) cuts.push({ id, action: 'cover', why: f.claim })
    return cuts
  }
}

/** Only offer a cut if a fresh check loses the link and finds no other link in its place. */
export async function suggestCovers(
  findings: Finding[], regions: Region[], protectedIds: ReadonlySet<string>, hidden: ReadonlySet<string>,
  attack: (mask: ReadonlySet<string>) => Promise<Finding[]>, limit = Infinity,
): Promise<Finding[]> {
  const byId = new Map(regions.map((r) => [r.id, r]))
  // Words such as "I'm the only one" single a person out and rarely matter to the reader, so they go first.
  const price = (id: string) => /\b(?:only|alone|by myself|just me)\b/i.test(byId.get(id)!.text) ? 0.5 : cost(byId.get(id)!)
  const links = findings.filter((f) => acrossImages(f, regions))
  const candidates = [...new Set(links.flatMap((f) => f.clues))]
    .filter((id) => !hidden.has(id) && !protectedIds.has(id))
    .sort((a, b) => price(a) - price(b)).slice(0, limit)
  const probes = await Promise.all(candidates.map(async (id) => {
    // A failed probe costs one suggestion, not the review that has already finished.
    const after = await attack(new Set([...hidden, id])).catch(() => undefined)
    const safe = after?.every((f) => !acrossImages(f, regions) || survives(f, findings, regions))
    const broken = safe ? links.filter((f) => f.clues.includes(id) && !survives(f, after!, regions)) : []
    return { id, broken, score: broken.length / price(id) }
  }))
  probes.sort((a, b) => b.score - a.score)
  return findings.map((f) => {
    const suggestion = probes.find((p) => p.broken.includes(f))
    return suggestion ? { ...f, suggested: suggestion.id } : f
  })
}
