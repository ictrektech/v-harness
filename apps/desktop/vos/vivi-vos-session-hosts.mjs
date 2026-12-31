/**
 * Per-Session VOS host selection for the Desktop VOS runtime.
 *
 * A Session binds to at most one saved VOS host; every VOS request that names
 * that Session resolves its target host here. A Session without its own
 * selection inherits the most recently selected host, so a new conversation
 * starts on the host the previous conversation used; without any recorded
 * selection the historical fallback remains the last saved host with a
 * password.
 *
 * The selection map lives in `userData/vivi-vos-session-hosts.json` (0600,
 * atomic replace) as a versioned envelope carrying per-Session host ids and
 * the global `lastSelected` host id; legacy flat maps remain readable. It is
 * Desktop-local state: Session logs stay in DSH_HOME and the host list stays
 * in `vivi-vos-hosts.json`.
 */

import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

/** Session ids that may key the selection map. */
const SESSION_ID = /^[A-Za-z0-9_-]{1,160}$/

/** Saved host ids that may name a selection. */
const HOST_ID = /^[A-Za-z0-9_-]{1,160}$/

/** Envelope version written by {@link createSessionHostStore}. */
const STORE_VERSION = 1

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
 *
 * An explicit selection for the Session is authoritative and reports unusable
 * hosts; otherwise the most recent selection of any Session applies, and when
 * that host is gone or unsigned the last saved host with a password is used.
 * @param hosts - saved hosts.
 * @param selection - Session id to host id map.
 * @param sessionId - calling Session, or undefined for host-wide callers.
 * @param lastSelected - most recently selected host id, or null/undefined when none was recorded.
 * @returns the selected (inherited, or fallback) host, or undefined when none is prepared.
 * @throws VosSessionHostUnavailableError when the Session selected a host that cannot be used.
 */
export function selectVosHost(hosts, selection, sessionId, lastSelected) {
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
  if (typeof lastSelected === 'string' && lastSelected !== '') {
    const inherited = hosts.find(item => item.id === lastSelected
      && typeof item.password === 'string' && item.password !== '')
    if (inherited !== undefined) return inherited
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

  function normalizeSelection(value) {
    const map = {}
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return map
    for (const [sessionId, hostId] of Object.entries(value)) {
      if (isSessionId(sessionId) && typeof hostId === 'string' && HOST_ID.test(hostId)) map[sessionId] = hostId
    }
    return map
  }

  async function readState() {
    const empty = { sessions: {}, lastSelected: null }
    let text
    try {
      text = await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return empty
      throw error
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      return empty
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return empty
    if (parsed.version !== STORE_VERSION) {
      return { sessions: normalizeSelection(parsed), lastSelected: null }
    }
    const lastSelected = typeof parsed.lastSelected === 'string' && HOST_ID.test(parsed.lastSelected)
      ? parsed.lastSelected : null
    return { sessions: normalizeSelection(parsed.sessions), lastSelected }
  }

  async function writeState(state) {
    const tmp = `${filePath}.${randomUUID()}.tmp`
    try {
      const envelope = { version: STORE_VERSION, lastSelected: state.lastSelected, sessions: state.sessions }
      await fs.writeFile(tmp, `${JSON.stringify(envelope, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
      await fs.rename(tmp, filePath)
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {})
    }
  }

  return {
    /**
     * Load per-Session selections and the most recently selected host.
     * @returns Session id to host id selections plus the global `lastSelected` host id.
     */
    loadState() {
      return readState()
    },

    /**
     * Read one Session's selected host id.
     * @param sessionId - Session whose selection is read.
     * @returns the selected host id, or null while the Session inherits the default host.
     */
    async get(sessionId) {
      if (!isSessionId(sessionId)) return null
      await writes.catch(() => {})
      const { sessions } = await readState()
      return sessions[sessionId] ?? null
    },

    /**
     * Record or clear one Session's selected host.
     *
     * Selecting a host also records it as `lastSelected` for Sessions without
     * their own selection; clearing a Session's selection leaves `lastSelected`
     * unchanged.
     * @param sessionId - Session whose selection changes.
     * @param hostId - saved host id to bind, or null to return the Session to the default host.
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
        const state = await readState()
        if (hostId === null || hostId === undefined) {
          delete state.sessions[sessionId]
        } else {
          state.sessions[sessionId] = hostId
          state.lastSelected = hostId
        }
        await writeState(state)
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
 * @param lastSelected - most recently selected host id, or null/undefined when none was recorded.
 * @returns ids, names, origins, and the host id a Session without its own selection uses.
 */
export function hostOptionsOf(hosts, lastSelected) {
  const inherited = typeof lastSelected === 'string' && lastSelected !== ''
    ? hosts.find(host => host.id === lastSelected
      && typeof host.password === 'string' && host.password !== '')
    : undefined
  const active = inherited ?? fallbackVosHost(hosts)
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
