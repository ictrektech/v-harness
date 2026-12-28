/**
 * Desktop capability gateway: the loopback transport that gives the Host's
 * `vh-capabilities` plugin the same `$DSH_HOME` capability sockets the web
 * gateway provides per tenant.
 *
 * The Host process never holds VOS credentials, so this module runs in the
 * Electron main process beside the saved VOS host. It writes the
 * `capabilities.json` contract into the shared Harness home, listens on one
 * loopback port, forwards `/__vh/egress/<capability>` calls to the VOS
 * applications with the signed-in user's platform session, and translates the
 * plugin's `/__vh/vos-ops/agent/*` calls onto the gateway's session mapping.
 * The Host reaches it through `VH_GATEWAY_PORT`; the contract authorises
 * nothing by itself — every upstream call is made with the user's own token.
 */

import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { sessionIdOf, VosSessionHostUnavailableError } from './vivi-vos-session-hosts.mjs'

/** Contract schema the Host plugin validates. */
export const CAPABILITY_CONTRACT_VERSION = 1

/** Capability name → the VOS application ingress path prefix on the platform origin.
 *
 * The prefix is each application's real platform ingress, which is per-app:
 * most apps live under `/api/<app-id>`, while album, v-lens and photocraft
 * keep their `/app/...` roots (photocraft additionally under `/storage`).
 * Verified by unauthenticated probes on 2026-12-22 (401 = route exists,
 * 404 = wrong prefix); see the VOS-side diagnosis from the same day.
 */
export const CAPABILITY_APPS = {
  voffice: '/api/com.ictrek.v-office',
  album: '/app/com.ictrek.ai-album/api',
  'v-lens': '/app/com.ictrek.v-lens',
  photocraft: '/app/com.ictrek.photocraft/storage',
  weknora: '/api/com.ictrek.hybrag',
  'image-studio': '/api/com.ictrek.image-studio',
  'v-scheduler': '/api/com.ictrek.v-scheduler',
}

/** Capabilities the desktop delegates, in contract order. */
export const DESKTOP_CAPABILITIES = Object.keys(CAPABILITY_APPS).sort()

/** Request headers worth replaying upstream; everything else is this proxy's business. */
const REQUEST_HEADERS = ['accept', 'content-type', 'x-voffice-token']

/** Response headers worth replaying; hop-by-hop headers and cookies stay behind. */
const RESPONSE_DROPPED = new Set([
  'connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade',
  'set-cookie', 'content-encoding',
])

/** Largest buffered request body: V-Office uploads accept 100 MB. */
const MAX_BODY_BYTES = 128 * 1024 * 1024

/** One upstream call may sit still for this long before the shim gives up. */
const UPSTREAM_TIMEOUT_MS = 300_000

/** The shared Harness home the Host's capability sockets and contract live in. */
export function capabilityHome() {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

/** Absolute path of the contract file inside one Harness home. */
export function capabilityContractPath(home = capabilityHome()) {
  return join(home, 'capabilities.json')
}

/**
 * Read one structurally valid contract, or `undefined`.
 * @param {string} path - contract file path.
 * @returns {{ key: string, capabilities: string[] } | undefined} contract.
 */
function readValidContract(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    if (parsed === null || typeof parsed !== 'object') return undefined
    if (parsed.version !== CAPABILITY_CONTRACT_VERSION) return undefined
    if (typeof parsed.key !== 'string' || !/^[0-9a-f]{64}$/u.test(parsed.key)) return undefined
    if (!Array.isArray(parsed.capabilities) || parsed.capabilities.length === 0) return undefined
    return { key: parsed.key, capabilities: parsed.capabilities }
  } catch {
    return undefined
  }
}

/**
 * Write the delivery contract, keeping an existing key stable across launches.
 * @param {string} home - shared Harness home that owns the contract and sockets.
 * @param {readonly string[]} [capabilities] - delegated capability names.
 * @returns {{ key: string, capabilities: string[], path: string }} the written contract.
 */
