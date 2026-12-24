import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import { createGemini, geminiAgents } from './agents.ts'
import { createApp } from './app.ts'
import { createBudget } from './budget.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const env = process.env
const models = (env.SHARECUT_MODELS || 'gemini-3.8-flash,gemini-helium,gemini-3.5-flash-lite').split(',').map((m) => m.trim())
const number = (v: string | undefined, fallback: number) => (v && Number.isFinite(Number(v)) ? Number(v) : fallback)

const budget = createBudget({
  daily: number(env.DAILY_BUDGET_USD, 1),
  total: number(env.TOTAL_BUDGET_USD, 8),
  file: env.BUDGET_FILE || '.data/spend.json',
})
const agents = env.GEMINI_API_KEY ? geminiAgents(createGemini(env.GEMINI_API_KEY), models, budget) : null
const proxies = number(env.TRUST_PROXY, 0)

const app = createApp(agents, {
  perMinute: number(env.CHECKS_PER_MINUTE, 40),
  // Only trust X-Forwarded-For entries appended by our own proxies.
  ip: (c) => (proxies > 0 && c.req.header('x-forwarded-for')?.split(',').at(-proxies)?.trim()) || getConnInfo(c).remote.address || 'unknown',
})
app.use('/assets/*', async (c, next) => { await next(); if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable') })
for (const path of ['/ocr/*', '/pdf/*']) app.use(path, async (c, next) => { await next(); if (c.res.ok) c.header('Cache-Control', 'public, max-age=604800') })
// The page itself must be rechecked on every visit, or browsers keep showing an old version after a deploy.
// Its scripts and styles have content-hashed names, so they can still be cached for a year.
app.use('*', async (c, next) => {
  await next()
  if (c.res.headers.get('content-type')?.includes('text/html') || c.req.path === '/sw.js') c.header('Cache-Control', 'no-cache')
})
// The share menu is handled on the phone. If that part is missing, the upload is dropped unread.
app.post('/share-target', (c) => c.redirect('/?shared=failed', 303))
app.use('*', serveStatic({ root: './dist' }))

serve({ fetch: app.fetch, port: number(env.PORT, 8787) }, ({ port }) =>
  console.log(`ShareCut on http://localhost:${port} (${agents ? `Gemini referees: ${models.join(', then ')}` : 'on-device referees only'})`))
