// Self-hosts the OCR engine and the PDF reader's data so the browser never fetches them from a third party.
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
// The browser fetches Hindi only when a picture seems to hold some.
for (const lang of ['eng', 'hin']) cpSync(join(root(`@tesseract.js-data/${lang}`), `4.0.0_best_int/${lang}.traineddata.gz`), join(out, `${lang}.traineddata.gz`))

// Fonts, character maps and decoders that some PDFs need. Each file is fetched only when a PDF asks for it.
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(join(root('pdfjs-dist'), dir), join('public/pdf', dir), { recursive: true })
