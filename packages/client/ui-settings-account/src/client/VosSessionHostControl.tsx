/** Composer control that selects the VOS host bound to the current Session. */
import { useCallback, useEffect, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import css from './VosSessionHostControl.module.css'

interface HostOption {
  readonly id: string
  readonly name: string
  readonly origin: string
  readonly username?: string
}

interface HostList {
  readonly activeId: string | null
  readonly hosts: readonly HostOption[]
}

interface DesktopVosSessionBridge {
  listHosts?(): Promise<HostList>
  sessionHost?(sessionId: string): Promise<string | null>
  setSessionHost?(sessionId: string, hostId: string | null): Promise<string | null>
}

function bridge(): DesktopVosSessionBridge | undefined {
  const carrier = (globalThis as typeof globalThis & {
    dshDesktop?: { desktopVos?: DesktopVosSessionBridge }
  }).dshDesktop
  return carrier?.desktopVos
}

/**
 * Render the current Session's VOS host selector in the composer tool row.
 *
 * The saved hosts come from the Desktop VOS runtime; the selection is stored
 * per Session by the shell and is restored when the app reopens.
 * @param props - session identity and localized copy.
 * @returns the selector, or null while no saved host exists or the shell lacks the bridge.
 */
export function VosSessionHostControl({ sessionId, t }: PropsRuntime<'conversation.input.left'> & PropsLocale<'settings.vh-hosts'>) {
  const [list, setList] = useState<HostList | undefined>(undefined)
  const [selected, setSelected] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const desktop = bridge()

  useEffect(() => {
    if (desktop?.listHosts === undefined || desktop.sessionHost === undefined) return
    let alive = true
    setError(undefined)
    void Promise.all([desktop.listHosts(), desktop.sessionHost(sessionId)]).then(([hosts, hostId]) => {
      if (!alive) return
      setList(hosts)
      setSelected(hostId)
    }, (failure: unknown) => {
      if (alive) setError(failure instanceof Error ? failure.message : String(failure))
    })
    return () => { alive = false }
  }, [desktop, sessionId])

  const change = useCallback((value: string): void => {
    if (desktop?.setSessionHost === undefined || busy) return
    const next = value === '' ? null : value
    setBusy(true)
    setError(undefined)
    void desktop.setSessionHost(sessionId, next).then((stored) => {
      setSelected(stored)
      window.dispatchEvent(new CustomEvent('dsh-vos-host-changed', { detail: { sessionId } }))
    }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : t('sessionHostFailed'))
    }).finally(() => { setBusy(false) })
  }, [busy, desktop, sessionId, t])

  if (list === undefined || list.hosts.length === 0) return null
  const missing = selected !== null && selected !== undefined && !list.hosts.some(host => host.id === selected)
  const value = selected ?? list.activeId ?? ''
  const label = t('sessionHostAria')
  const title = error ?? label
  return <span className={css.root} title={title}>
    <span className={css.label} aria-hidden="true">{t('sessionHost')}</span>
    <select
      className={css.select}
      aria-label={label}
      value={value}
      disabled={busy || desktop?.setSessionHost === undefined}
      onChange={(event) => { change(event.target.value) }}
    >
      {value === '' && <option value="" disabled>{t('sessionHostPlaceholder')}</option>}
      {missing ? <option value={selected}>{`${t('sessionHostMissing')} (${selected.slice(0, 8)})`}</option> : null}
      {list.hosts.map(host => <option key={host.id} value={host.id}>{host.name}</option>)}
    </select>
  </span>
}
