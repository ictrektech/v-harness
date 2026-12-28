/** Calling-Session scope for PhotoCraft capability requests. */

import { AsyncLocalStorage } from 'node:async_hooks'

const scope = new AsyncLocalStorage<string | undefined>()

/**
 * Run one PhotoCraft tool call with the calling Session id available to the capability client.
 * @param sessionId - calling Session id, or undefined outside a Session.
 * @param run - tool body to run under that Session scope.
 * @returns the tool body's promise.
 */
export function withPhotocraftSession<T>(sessionId: string | undefined, run: () => Promise<T>): Promise<T> {
  return scope.run(sessionId, run)
}

/**
 * Read the Session id of the PhotoCraft tool call currently running, if any.
 * @returns the calling Session id, or undefined outside a Session-scoped call.
 */
export function currentPhotocraftSession(): string | undefined {
  return scope.getStore()
}
