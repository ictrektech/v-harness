/**
 * Desktop access to the signed-in user's VOS-hosted v-harness gateway.
 *
 * The desktop app runs its own local Host, while gateway-only features
 * (MCPHub, V-Office, knowledge bases, tenant services and VOS operations)
 * live in the v-harness gateway deployed on the VOS host. This module signs
 * the saved VOS host in to that gateway with the platform access token and
 * forwards the browser-only `/__vh/*` requests and their session cookies.
 */

import { randomUUID } from 'node:crypto'
import { sessionIdOf, VosSessionHostUnavailableError } from './vivi-vos-session-hosts.mjs'

const GATEWAY_BASE = '/app/com.ictrek.v-harness'
const SESSION_REFRESH_MS = 30 * 60 * 1000
const MAX_BODY_BYTES = 32 * 1024 * 1024
const VOS_OPS_PREFIX = '/__vh/vos-ops/'
const AGENT_OPS_PREFIX = '/__vh/vos-ops/agent/'
const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'x-vh-ops',
  'x-vh-ops-grant',
  'mcp-session-id',
  'mcp-protocol-version',
]
const DROPPED_RESPONSE_HEADERS = new Set([
  'set-cookie',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'upgrade',
])

/**
 * Whether a desktop request pathname is served by the VOS-hosted gateway.
 * @param {string} pathname - URL pathname on the desktop application origin.
 * @returns {boolean} true when the request belongs to the VOS gateway.
 */
export function isVosGatewayPath(pathname) {
  return pathname === '/__vh/services'
    || pathname.startsWith('/__vh/services/')
    || pathname.startsWith('/__vh/svc/')
    || pathname.startsWith('/__vh/mcphub/')
    || pathname.startsWith('/__vh/office/')
    || pathname.startsWith('/__vh/weknora/')
    || pathname.startsWith('/__vh/vos-ops/')
}

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function hostStamp(host) {
  return JSON.stringify([host.origin, host.username, host.password ?? ''])
}

function opsSessionKey(host, desktopSessionId) {
  return JSON.stringify([host.id, hostStamp(host), desktopSessionId])
}

/**
 * Create the desktop gateway proxy bound to one VOS host manager.
 * @param {{
 *   loadHosts(): Promise<object[]>,
 *   credentials(host: object): Promise<{ token: string, refreshToken?: string, expiresIn?: number }>,
 *   transport(host: object, route: string, init: object): Promise<Response>,
 *   hostForSession?(sessionId: string | undefined): Promise<object | undefined>,
 *   refreshCredentials?(host: object): Promise<{ token: string, refreshToken?: string, expiresIn?: number }>,
 *   logger?: { warn(...args: unknown[]): void },
 * }} options - VOS host storage and pinned-session transport.
 * @returns {{ forward(request: Request): Promise<Response> | undefined }} request forwarder.
 */
