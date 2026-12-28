/** Calling-Session scope for one MCP tool call's HTTP requests. */

import { AsyncLocalStorage } from 'node:async_hooks'

const scope = new AsyncLocalStorage<string | undefined>()

/**
 * Run one MCP tool call with its calling Session id available to the transport.
 * @param sessionId - calling Session id, or undefined outside an Agent call.
 * @param run - upstream call to run under that Session scope.
 * @returns the call's result.
 */
export function withMcpSession<T>(sessionId: string | undefined, run: () => Promise<T>): Promise<T> {
  return scope.run(sessionId, run)
}

/**
 * Read the Session id of the MCP tool call currently running, if any.
 * @returns the calling Session id, or undefined outside a Session-scoped call.
 */
export function currentMcpSession(): string | undefined {
  return scope.getStore()
}
