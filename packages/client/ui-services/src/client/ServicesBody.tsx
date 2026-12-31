/**
 * The services tab's body: one shared list of the tenant's own services.
 *
 * Every read goes to the gateway; the tab holds no state of its own beyond the
 * last answer. A running service opens in a new browser tab through the
 * gateway's `/__vh/svc/<port>` proxy; the row's menu starts, restarts, stops or
 * removes the registration.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ReactNode } from 'react'
import {
  Button,
  IconEllipsisOutlineRegular,
  Menu,
  MenuItemButton,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { fetchServices, serviceAction, serviceUrlFor } from './face.ts'
import type { ServiceEntry } from './face.ts'
import type {} from './locales.ts'
import type { createServicesStore } from './store.ts'
import css from './ServicesBody.module.css'

/** The body's composed props: the tab it draws, its store, and its copy. */
export type ServicesBodyProps =
  & PropsRuntime<'sidebar.right.pane.tab'>
  & PropsStore<ReturnType<typeof createServicesStore>>
  & PropsLocale<'uiServices'>

/** Poll period for the list; the gateway's staleness window tolerates misses. */
const REFRESH_MS = 5_000

/**
 * How long after an action to read again.
 *
 * A restart answers once its jail has survived the first second and a half, but
 * the supervisor registers itself a moment after that: without this second read
 * the row kept saying "stopped" for up to a poll interval, which reads as the
 * click having done nothing.
 */
const SETTLE_MS = 2_000

/** One row's action in flight, or undefined while the panel is idle. */
interface Pending {
  readonly port: number
  readonly action: 'restart' | 'stop' | 'remove'
}

/**
 * The state line for one row while an action is in flight.
 * @param service - the service as the gateway reported it.
 * @param busy - the action in flight on this row, if any.
 * @param t - the namespace translator.
 * @returns the localized state text.
 */
function stateText(service: ServiceEntry, busy: Pending['action'] | undefined, t: ServicesBodyProps['t']): string {
  if (busy === 'remove') return t('removing')
  if (busy === 'stop') return t('stopping')
  if (busy === 'restart') return service.running ? t('restarting') : t('starting')
  return service.running ? t('running') : t('stopped')
}

/**
 * The services list as the tab body draws it.
 * @param props - the tab runtime, the store, and the copy.
 * @returns the list, or the loading / failure / empty lines around it.
 */
