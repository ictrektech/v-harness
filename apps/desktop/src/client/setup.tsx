/** Mount the setup wizard React renderer before Electron reveals its window. */
import '@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { SetupWizardPage } from './SetupWizardPage.tsx'
import type { SetupApi } from '../setup-wizard-api.ts'

declare global {
  interface Window {
    dshSetup: SetupApi
  }
}

const container = document.getElementById('root')
if (container === null) throw new Error('desktop setup: missing React root')
const root = createRoot(container)
flushSync(() => { root.render(<SetupWizardPage api={window.dshSetup} />) })
window.addEventListener('pagehide', () => { root.unmount() }, { once: true })