export function ensureCapabilityContract(home = capabilityHome(), capabilities = DESKTOP_CAPABILITIES) {
  const path = capabilityContractPath(home)
  const existing = readValidContract(path)
  const key = existing?.key ?? randomBytes(32).toString('hex')
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const tmp = join(tmpdir(), `vos-capabilities-${String(process.pid)}-${randomBytes(6).toString('hex')}.json`)
  writeFileSync(tmp, `${JSON.stringify({ version: CAPABILITY_CONTRACT_VERSION, key, capabilities }, null, 2)}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
  chmodSync(path, 0o600)
  return { key, capabilities, path }
}

/** @param {string | string[] | undefined} value - raw header value. @returns {string | undefined} first value. */
function firstHeader(value) {
  const raw = Array.isArray(value) ? value[0] : value
  return raw === undefined || raw === '' ? undefined : raw
}

/** @param {import('node:http').ServerResponse} res - response. @param {number} status - status. @param {Record<string, unknown>} payload - JSON body. */
function json(res, status, payload) {
  const body = Buffer.from(`${JSON.stringify(payload)}\n`, 'utf8')
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(body.byteLength) })
  res.end(body)
}

/** @param {import('node:http').IncomingMessage} req - request. @param {number} limit - byte ceiling. @returns {Promise<Buffer | undefined>} buffered body. */
async function readBody(req, limit) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > limit) throw new Error('request-too-large')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

/** Pipe one fetch response body to a Node response, or end it when there is none. */
function pipeResponse(res, response) {
  const headers = {}
  for (const [name, value] of response.headers) {
    if (!RESPONSE_DROPPED.has(name.toLowerCase())) headers[name] = value
  }
  res.writeHead(response.status, headers)
  if (response.body === null) {
    res.end()
    return
  }
  const upstream = Readable.fromWeb(response.body)
  upstream.on('error', () => { res.destroy() })
  upstream.pipe(res)
}

/**
 * One running capability gateway.
 * @typedef {object} VosCapabilityGateway
 * @property {number} port - loopback port the Host's `VH_GATEWAY_PORT` points at.
 * @property {string} key - capability key written into the contract.
 * @property {() => void} close - stop the listener; open requests are cut off.
 */

/**
 * Start the loopback capability gateway and write the contract.
 * @param {object} options - VOS host access and the gateway session proxy.
 * @param {() => Promise<object[]>} options.loadHosts - saved VOS hosts.
 * @param {(host: object) => Promise<{ token: string }>} options.credentials - platform credentials with refresh.
 * @param {(host: object, route: string, init?: object) => Promise<Response>} options.transport - pinned-session VOS transport.
 * @param {{ forward(request: Request): Promise<Response> | undefined }} options.gateway - desktop gateway session proxy.
 * @param {(sessionId: string | undefined) => Promise<object | undefined>} [options.hostForSession] - per-session host resolver.
 * @param {string} [options.home] - shared Harness home; defaults to `capabilityHome()`.
 * @param {{ warn(...args: unknown[]): void }} [options.logger] - warning sink.
 * @returns {Promise<VosCapabilityGateway>} the running gateway.
 */
export async function startVosCapabilityGateway({ loadHosts, credentials, transport, gateway, hostForSession, home = capabilityHome(), logger = console }) {
  const contract = ensureCapabilityContract(home, DESKTOP_CAPABILITIES)

  async function activeHost(sessionId) {
    if (hostForSession !== undefined) return await hostForSession(sessionId)
    const hosts = await loadHosts()
    return hosts.findLast(host => typeof host.password === 'string' && host.password !== '')
  }

  function describeFailure(error) {
    return error instanceof Error ? error.message : String(error)
  }

  async function serveEgress(req, res, url) {
    const rest = url.pathname.slice('/__vh/egress/'.length)
    const slash = rest.indexOf('/')
    const capability = slash === -1 ? rest : rest.slice(0, slash)
    const path = slash === -1 ? '/' : rest.slice(slash)
    if (CAPABILITY_APPS[capability] === undefined) {
      json(res, 404, { error: 'capability-unknown' })
      return
    }
    const sessionId = sessionIdOf(firstHeader(req.headers['x-dsh-session-id']))
      ?? sessionIdOf(url.searchParams.get('sessionId'))
    let host
    try {
      host = await activeHost(sessionId)
    } catch (error) {
      if (error instanceof VosSessionHostUnavailableError) {
        json(res, 409, { error: 'vos-host-unavailable', message: error.message })
        return
      }
      throw error
    }
    if (capability === 'voffice' && path === '/__vh/origin') {
      json(res, 200, { origin: host?.origin ?? '' })
      return
    }
    if (host === undefined) {
      json(res, 401, { error: 'vos-login-required', message: 'Connect a VOS host to use this capability.' })
      return
    }
    let body
    try {
      body = await readBody(req, MAX_BODY_BYTES)
    } catch {
      json(res, 413, { error: 'request-too-large' })
      return
    }
    let token
    try {
      token = (await credentials(host)).token
    } catch (error) {
      logger.warn('desktop capability gateway could not read VOS credentials:', describeFailure(error))
      json(res, 401, { error: 'vos-token-unavailable', message: 'VOS 登录令牌缺失或已过期，请重新登录后重试' })
      return
    }
    const origin = new URL(host.origin)
    const headers = { accept: firstHeader(req.headers.accept) ?? 'application/json' }
    for (const name of REQUEST_HEADERS) {
      const value = firstHeader(req.headers[name])
      if (value !== undefined) headers[name] = value
    }
    headers.authorization = `Bearer ${token}`
    headers['x-forwarded-proto'] = origin.protocol.replace(/:$/, '')
    headers['x-forwarded-host'] = origin.host
    const response = await transport(host, `${CAPABILITY_APPS[capability]}${path}${url.search}`, {
      method: req.method,
      headers,
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
    pipeResponse(res, response)
  }

  async function serveOpsAgent(req, res, url) {
    const sessionId = firstHeader(req.headers['x-vh-ops-session'])
    if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(sessionId)) {
      json(res, 403, { error: 'forbidden' })
      return
    }
    const rest = url.pathname.slice('/__vh/vos-ops/agent/'.length)
    let body
    try {
      body = await readBody(req, 2 * 1024 * 1024)
    } catch {
      json(res, 413, { error: 'request-too-large' })
      return
    }
    const headers = {}
    for (const name of ['accept', 'content-type', 'x-vh-ops', 'x-vh-ops-grant']) {
      const value = firstHeader(req.headers[name])
      if (value !== undefined) headers[name] = value
    }
    headers.origin = 'dsh-app://app'
    headers['x-dsh-session-id'] = sessionId
    const params = new URLSearchParams(url.search)
    params.set('sessionId', sessionId)
    const search = params.toString()
    const request = new Request(`dsh-app://app/__vh/vos-ops/${rest}${search === '' ? '' : `?${search}`}`, {
      method: req.method,
      headers,
      ...(body === undefined ? {} : { body }),
    })
    const response = await gateway.forward(request)
    if (response === undefined) {
      json(res, 404, { error: 'not-found' })
      return
    }
    pipeResponse(res, response)
  }

  const server = createServer((req, res) => {
    void (async () => {
      const remote = req.socket.remoteAddress ?? ''
      if (!/^(?:::ffff:)?127\.\d+\.\d+\.\d+$|^::1$/.test(remote)) {
        json(res, 403, { error: 'not-loopback' })
        return
      }
      const presented = firstHeader(req.headers['x-vh-capability-key'])
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname.startsWith('/__vh/vos-ops/agent/')) {
        await serveOpsAgent(req, res, url)
        return
      }
      if (!url.pathname.startsWith('/__vh/egress/')) {
        json(res, 404, { error: 'capability-unknown' })
        return
      }
      if (presented !== contract.key) {
        json(res, 401, { error: 'capability-key-invalid' })
        return
      }
      await serveEgress(req, res, url)
    })().catch((error) => {
      logger.warn('desktop capability gateway request failed:', describeFailure(error))
      if (!res.headersSent) json(res, 502, { error: 'capability-failed', message: describeFailure(error) })
      else res.destroy()
    })
  })
  server.on('clientError', (_error, socket) => { socket.destroy() })

  const port = await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve((server.address()).port)
    })
  })
  return {
    port,
    key: contract.key,
    close: () => { server.close(); server.closeAllConnections() },
  }
}

/** Stable digest naming the capability pipes of one Harness home on Windows. @param {string} home - shared Harness home. @returns {string} pipe suffix. */
export function capabilityPipeSuffix(home = capabilityHome()) {
  return createHash('sha256').update(home).digest('hex').slice(0, 16)
}
