import { useCallback, useState } from 'react'
import {
  Button,
  IconEyeOutlineMedium,
  IconEyeOutlineRegular,
  IconHubOutlineMedium,
  IconHubOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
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

type VosEntryKind = 'hosts' | 'mini'

function DesktopVosEntry({ t, kind }: PropsLocale<'settings.vh-hosts'> & { readonly kind: VosEntryKind }) {
  const bridge = desktopVosBridge()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const hosts = kind === 'hosts'
  const run = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      await (hosts ? bridge.openHosts() : bridge.openMiniSkydive())
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : undefined
      setError(detail === undefined || detail === '' ? t('actionFailed') : `${t('actionFailed')} ${detail}`)
    } finally {
      setBusy(false)
    }
  }, [bridge, hosts, t])
  const handleOpen = useCallback((): void => { void run() }, [run])
  if (bridge === undefined) return <p className={css.alert} role="alert">{t('unavailable')}</p>

  const Icon = hosts ? IconHubOutlineRegular : IconEyeOutlineRegular

  return (
    <section className={css.section} aria-label={hosts ? t('title') : t('miniTitle')}>
      <div className={css.card}>
        <div className={css.intro}>
          <span className={css.icon} aria-hidden="true"><Icon size={18} /></span>
          <div className={css.copy}>
            <h2 className={css.heading}>{hosts ? t('title') : t('miniTitle')}</h2>
            <p className={css.description}>{hosts ? t('description') : t('miniDescription')}</p>
          </div>
        </div>
        <div className={css.actions}>
          <Button variant="primary" disabled={busy} onClick={handleOpen}>
            {hosts ? t('openHosts') : t('openMiniSkydive')}
          </Button>
        </div>
        {error !== undefined ? <p className={css.error} role="alert">{error}</p> : null}
      </div>
    </section>
  )
}

/**
 * Render the desktop VOS host manager entry.
 * @param props - localized copy for this section.
 * @returns the settings section.
 */
export function DesktopVosHostsSection(props: PropsLocale<'settings.vh-hosts'>) {
  return <DesktopVosEntry {...props} kind="hosts" />
}

/**
 * Render the desktop MiniSkydive entry.
 * @param props - localized copy for this section.
 * @returns the settings section.
 */
export function DesktopMiniSkydiveSection(props: PropsLocale<'settings.vh-hosts'>) {
  return <DesktopVosEntry {...props} kind="mini" />
}

/**
 * Render the settings navigation icon for VOS hosts.
 * @param props - icon presentation supplied by the settings shell.
 * @returns the icon.
 */
export function VosHostsSectionIcon({ size }: PropsRuntime<'settings.section.icon'>) {
  return <IconHubOutlineMedium size={size} />
}

/**
 * Render the settings navigation icon for MiniSkydive.
 * @param props - icon presentation supplied by the settings shell.
 * @returns the icon.
 */
export function MiniSkydiveSectionIcon({ size }: PropsRuntime<'settings.section.icon'>) {
  return <IconEyeOutlineMedium size={size} />
}
