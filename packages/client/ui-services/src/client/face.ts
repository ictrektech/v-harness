/**
 * The gateway faces the browser with JSON only: the list under `/__vh/services`
 * and two state-changing actions. Nothing here names the session — the browser
 * carries the portal cookie, and the gateway resolves the tenant from it.
 */

/** One registered service, as `GET /__vh/services` returns it. */
export interface ServiceEntry {
  readonly port: number
  readonly name: string
  readonly running: boolean
  readonly basePath: string | undefined
  /** Last heartbeat, epoch milliseconds. */
  readonly lastSeen: number
  readonly restartable: boolean
}

/** The gateway has no session for this browser: a reload re-runs the auth hop. */
const SESSION_EXPIRED = '登录状态已失效，请刷新页面后重试'

/** Whether a `/__vh/services` payload carries the array the list needs. */
function isServiceArray(value: unknown): value is readonly ServiceEntry[] {
  return Array.isArray(value)
}

/**
 * List the tenant's registered services, throwing when the session has expired or the gateway fails.
 * @param sessionId - main-view Session whose selected VOS host receives the request.
 * @returns the tenant's own services, newest heartbeat order kept by the gateway.
 */
export async function fetchServices(sessionId?: string): Promise<ServiceEntry[]> {
  const response = await fetch('/__vh/services', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: sessionId === undefined || sessionId === '' ? {} : { 'x-dsh-session-id': sessionId },
  })
  if (response.status === 401) throw new Error(SESSION_EXPIRED)
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
  const body = await response.json() as { services?: unknown }
  return isServiceArray(body.services) ? [...body.services] : []
}

/**
 * Restart, stop, or remove one service registration.
 * @param port - the service's registered loopback port.
 * @param action - which state change to ask for.
 * @param sessionId - main-view Session whose selected VOS host receives the request.
 */
export async function serviceAction(port: number, action: 'restart' | 'stop' | 'remove', sessionId?: string): Promise<void> {
  const response = await fetch(`/__vh/services/${String(port)}/${action}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: sessionId === undefined || sessionId === '' ? {} : { 'x-dsh-session-id': sessionId },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => undefined) as { message?: string } | undefined
    if (response.status === 401) throw new Error(SESSION_EXPIRED)
    throw new Error(typeof body?.message === 'string' ? body.message : `HTTP ${String(response.status)}`)
  }
}

/**
 * The address a browser opens the service at: the gateway proxies
 * `/__vh/svc/<port>/<rest>` to `127.0.0.1:<port>` for the owning session.
 * @param port - the service's registered loopback port.
 * @param basePath - path prefix the app expects, when it declared one.
 * @param sessionId - main-view Session whose selected VOS host receives the request.
 * @returns the browser-facing URL that opens the service through the gateway.
 */
export function serviceUrlFor(port: number, basePath: string | undefined, sessionId?: string): string {
  const target = `/__vh/svc/${String(port)}${basePath ?? '/'}`
  return sessionId === undefined || sessionId === '' ? target : `${target}${target.includes('?') ? '&' : '?'}sessionId=${encodeURIComponent(sessionId)}`
}
