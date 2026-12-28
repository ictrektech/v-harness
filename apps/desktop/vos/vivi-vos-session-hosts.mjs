/**
 * Per-Session VOS host selection for the Desktop VOS runtime.
 *
 * A Session binds to at most one saved VOS host; every VOS request that names
 * that Session resolves its target host here. A Session without a recorded
 * selection keeps the historical fallback: the last saved host with a password.
 *
 * The selection map lives in `userData/vivi-vos-session-hosts.json` (0600,
 * atomic replace) keyed by Session id. It is Desktop-local state: Session logs
 * stay in DSH_HOME and the host list stays in `vivi-vos-hosts.json`.
 */

import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

/** Session ids that may key the selection map. */
const SESSION_ID = /^[A-Za-z0-9_-]{1,160}$/

/** Saved host ids that may name a selection. */
const HOST_ID = /^[A-Za-z0-9_-]{1,160}$/

/** A Session selected a host that is no longer configured or has no sign-in. */
export class VosSessionHostUnavailableError extends Error {
  /** @param message - actionable reason naming the unusable host. */
  constructor(message) {
    super(message)
    this.name = 'VosSessionHostUnavailableError'
    this.code = 'VOS_SESSION_HOST_UNAVAILABLE'
  }
}

/**
 * Whether a value is a Session id accepted as a routing key.
 * @param value - candidate Session id.
 * @returns true when the value can key the selection map.
 */
export function isSessionId(value) {
  return typeof value === 'string' && SESSION_ID.test(value)
}

/**
 * Read a Session id from a request value, or undefined when absent or invalid.
 * @param value - header or query value, string or list.
 * @returns the normalized Session id, or undefined.
 */
export function sessionIdOf(value) {
  const first = Array.isArray(value) ? value[0] : value
  return isSessionId(first) ? first : undefined
}

/**
 * The last saved host with credentials, which serves Sessions without a selection.
 * @param hosts - saved hosts, in file order.
 * @returns the fallback host, or undefined when no host has a saved password.
 */
export function fallbackVosHost(hosts) {
  return [...hosts].reverse().find(host => typeof host.password === 'string' && host.password !== '')
}

/**
 * Resolve the VOS host one Session uses.
 * @param hosts - saved hosts.
 * @param selection - Session id to host id map.
 * @param sessionId - calling Session, or undefined for host-wide callers.
 * @returns the selected (or fallback) host, or undefined when none is prepared.
 * @throws VosSessionHostUnavailableError when the Session selected a host that cannot be used.
 */
export function selectVosHost(hosts, selection, sessionId) {
  const selectedId = sessionId === undefined ? undefined : selection[sessionId]
  if (typeof selectedId === 'string' && selectedId !== '') {
    const host = hosts.find(item => item.id === selectedId)
    if (host === undefined) {
      throw new VosSessionHostUnavailableError('The VOS host selected for this session is no longer configured. Choose another VOS host.')
    }
    if (typeof host.password !== 'string' || host.password === '') {
      throw new VosSessionHostUnavailableError(`The selected VOS host "${String(host.name ?? host.origin)}" has no saved VOS sign-in.`)
    }
    return host
  }
  return fallbackVosHost(hosts)
}

/**
 * Create the persistent Session-to-host selection store.
 * @param filePath - absolute path of `vivi-vos-session-hosts.json`.
 * @returns read and write operations; writes serialize and replace atomically.
 */
export function createSessionHostStore(filePath) {
  let writes = Promise.resolve()

  async function readMap() {
    let text
    try {
      text = await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw error
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      return {}
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const map = {}
    for (const [sessionId, hostId] of Object.entries(parsed)) {
      if (isSessionId(sessionId) && typeof hostId === 'string' && HOST_ID.test(hostId)) map[sessionId] = hostId
    }
    return map
  }

  async function writeMap(map) {
    const tmp = `${filePath}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(tmp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
      await fs.rename(tmp, filePath)
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {})
    }
  }

  return {
    /**
     * Load the complete selection map.
     * @returns Session id to host id selections.
     */
    load() {
      return readMap()
    },

    /**
     * Read one Session's selected host id.
     * @param sessionId - Session whose selection is read.
     * @returns the selected host id, or null while the Session uses the fallback host.
     */
    async get(sessionId) {
      if (!isSessionId(sessionId)) return null
      await writes.catch(() => {})
      const map = await readMap()
      return map[sessionId] ?? null
    },

    /**
     * Record or clear one Session's selected host.
     * @param sessionId - Session whose selection changes.
     * @param hostId - saved host id to bind, or null to return to the fallback host.
     * @param hosts - saved hosts, used to validate a non-null host id.
     * @returns the stored host id, or null when cleared.
     */
    async set(sessionId, hostId, hosts) {
      if (!isSessionId(sessionId)) throw new Error('Invalid session id.')
      if (hostId !== null && hostId !== undefined) {
        if (typeof hostId !== 'string' || !HOST_ID.test(hostId)) throw new Error('Invalid VOS host id.')
        const host = hosts.find(item => item.id === hostId)
        if (host === undefined) throw new Error('The selected VOS host is not configured.')
        if (typeof host.password !== 'string' || host.password === '') {
          throw new Error('The selected VOS host has no saved VOS sign-in.')
        }
      }
      const result = writes.catch(() => {}).then(async () => {
        const map = await readMap()
        if (hostId === null || hostId === undefined) delete map[sessionId]
        else map[sessionId] = hostId
        await writeMap(map)
        return hostId ?? null
      })
      writes = result.catch(() => {})
      return await result
    },
  }
}

/**
 * Sanitized hosts offered by the Session host selector.
 * @param hosts - saved hosts.
 * @returns ids, names, origins, and the fallback host id.
 */
export function hostOptionsOf(hosts) {
  const active = fallbackVosHost(hosts)
  return {
    activeId: active?.id ?? null,
    hosts: hosts.map(({ id, name, origin, username }) => ({
      id,
      name: name || origin,
      origin,
      ...(typeof username === 'string' && username !== '' ? { username } : {}),
    })),
  }
}
