import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import { createGemini, geminiAgents } from './agents.ts'
import { createApp } from './app.ts'
import { createBudget, type Price } from './budget.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

/** Paid-tier prices. The 3.8 Flash price is the one that applies from January 2027. */
const PRICES: Record<string, Price> = {
  'gemini-helium': { input: 1.5, output: 7.5 },
  'gemini-3.8-flash': { input: 1.5, output: 7.5 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
}
const env = process.env
const model = env.SHARECUT_MODEL || 'gemini-3.8-flash'
const number = (v: string | undefined, fallback: number) => (v && Number.isFinite(Number(v)) ? Number(v) : fallback)

const budget = createBudget({
  price: PRICES[model] ?? { input: 5, output: 25 }, // unknown models are assumed to be expensive
  daily: number(env.DAILY_BUDGET_USD, 1),
  total: number(env.TOTAL_BUDGET_USD, 8),
  file: env.BUDGET_FILE || '.data/spend.json',
})
const agents = env.GEMINI_API_KEY ? geminiAgents(createGemini(env.GEMINI_API_KEY), model, budget) : null
const proxies = number(env.TRUST_PROXY, 0)

const app = createApp(agents, {
  perMinute: number(env.CHECKS_PER_MINUTE, 40),
  // Only trust X-Forwarded-For entries appended by our own proxies.
  ip: (c) => (proxies > 0 && c.req.header('x-forwarded-for')?.split(',').at(-proxies)?.trim()) || getConnInfo(c).remote.address || 'unknown',
})
app.use('/assets/*', async (c, next) => { await next(); if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable') })
app.use('/ocr/*', async (c, next) => { await next(); if (c.res.ok) c.header('Cache-Control', 'public, max-age=604800') })
app.use('*', serveStatic({ root: './dist' }))

serve({ fetch: app.fetch, port: number(env.PORT, 8787) }, ({ port }) =>
  console.log(`ShareCut on http://localhost:${port} (${agents ? `Gemini referees: ${model}` : 'on-device referees only'})`))
