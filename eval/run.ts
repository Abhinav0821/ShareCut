import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import type { Result } from './bench.ts'

/** `npm run eval -- gemini 10` runs the first 10 cases through a local server with a Gemini key. */
const gemini = process.argv[2] === 'gemini'
const limit = Number(process.argv[3] ?? 40)
const PAGES = gemini ? 6 : 4
const vite = await createServer({ server: { port: Number(process.env.EVAL_PORT ?? 5199) }, logLevel: 'error' })
await vite.listen()
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
const results = (await Promise.all(Array.from({ length: PAGES }, async (_, i) => {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`http://localhost:${process.env.EVAL_PORT ?? 5199}/eval/index.html`)
  await page.waitForFunction(() => 'run' in window)
  return page.evaluate(([p, n, g, l]) => (window as unknown as { run(...a: unknown[]): Promise<Result[]> }).run(p, n, g, l), [i, PAGES, gemini, limit] as const)
}))).flat()
await browser.close()
await vite.close()

const systems = { 'Format matching only': 'formats', 'ShareCut, first pass': 'firstPass', 'ShareCut, after the referees': 'sharecut' } as const
const pct = (n: number, d: number) => `${n}/${d} (${Math.round((n / d) * 100)}%)`
let md = `# Benchmark\n\n${results.length} synthetic screenshots, ${gemini ? `Gemini referees plus the on-device rules (${process.env.SHARECUT_MODELS ?? 'gemini-3.8-flash'}). Regenerate with \`npm run eval -- gemini\` while the server is running` : 'on-device rules engine. Regenerate with \`npm run eval\`'}.\n\n| | Identifiers hidden | Indirect clues hidden | Proof kept |\n|---|---|---|---|\n`
for (const [name, key] of Object.entries(systems)) {
  const all = results.flatMap((r) => r[key])
  const cell = (role: string, ok: (c: number) => boolean) => { const x = all.filter((t) => t.role === role); return pct(x.filter((t) => ok(t.covered)).length, x.length) }
  md += `| ${name} | ${cell('secret', (c) => c >= 0.9)} | ${cell('clue', (c) => c >= 0.9)} | ${cell('evidence', (c) => c <= 0.1)} |\n`
}
md += `\n## What ShareCut missed\n\n`
const misses = results.flatMap((r) => r.sharecut.filter((t) => (t.role === 'evidence' ? t.covered > 0.1 : t.covered < 0.9)).map((t) => `- ${r.id}: ${t.role} “${t.text}”`))
md += misses.length ? misses.join('\n') : 'Nothing in this set.'
md += `\n\n## How to read this\n\n- An item counts as hidden when at least 90% of its width is covered, and as kept when at most 10% is.\n- The screenshots and the rules were written by the same people, so treat these as a regression test and not as real-world accuracy. The on-device rules were extended after its misses were known, so a full score here shows that nothing broke, not that nothing can be missed. On 20 new phrases the rules had never seen, 18 were found.\n- "Format matching only" is our own stand-in for a category-based redactor, not a measurement of any product.\n`
writeFileSync(gemini ? (process.env.EVAL_OUT ?? 'eval/RESULTS-GEMINI.md') : 'eval/RESULTS.md', md)
console.log(md)
