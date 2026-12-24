/** Fixed-window limiter. Per process, which suits a single small instance. */
export function rateLimiter(max: number, windowMs: number, now = Date.now) {
  const hits = new Map<string, { n: number; reset: number }>()
  return (key: string): number => {
    const t = now()
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k)
    const h = hits.get(key)
    if (!h || h.reset <= t) { hits.set(key, { n: 1, reset: t + windowMs }); return 0 }
    return ++h.n > max ? Math.ceil((h.reset - t) / 1000) : 0
  }
}

/** Shares identical in-flight questions and remembers answers briefly, in memory only. */
export function answerCache<T>(max: number, ttlMs: number, now = Date.now) {
  const map = new Map<string, { at: number; value: Promise<T> }>()
  return (key: string, make: () => Promise<T>): Promise<T> => {
    const hit = map.get(key)
    if (hit && now() - hit.at < ttlMs) return hit.value
    const value = make()
    map.delete(key)
    map.set(key, { at: now(), value })
    value.catch(() => { if (map.get(key)?.value === value) map.delete(key) })
    for (const [k, v] of map) { if (map.size > max || now() - v.at >= ttlMs) map.delete(k); else break }
    return value
  }
}
