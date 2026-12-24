// Self-hosts the OCR engine so the browser never fetches it from a third party.
import { cpSync, mkdirSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const root = (name) => dirname(require.resolve(`${name}/package.json`))
const out = 'public/ocr'
mkdirSync(out, { recursive: true })
cpSync(join(root('tesseract.js'), 'dist/worker.min.js'), join(out, 'worker.min.js'))
const core = root('tesseract.js-core')
for (const f of readdirSync(core)) if (f.endsWith('lstm.wasm.js')) cpSync(join(core, f), join(out, f))
cpSync(join(root('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'), join(out, 'eng.traineddata.gz'))