export function createVosGateway({ loadHosts, credentials, transport, hostForSession, refreshCredentials, logger = console }) {
  /** @type {Map<string, { stamp: string, until: number, pending?: Promise<void> }>} */
  const gatewaySessions = new Map()
  /** @type {Map<string, { stamp: string, sessionId: string, hostId: string }>} */
  const opsSessions = new Map()
  /** @type {Map<string, Promise<string>>} */
  const opsPending = new Map()

  async function hostFor(sessionId) {
    if (hostForSession !== undefined) return await hostForSession(sessionId)
    const hosts = await loadHosts()
    return hosts.findLast(host => typeof host.password === 'string' && host.password !== '')
  }

  function invalidateOpsSessions(host, desktopSessionId) {
    for (const [key, entry] of opsSessions) {
      if (entry.hostId !== host.id) continue
      if (desktopSessionId !== undefined && !key.includes(JSON.stringify(desktopSessionId))) continue
      opsSessions.delete(key)
    }
  }

  async function ensureGatewaySession(host) {
    const stamp = hostStamp(host)
    const existing = gatewaySessions.get(host.id)
    if (existing && existing.stamp === stamp && existing.until > Date.now()) {
      if (existing.pending !== undefined) await existing.pending
      return
    }
    if (existing?.pending !== undefined) {
      await existing.pending
      return
    }
    let entry
    const pending = (async () => {
      const creds = await credentials(host)
      const probe = await transport(host, `${GATEWAY_BASE}/__vh/session`, {
        method: 'GET',
        headers: { accept: 'application/json', 'accept-encoding': 'identity' },
      })
      if (!probe.ok) throw new Error(`VOS gateway session check failed: HTTP ${String(probe.status)}`)
      const probeBody = await probe.json().catch(() => undefined)
      if (probeBody?.authenticated === true) return
      const csrf = typeof probeBody?.csrf === 'string' ? probeBody.csrf : undefined
      if (!csrf) throw new Error('VOS gateway session response carried no CSRF token')
      const signIn = await transport(host, `${GATEWAY_BASE}/__vh/session`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-vh-csrf': csrf,
          'accept-encoding': 'identity',
        },
        body: JSON.stringify({
          access_token: creds.token,
          ...(typeof creds.refreshToken === 'string' && creds.refreshToken ? { refresh_token: creds.refreshToken } : {}),
          ...(typeof creds.expiresIn === 'number' && Number.isFinite(creds.expiresIn) ? { expires_in: creds.expiresIn } : {}),
        }),
      })
      if (!signIn.ok) {
        await signIn.body?.cancel().catch(() => {})
        throw new Error(`VOS gateway sign-in failed: HTTP ${String(signIn.status)}`)
      }
      const signedIn = await signIn.json().catch(() => undefined)
      if (signedIn?.authenticated !== true) throw new Error('VOS gateway did not accept the platform sign-in')
    })()
    entry = { stamp, until: 0, pending }
    gatewaySessions.set(host.id, entry)
    try {
      await pending
      gatewaySessions.set(host.id, { stamp, until: Date.now() + SESSION_REFRESH_MS })
    } catch (error) {
      if (gatewaySessions.get(host.id) === entry) gatewaySessions.delete(host.id)
      throw error
    }
  }

  function invalidateGatewaySession(host) {
    gatewaySessions.delete(host.id)
  }

  async function fetchGateway(host, method, pathAndQuery, headers, body, signal, retry = true) {
    await ensureGatewaySession(host)
    const init = {
      method,
      headers: { ...headers, 'accept-encoding': 'identity' },
      ...(body === undefined ? {} : { body }),
      ...(signal === undefined ? {} : { signal }),
    }
    let response = await transport(host, `${GATEWAY_BASE}${pathAndQuery}`, init)
    if (response.status === 401 && retry && signal?.aborted !== true) {
      await response.body?.cancel().catch(() => {})
      invalidateGatewaySession(host)
      invalidateOpsSessions(host)
      if (refreshCredentials !== undefined) await refreshCredentials(host).catch(() => {})
      await ensureGatewaySession(host)
      response = await transport(host, `${GATEWAY_BASE}${pathAndQuery}`, init)
    }
    return response
  }

  async function ensureOpsSession(host, desktopSessionId) {
    const key = opsSessionKey(host, desktopSessionId)
    const cached = opsSessions.get(key)
    if (cached !== undefined && cached.stamp === hostStamp(host)) return cached.sessionId
    const pending = opsPending.get(key)
    if (pending !== undefined) return await pending
    const task = (async () => {
      const creds = await credentials(host)
      const created = await fetchGateway(host, 'POST', '/__vh/api/v1/sessions',
        { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${creds.token}` }, '{}')
      if (created.status !== 201) {
        const detail = await created.text().catch(() => '')
        throw new Error(`VOS gateway session creation failed: HTTP ${String(created.status)}${detail ? ` ${detail.slice(0, 200)}` : ''}`)
      }
      const createdBody = await created.json().catch(() => undefined)
      const sessionId = createdBody?.sessionId
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(sessionId)) {
        throw new Error('VOS gateway created no usable session')
      }
      const rpcId = `desktop-${randomUUID()}`
      const envelope = {
        type: 'client-request',
        rpcId,
        method: 'permissionPresets/set',
        payload: { args: { request: { sessionId, preset: 'vos-full-access' } } },
      }
      const selected = await fetchGateway(host, 'POST', '/api/permissionPresets/set',
        { accept: 'application/json', 'content-type': 'application/json' }, JSON.stringify(envelope))
      if (!selected.ok) {
        await selected.body?.cancel().catch(() => {})
        throw new Error(`VOS operations permission setup failed: HTTP ${String(selected.status)}`)
      }
      const answer = await selected.json().catch(() => undefined)
      if (answer?.result?.ok !== true) throw new Error('VOS operations permission setup was rejected')
      opsSessions.set(key, { stamp: hostStamp(host), sessionId, hostId: host.id })
      return sessionId
    })()
    opsPending.set(key, task)
    try {
      return await task
    } finally {
      opsPending.delete(key)
    }
  }

  /**
   * Rewrite the caller's desktop session id onto the mapped gateway session.
   *
   * Every VOS operations read answers for one session's permission set, so any
   * request carrying `sessionId` gets the mapping — not just the write paths.
   * @param {object} host - active VOS host.
   * @param {string} pathname - desktop request path.
   * @param {string} search - desktop request query string.
   * @returns {Promise<string>} rewritten query string.
   */
  async function rewriteOpsSession(host, pathname, search) {
    const params = new URLSearchParams(search)
    if (!pathname.startsWith(VOS_OPS_PREFIX)) {
      // Session routing rides on the desktop request only; never forward it upstream.
      params.delete('sessionId')
      const next = params.toString()
      return next === '' ? '' : `?${next}`
    }
    const desktopSessionId = params.get('sessionId')
    if (desktopSessionId === null || !/^[a-zA-Z0-9_-]{1,128}$/u.test(desktopSessionId)) return search
    const gatewaySessionId = await ensureOpsSession(host, desktopSessionId)
    params.set('sessionId', gatewaySessionId)
    const next = params.toString()
    return next === '' ? '' : `?${next}`
  }

  function noHostResponse(pathname, method) {
    if (pathname === '/__vh/mcphub/services' && method === 'GET') {
      return jsonResponse(200, { available: false, authorized: false, servers: [], routing: 'all' })
    }
    if (pathname === '/__vh/mcphub/tools' && method === 'GET') {
      return jsonResponse(200, { available: false, authorized: false, servers: [] })
    }
    if (pathname === '/__vh/mcphub/selection' && method === 'GET') {
      return jsonResponse(200, { selected: null, restartRequired: true })
    }
    if (pathname === '/__vh/services' && method === 'GET') {
      return jsonResponse(200, { services: [] })
    }
    return jsonResponse(401, { error: 'vos-login-required', message: 'Connect a VOS host to use this feature.' })
  }

  async function forwardOwned(request, source) {
    const origin = request.headers.get('origin')
    if (origin !== null && origin !== 'dsh-app://app') return new Response(null, { status: 403 })
    const method = request.method.toUpperCase()
    const params = new URLSearchParams(source.search)
    const sessionId = sessionIdOf(request.headers.get('x-dsh-session-id'))
      ?? sessionIdOf(request.headers.get('x-vh-ops-session'))
      ?? sessionIdOf(params.get('sessionId'))
    const desktopSessionId = sessionIdOf(params.get('sessionId'))
    let host
    try {
      host = await hostFor(sessionId)
    } catch (error) {
      if (error instanceof VosSessionHostUnavailableError) {
        return jsonResponse(409, { error: 'vos-host-unavailable', message: error.message })
      }
      throw error
    }
    if (host === undefined) return noHostResponse(source.pathname, method)
    let body
    if (method !== 'GET' && method !== 'HEAD') {
      const buffer = await request.arrayBuffer()
      if (buffer.byteLength > MAX_BODY_BYTES) return jsonResponse(413, { error: 'request-too-large' })
      body = buffer
    }
    const headers = {}
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(name)
      if (value !== null) headers[name] = value
    }
    try {
      let response
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const search = await rewriteOpsSession(host, source.pathname, source.search)
        response = await fetchGateway(host, method, `${source.pathname}${search}`, headers, body, request.signal)
        if (attempt === 0 && desktopSessionId !== undefined && source.pathname.startsWith(VOS_OPS_PREFIX)
          && (response.status === 401 || response.status === 403 || response.status === 404)) {
          await response.body?.cancel().catch(() => {})
          invalidateOpsSessions(host, desktopSessionId)
          continue
        }
        break
      }
      const outgoing = new Headers()
      for (const [name, value] of response.headers) {
        if (!DROPPED_RESPONSE_HEADERS.has(name.toLowerCase())) outgoing.set(name, value)
      }
      outgoing.set('cache-control', 'no-store')
      return new Response(method === 'HEAD' ? null : response.body, { status: response.status, headers: outgoing })
    } catch (error) {
      logger.warn('desktop VOS gateway request failed:', source.pathname, errorMessage(error))
      return jsonResponse(502, { error: 'vos-gateway-unavailable', message: errorMessage(error) })
    }
  }

  /**
   * Translate one capability-plugin agent call onto the browser-style VOS
   * operations routes: the plugin authenticates with its capability key and
   * names the desktop session in `x-vh-ops-session`; the gateway route wants
   * that session mapped into its own and carried as `sessionId`.
   * @param {Request} request - plugin request with the agent prefix.
   * @param {URL} source - parsed plugin request URL.
   * @returns {Promise<Response> | undefined} gateway response.
   */
  async function forwardAgent(request, source) {
    const rest = source.pathname.slice(AGENT_OPS_PREFIX.length)
    const sessionId = request.headers.get('x-vh-ops-session')
    if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(sessionId)) {
      return new Response(null, { status: 403 })
    }
    const headers = new Headers()
    for (const name of ['accept', 'content-type', 'x-vh-ops', 'x-vh-ops-grant']) {
      const value = request.headers.get(name)
      if (value !== null) headers.set(name, value)
    }
    headers.set('origin', 'dsh-app://app')
    const params = new URLSearchParams(source.search)
    params.set('sessionId', sessionId)
    const search = params.toString()
    const body = request.method === 'GET' || request.method === 'HEAD'
      ? undefined
      : Buffer.from(await request.arrayBuffer())
    const translated = new Request(`dsh-app://app${VOS_OPS_PREFIX}${rest}${search === '' ? '' : `?${search}`}`, {
      method: request.method,
      headers,
      ...(body === undefined ? {} : { body }),
      signal: request.signal,
    })
    return forwardOwned(translated, new URL(translated.url))
  }

  function forward(request) {
    const source = new URL(request.url)
    if (source.pathname === '/__vh/vivibot/open') {
      if (source.protocol !== 'dsh-app:' || source.host !== 'app' || request.method !== 'POST'
        || request.headers.get('origin') !== 'dsh-app://app' || request.headers.get('x-vivibot') !== 'open') {
        return Promise.resolve(jsonResponse(403, { error: 'denied' }))
      }
      return Promise.all([import('./vivibot/main.mjs'), import('electron'), import('./vivi-vos-hosts.mjs')])
        .then(([{ openBot }, { BrowserWindow }, { botAccounts }]) => {
          const owner = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith('dsh-app://app/'))
          return openBot(owner, request.headers.get('x-vivibot-language') === 'zh' ? 'zh' : 'en', () => true, undefined, botAccounts)
        })
        .then(() => jsonResponse(200, { ok: true }), () => jsonResponse(503, { error: 'unavailable' }))
    }
    if (source.pathname.startsWith(AGENT_OPS_PREFIX)) return forwardAgent(request, source)
    if (!isVosGatewayPath(source.pathname)) return undefined
    return forwardOwned(request, source)
  }

  return { forward }
}
