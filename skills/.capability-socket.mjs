/**
 * Where one shipped skill reaches its capability transport.
 *
 * POSIX keeps the historical file socket below DSH_HOME (the web gateway and
 * the desktop Host's capability plugin bind the same names). Windows has no
 * file sockets, so the transport and the skill agree on one named pipe per
 * capability, suffixed with a digest of the DSH_HOME — the same rule
 * `@deepseek-ai/dsh-host-vh-capabilities` applies when it binds.
 */

import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * The shared Harness home this skill's capability endpoints live in.
 * @returns {string} absolute DSH_HOME.
 */
export function capabilityHome() {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

/**
 * Resolve the transport endpoint for one capability.
 * @param {string} name - capability name, matching the socket file stem.
 * @returns {string} unix socket path, or the Windows named pipe for it.
 */
export function capabilitySocket(name) {
  const home = capabilityHome()
  if (process.platform !== 'win32') return join(home, `${name}.sock`)
  const digest = createHash('sha256').update(home).digest('hex').slice(0, 16)
  return `\\\\.\\pipe\\v-harness-${name}-${digest}`
}

/**
 * Headers that identify the calling Session to the capability transport.
 *
 * The Host's shell tools export `DSH_SESSION_ID` for every model shell call;
 * the desktop VOS bridge routes the request to the VOS host that Session
 * selected. Absent outside a Session (local debugging stays on the fallback host).
 * @returns {{ 'x-dsh-session-id'?: string }} header fragment to merge into a capability request.
 */
export function capabilitySessionHeaders() {
  const session = process.env.DSH_SESSION_ID
  return typeof session === 'string' && session !== '' ? { 'x-dsh-session-id': session } : {}
}
