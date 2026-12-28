/** Renderer-safe contract shared by the pre-Host setup wizard, its preload, and main. */

/** Which application icon artwork the Desktop shell shows. */
export type DesktopAppIcon = 'default' | 'classic'
/** Network scope allowed for ordinary browser access. */
export type SetupNetworkExposure = 'loopback' | 'lan'
/** Primary plugin market offered by Desktop. */
export type SetupMarketKind = 'dsh-market' | 'official'
/** System permission kinds surfaced by the Computer Use step. */
export type SetupPermissionKind = 'microphone' | 'screen' | 'accessibility'

/** Choices submitted from the setup wizard. */
export interface SetupWizardSelection {
  readonly appIcon: DesktopAppIcon
  readonly marketEnabled: boolean
  readonly market: SetupMarketKind
  readonly customIndexEnabled: boolean
  readonly customIndexUrl: string
  /** Registry payload plugin package name → whether its bundle is enabled. */
  readonly payloadPlugins: Readonly<Record<string, boolean>>
  readonly remoteControl: boolean
  readonly computerUse: boolean
  readonly browserAccess: boolean
  readonly networkExposure: SetupNetworkExposure
}

/** One preinstalled payload plugin row shown on the plugin step. */
export interface SetupPayloadPluginRow {
  readonly name: string
  readonly version: string
  readonly enabled: boolean
}

/** Initial state supplied by Main to the isolated wizard renderer. */
export interface SetupWizardState {
  readonly profile: string
  readonly platform: string
  /** True on first-run setup; false when reopened from menu or tray. */
  readonly required: boolean
  /** Initial wizard page index (0 welcome … 5 recovery). */
  readonly initialStep: number
  readonly appIcon: DesktopAppIcon
  readonly marketEnabled: boolean
  readonly market: SetupMarketKind
  readonly customIndexEnabled: boolean
  readonly customIndexUrl: string
  readonly payloadPlugins: readonly SetupPayloadPluginRow[]
  readonly remoteControl: boolean
  readonly computerUse: boolean
  readonly browserAccess: boolean
  readonly networkExposure: SetupNetworkExposure
  readonly dshMarketAvailable: boolean
  readonly defaultIndexUrl: string
  readonly lanAddresses: readonly string[]
}

/** One permission row snapshot for the permissions dialog. */
export interface SetupPermissionSnapshot {
  readonly permission: SetupPermissionKind
  readonly status: 'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown'
  readonly canRequest: boolean
  readonly canOpenSettings: boolean
}

/** Private IPC channels installed only while the setup wizard window exists. */
export const SETUP_IPC = {
  readState: 'dsh-setup:read-state',
  selectIcon: 'dsh-setup:select-icon',
  confirmLan: 'dsh-setup:confirm-lan',
  complete: 'dsh-setup:complete',
  skip: 'dsh-setup:skip',
  permissionAction: 'dsh-setup:permission-action',
  disablePlugins: 'dsh-setup:disable-plugins',
  exportLanCa: 'dsh-setup:export-lan-ca',
  close: 'dsh-setup:close',
} as const

/** Isolated preload API available to the setup wizard page. */
export interface SetupApi {
  /** Whether the window locale is Chinese. */
  readonly localeIsZh: boolean
  /** Initial state supplied synchronously by Main at window creation. */
  readonly initialState: SetupWizardState
  /** Persist and apply an icon choice immediately. @param icon - chosen artwork. */
  selectIcon(icon: DesktopAppIcon): Promise<void>
  /** Ask the native confirmation dialog for LAN exposure. @returns whether the user confirmed. */
  confirmLan(): Promise<boolean>
  /**
   * Validate and persist choices into the profile and shell settings.
   * @param selection - user choices.
   */
  complete(selection: SetupWizardSelection): Promise<void>
  /** Record explicit skip and leave the current profile choices untouched. */
  skip(): Promise<void>
  /**
   * Read, request, or open OS settings for one permission.
   * @param permission - system permission.
   * @param action - operation to perform.
   */
  permissionAction(permission: SetupPermissionKind, action: 'query' | 'request' | 'openSettings'): Promise<SetupPermissionSnapshot>
  /** Back up profile patch, disable third-party bundles, and return to the current step. */
  disablePlugins(): Promise<void>
  /** Export the local CA certificate to a user-chosen file. */
  exportLanCa(): Promise<void>
  /** Close the window without committing a first-run choice. */
  close(): Promise<void>
}

/** Private payload-only plugin names never exposed as togglable bundles. */
export const NON_SELECTABLE_PAYLOAD_PLUGINS: ReadonlySet<string> = new Set(['openmotion-dsh'])

/** Default index URL preconfigured when the official custom-index market is enabled without a URL. */
export const DEFAULT_SETUP_MARKET_INDEX_URL = 'https://cdn.jsdelivr.net/gh/realguan/dsh-plugin-market@dist/dsh-index.json'

/**
 * Narrow an unknown value to an app icon choice.
 * @param value - candidate value.
 * @returns whether value is `default` or `classic`.
 */
export function isDesktopAppIcon(value: unknown): value is DesktopAppIcon {
  return value === 'default' || value === 'classic'
}

