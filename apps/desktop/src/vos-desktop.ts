/** Loads the desktop-owned VOS host manager and MiniSkydive runtime. */

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Gateway-only desktop requests forwarded to the signed-in VOS host's v-harness gateway. */
export interface VosGatewayProxy {
  /** @returns the gateway response, or undefined when the path is served locally. */
  forward(request: Request): Promise<Response> | undefined
}

/** Saved VOS host option shown by the per-session host selector. */
export interface VosHostOption {
  /** Saved host id. */
  readonly id: string
  /** Display name shown by the selector. */
  readonly name: string
  /** Saved HTTPS origin. */
  readonly origin: string
  /** VOS account name, when saved. */
  readonly username?: string
}

/** Local VOS runtime returned by the Electron-owned host manager modules. */
export interface VosDesktopRuntime {
  configureVosAsr(): Promise<{
    origin: string
    key: string
    skillsDir?: string
    gateway?: VosGatewayProxy
    /** Loopback port of the capability gateway the Host's `VH_GATEWAY_PORT` points at. */
    capabilityPort?: number
  }>
  showVosHosts(): void
  vosSidebar?(owner: unknown, input: unknown, locale: string): Promise<unknown>
  /** Saved hosts offered to the per-session selector. */
  listVosHostOptions?(): Promise<{ activeId: string | null; hosts: readonly VosHostOption[] }>
  /** Read the VOS host id selected for one Session, or null for the fallback host. */
  getVosSessionHost?(sessionId: string): Promise<string | null>
  /** Record or clear the VOS host selected for one Session. */
  setVosSessionHost?(sessionId: string, hostId: string | null): Promise<string | null>
  showMail(locale: string): Promise<void>
  updateMailLocale(locale: string): void
  showMiniSkydive(directory: string, locale: string): Promise<void>
  closeVosRuntime(): void
  isVosWindow(window: unknown): boolean
}

/**
 * Import the desktop VOS runtime from the packaged resources or the source tree.
 * @param options - packaged flag, resources root, and development application root.
 * @returns the loaded desktop VOS runtime.
 */
export async function loadVosDesktopRuntime(options: {
  readonly packaged: boolean
  readonly resourcesPath: string
  readonly appPath: string
}): Promise<VosDesktopRuntime> {
  const entry = options.packaged
    ? join(options.resourcesPath, 'vos', 'vivi-vos-hosts.mjs')
    : join(options.appPath, 'vos', 'vivi-vos-hosts.mjs')
  return await import(pathToFileURL(entry).href) as VosDesktopRuntime
}
