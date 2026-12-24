import { acceptShares } from './lib/shared.ts'
import '@fontsource-variable/familjen-grotesk'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App.tsx'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)
acceptShares()