export function ServicesBody({ useTabInfo, useStore, actions, t, useSessions }: ServicesBodyProps): ReactNode {
  const { tab } = useTabInfo()
  const sessionId = useSessions(state => Object.values(state.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)?.id)
  const state = useStore(store => store)
  /** The gesture in flight; one at a time keeps two rows from racing. */
  const [pending, setPending] = useState<Pending | undefined>(undefined)
  /** Failure lines keyed by port: the answer belongs beside the row that asked. */
  const [failures, setFailures] = useState<ReadonlyMap<number, string>>(() => new Map())
  /** The row whose menu is open, or undefined while every menu is closed. */
  const [menuPort, setMenuPort] = useState<number | undefined>(undefined)
  const mounted = useRef(true)
  /** Monotonic read token so a late answer from the previous VOS host is dropped. */
  const readSeq = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const read = useCallback(async (): Promise<void> => {
    const seq = ++readSeq.current
    try {
      const services = await fetchServices(sessionId)
      if (!mounted.current || tab.signal.aborted || seq !== readSeq.current) return
      actions.set(services)
    } catch (error) {
      if (!mounted.current || tab.signal.aborted || seq !== readSeq.current) return
      actions.failed(t('error.unavailable', { message: error instanceof Error ? error.message : String(error) }))
    }
  }, [tab, actions, sessionId, t])

  useEffect(() => {
    void read()
    const timer = setInterval(() => { void read() }, REFRESH_MS)
    return () => { clearInterval(timer) }
  }, [read])

  useEffect(() => {
    const onHostChanged = (): void => { void read() }
    window.addEventListener('dsh-vos-host-changed', onHostChanged)
    return () => { window.removeEventListener('dsh-vos-host-changed', onHostChanged) }
  }, [read])

  const run = useCallback((port: number, action: Pending['action'], name: string): void => {
    // One in-flight gesture per panel: a double click must not queue two
    // restarts, and the gateway replays one jail per call.
    if (pending !== undefined) return
    if (action === 'remove' && !window.confirm(t('removeConfirm', { name }))) return
    setPending({ port, action })
    setFailures((previous) => {
      if (!previous.has(port)) return previous
      const next = new Map(previous)
      next.delete(port)
      return next
    })
    void (async () => {
      try {
        await serviceAction(port, action, sessionId)
        await read()
        if (action !== 'remove') {
          setTimeout(() => {
            if (mounted.current) void read()
          }, SETTLE_MS)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (mounted.current) setFailures(previous => new Map(previous).set(port, t('action.failed', { message })))
      } finally {
        if (mounted.current) setPending(undefined)
      }
    })()
  }, [pending, sessionId, read, t])

  return (
    <div className={css.panel} data-services-state={state.error === undefined ? 'ready' : 'error'}>
      {!state.loaded && state.error === undefined && (
        <p className={css.statusLine} data-services-note="loading">{t('loading')}</p>
      )}
      {state.error !== undefined && (
        <p className={css.statusLine} data-services-note="error">{state.error}</p>
      )}
      {state.error === undefined && state.services.length === 0 && (
        <p className={css.statusLine} data-services-note="empty">{t('empty')}</p>
      )}
      {state.services.length > 0 && (
        <ul className={css.list} data-services-list="true">
          {state.services.map(service => (
            <ServiceRow
              key={service.port}
              service={service}
              sessionId={sessionId}
              t={t}
              pending={pending}
              failure={failures.get(service.port)}
              menuOpen={menuPort === service.port}
              setMenuPort={setMenuPort}
              run={run}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * One service row: identity and state on the left, open link and overflow menu
 * on the right.
 * @param props.service - the service as the gateway reported it.
 * @param props.sessionId - the main-view Session id routed with the request.
 * @param props.t - the namespace translator.
 * @param props.pending - the action in flight anywhere in the panel.
 * @param props.failure - this row's failure line, when the last action failed.
 * @param props.menuOpen - whether this row's menu is open.
 * @param props.onMenuOpenChange - opens or closes this row's menu.
 * @param props.onAction - runs one action on this service.
 * @returns the list item.
 */
function ServiceRow({ service, sessionId, t, pending, failure, menuOpen, setMenuPort, run }: {
  readonly service: ServiceEntry
  readonly sessionId: string | undefined
  readonly t: ServicesBodyProps['t']
  readonly pending: Pending | undefined
  readonly failure: string | undefined
  readonly menuOpen: boolean
  readonly setMenuPort: Dispatch<SetStateAction<number | undefined>>
  readonly run: (port: number, action: Pending['action'], name: string) => void
}) {
  const busy = pending?.port === service.port ? pending.action : undefined
  const busyAnywhere = pending !== undefined
  const closeMenu = useCallback(() => { setMenuPort(undefined) }, [setMenuPort])
  const toggleMenu = useCallback(() => { setMenuPort(menuOpen ? undefined : service.port) }, [setMenuPort, menuOpen, service.port])
  const onRestart = useCallback(() => { closeMenu(); run(service.port, 'restart', service.name) }, [closeMenu, run, service.port, service.name])
  const onStop = useCallback(() => { closeMenu(); run(service.port, 'stop', service.name) }, [closeMenu, run, service.port, service.name])
  const onRemove = useCallback(() => { closeMenu(); run(service.port, 'remove', service.name) }, [closeMenu, run, service.port, service.name])
  return (
    <li className={css.row} data-services-port={service.port} data-services-busy={busy ?? 'false'}>
      <div className={css.main}>
        <StateDot state={service.running ? 'done' : 'idle'} size={8} />
        <div className={css.identity}>
          <span className={css.name}>{service.name}</span>
          <span className={css.meta}>
            <span className={css.port}>:{String(service.port)}</span>
            <span className={css.state}>{stateText(service, busy, t)}</span>
          </span>
        </div>
        <div className={css.controls}>
          {service.running && (
            <a className={css.open} href={serviceUrlFor(service.port, service.basePath, sessionId)} target="_blank" rel="noreferrer">
              {t('open')}
            </a>
          )}
          <Menu
            open={menuOpen}
            onClose={closeMenu}
            align="end"
            portal
            autoFocus
            anchor={(
              <Button
                variant="ghost"
                size="sm"
                className={css.more}
                aria-label={t('more')}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                disabled={busyAnywhere}
                onClick={toggleMenu}
              >
                <IconEllipsisOutlineRegular size={16} aria-hidden="true" />
              </Button>
            )}
          >
            {service.running && (
              <MenuItemButton onSelect={onRestart}>{t('restart')}</MenuItemButton>
            )}
            {!service.running && service.restartable && (
              <MenuItemButton onSelect={onRestart}>{t('start')}</MenuItemButton>
            )}
            {service.running && (
              <MenuItemButton onSelect={onStop}>{t('stop')}</MenuItemButton>
            )}
            <MenuItemButton danger onSelect={onRemove}>{t('remove')}</MenuItemButton>
          </Menu>
        </div>
      </div>
      {failure !== undefined && <p className={css.rowError} data-services-error={service.port}>{failure}</p>}
    </li>
  )
}