/**
 * Narrow an unknown value to a network exposure choice.
 * @param value - candidate value.
 * @returns whether value is `loopback` or `lan`.
 */
export function isSetupNetworkExposure(value: unknown): value is SetupNetworkExposure {
  return value === 'loopback' || value === 'lan'
}

function exactBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`setup wizard: ${label} must be a boolean`)
  return value
}

/**
 * Validate an index URL accepted by the official plugin-market config schema.
 * @param value - candidate URL.
 * @returns normalized URL without surrounding whitespace.
 */
export function validateMarketIndexUrl(value: string): string {
  const trimmed = value.trim()
  if (!/^(?:https?|git\+(?:https|ssh)):\/\/\S+$/u.test(trimmed)) {
    throw new Error('setup wizard: custom index URL must be an https:// or git+https:// URL')
  }
  if (/\s/u.test(trimmed)) throw new Error('setup wizard: custom index URL must not contain whitespace')
  return trimmed
}

/**
 * Strictly validate a renderer-supplied selection at the IPC boundary.
 * @param value - untrusted selection.
 * @param allowedPayloadPlugins - payload plugin names that may be toggled.
 * @param dshMarketAvailable - whether the `dshmarket` bundle is staged.
 * @returns normalized frozen selection.
 */
export function parseSetupWizardSelection(
  value: unknown,
  allowedPayloadPlugins: readonly string[],
  dshMarketAvailable: boolean,
): SetupWizardSelection {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('setup wizard: selection must be an object')
  }
  const source = value as Record<string, unknown>
  const allowed = new Set(allowedPayloadPlugins)
  const rawPlugins = source.payloadPlugins
  if (typeof rawPlugins !== 'object' || rawPlugins === null || Array.isArray(rawPlugins)) {
    throw new Error('setup wizard: payloadPlugins must be an object')
  }
  const payloadEntries = rawPlugins as Record<string, unknown>
  if (Object.keys(payloadEntries).some(name => !allowed.has(name))) {
    throw new Error('setup wizard: payloadPlugins contains an unknown plugin')
  }
  const payloadPlugins: Record<string, boolean> = {}
  for (const name of allowedPayloadPlugins) {
    payloadPlugins[name] = payloadEntries[name] === undefined ? true : exactBoolean(payloadEntries[name], `payloadPlugins.${name}`)
  }
  if (!isDesktopAppIcon(source.appIcon)) throw new Error('setup wizard: invalid appIcon')
  const appIcon: DesktopAppIcon = source.appIcon === 'classic' ? 'classic' : 'default'
  const marketEnabled = exactBoolean(source.marketEnabled, 'marketEnabled')
  if (source.market !== 'dsh-market' && source.market !== 'official') throw new Error('setup wizard: invalid market')
  const market: SetupMarketKind = source.market === 'dsh-market' ? 'dsh-market' : 'official'
  if (marketEnabled && market === 'dsh-market' && !dshMarketAvailable) {
    throw new Error('setup wizard: dsh-market is not available in this installation')
  }
  const customIndexEnabled = exactBoolean(source.customIndexEnabled, 'customIndexEnabled')
  if (typeof source.customIndexUrl !== 'string') throw new Error('setup wizard: customIndexUrl must be a string')
  const customIndexUrl = customIndexEnabled
    ? validateMarketIndexUrl(source.customIndexUrl)
    : source.customIndexUrl.trim()
  const browserAccess = exactBoolean(source.browserAccess, 'browserAccess')
  if (!isSetupNetworkExposure(source.networkExposure)) throw new Error('setup wizard: invalid networkExposure')
  const networkExposure: SetupNetworkExposure = browserAccess && source.networkExposure === 'lan' ? 'lan' : 'loopback'
  return Object.freeze({
    appIcon,
    marketEnabled,
    market,
    customIndexEnabled,
    customIndexUrl,
    payloadPlugins: Object.freeze(payloadPlugins),
    remoteControl: exactBoolean(source.remoteControl, 'remoteControl'),
    computerUse: exactBoolean(source.computerUse, 'computerUse'),
    browserAccess,
    networkExposure,
  })
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

function base64ToBytes(encoded: string): Uint8Array {
  const standard = encoded.replaceAll('-', '+').replaceAll('_', '/')
  const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

/**
 * Encode wizard initial state for a process argument without shell-unsafe characters.
 * @param state - initial wizard state.
 * @returns base64url JSON string.
 */
export function encodeSetupState(state: SetupWizardState): string {
  return bytesToBase64(new TextEncoder().encode(JSON.stringify(state)))
}

/**
 * Decode a wizard initial-state argument.
 * @param encoded - base64url JSON string from argv.
 * @returns decoded state, or undefined when malformed.
 */
export function decodeSetupState(encoded: string): SetupWizardState | undefined {
  try {
    if (encoded.length === 0 || encoded.length > 128 * 1024 || !/^[A-Za-z0-9_-]+$/u.test(encoded)) return undefined
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(base64ToBytes(encoded)))
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    const row = value as Record<string, unknown>
    if (typeof row.profile !== 'string' || typeof row.platform !== 'string' || !isDesktopAppIcon(row.appIcon)) return undefined
    return value as SetupWizardState
  } catch {
    return undefined
  }
}
