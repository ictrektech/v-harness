/** Pre-Host persistence for setup wizard completion and shell-level choices. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import {
  isDesktopAppIcon,
  isSetupNetworkExposure,
  type DesktopAppIcon,
  type SetupNetworkExposure,
} from './setup-wizard-api.ts'

const FILE_NAME = 'setup.json'
const DIRECTORY_NAME = 'desktop'

/** Shell-level choices persisted after setup completion or skip. */
export interface DesktopSetupState {
  readonly version: 1
  readonly outcome: 'completed' | 'skipped'
  readonly appIcon: DesktopAppIcon
  readonly browserAccess: boolean
  readonly networkExposure: SetupNetworkExposure
}

/** Validated defaults used while setup has not completed or for optional reads. */
export const DEFAULT_DESKTOP_SETUP_STATE: Omit<DesktopSetupState, 'outcome'> = Object.freeze({
  version: 1,
  appIcon: 'default',
  browserAccess: false,
  networkExposure: 'loopback',
})

/**
 * Path of the setup state file inside Electron userData.
 * @param userData - Electron userData directory.
 * @returns absolute state file path.
 */
export function desktopSetupStatePath(userData: string): string {
  return join(userData, DIRECTORY_NAME, FILE_NAME)
}

/**
 * Read the persisted setup marker; absence means setup has not run yet.
 * Invalid files are treated as absent so a user can still reach setup, while icon/network
 * leaves fall back to safe defaults.
 * @param userData - Electron userData directory.
 * @returns parsed state or undefined.
 */
export function readDesktopSetupState(userData: string): DesktopSetupState | undefined {
  const path = desktopSetupStatePath(userData)
  let raw: string
  try { raw = readFileSync(path, 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    return undefined
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    const row = value as Record<string, unknown>
    if (row.version !== 1 || (row.outcome !== 'completed' && row.outcome !== 'skipped')) return undefined
    const appIcon: DesktopAppIcon = isDesktopAppIcon(row.appIcon) ? row.appIcon : 'default'
    const browserAccess = row.browserAccess === true
    const exposure: SetupNetworkExposure = isSetupNetworkExposure(row.networkExposure) ? row.networkExposure : 'loopback'
    return Object.freeze({
      version: 1,
      outcome: row.outcome === 'completed' ? 'completed' : 'skipped',
      appIcon: row.appIcon === undefined ? 'default' : appIcon,
      browserAccess,
      networkExposure: browserAccess ? exposure : 'loopback',
    })
  } catch {
    return undefined
  }
}

/**
 * Atomically write the setup state marker.
 * @param userData - Electron userData directory.
 * @param state - validated state to persist.
 */
export async function writeDesktopSetupState(userData: string, state: DesktopSetupState): Promise<void> {
  await writeFileAtomic(desktopSetupStatePath(userData), `${JSON.stringify(state, undefined, 2)}\n`, {
    mode: 0o600,
    dirMode: 0o700,
  })
}

/**
 * Whether first-run setup must run before the Host starts.
 * @param options - marker existence and explicit skip switch.
 * @returns true when no setup marker exists and setup is not disabled.
 */
export function desktopSetupRequired(options: { readonly markerExists: boolean; readonly skipSetup?: boolean }): boolean {
  return !options.markerExists && options.skipSetup !== true
}

/**
 * Check the setup marker path without parsing it.
 * @param userData - Electron userData directory.
 * @returns whether the marker file exists.
 */
export function desktopSetupStateExists(userData: string): boolean {
  return readDesktopSetupState(userData) !== undefined
}

/**
 * Read the saved icon choice even while first-run setup is still in progress.
 * @param userData - Electron userData directory.
 * @returns saved icon, defaulting to `default`.
 */
export function readSavedAppIcon(userData: string): DesktopAppIcon {
  try {
    const value: unknown = JSON.parse(readFileSync(desktopSetupStatePath(userData), 'utf8'))
    if (typeof value === 'object' && value !== null && isDesktopAppIcon((value as Record<string, unknown>).appIcon)) {
      return (value as Record<string, unknown>).appIcon as DesktopAppIcon
    }
  } catch {
    // Missing or malformed file falls back to the default icon.
  }
  return 'default'
}

/**
 * Persist icon choice immediately while preserving any existing completion fields.
 * @param userData - Electron userData directory.
 * @param appIcon - chosen icon.
 */
export async function writeSavedAppIcon(userData: string, appIcon: DesktopAppIcon): Promise<void> {
  const path = desktopSetupStatePath(userData)
  let base: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) base = { ...(parsed as Record<string, unknown>) }
  } catch {
    // No prior state document.
  }
  base.appIcon = appIcon
  await writeFileAtomic(path, `${JSON.stringify(base, undefined, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
}
