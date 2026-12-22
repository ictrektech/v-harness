import { useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './VosHostsSection.module.css'

interface DesktopVosBridge {
  openHosts(): Promise<void>
  openMiniSkydive(): Promise<void>
}

function desktopVosBridge(): DesktopVosBridge | undefined {
  const carrier = (globalThis as typeof globalThis & {
    dshDesktop?: { desktopVos?: DesktopVosBridge }
  }).dshDesktop
  return carrier?.desktopVos
}

/**
 * Render the desktop VOS entry: open the host manager and MiniSkydive windows.
 * @param props - localized copy for this section.
 * @returns the settings section.
 */
export function DesktopVosSection({ t }: PropsLocale<'settings.vh-hosts'>) {
  const bridge = desktopVosBridge()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  if (bridge === undefined) return <p role="alert">{t('unavailable')}</p>

  const run = async (kind: string, open: () => Promise<void>): Promise<void> => {
    setBusy(kind)
    setError(undefined)
    try {
      await open()
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : undefined
      setError(detail === undefined || detail === '' ? t('actionFailed') : `${t('actionFailed')} ${detail}`)
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <section className={css.section}>
      <p className={css.description}>{t('description')}</p>
      <div className={css.actions}>
        <button type="button" disabled={busy !== undefined} onClick={() => { void run('hosts', () => bridge.openHosts()) }}>
          {t('openHosts')}
        </button>
        <button type="button" disabled={busy !== undefined} onClick={() => { void run('mini', () => bridge.openMiniSkydive()) }}>
          {t('openMiniSkydive')}
        </button>
      </div>
      {error !== undefined ? <p role="alert">{error}</p> : null}
    </section>
  )
}
