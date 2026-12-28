/** OS permission queries and settings panes used by the setup wizard Computer Use step. */

import { desktopCapturer, shell, systemPreferences } from 'electron'
import type { SetupPermissionKind, SetupPermissionSnapshot } from './setup-wizard-api.ts'

type PermissionStatus = SetupPermissionSnapshot['status']

function macStatus(permission: SetupPermissionKind): PermissionStatus {
  try {
    if (permission === 'accessibility') return systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'not-determined'
    if (permission === 'microphone') {
      const status = systemPreferences.getMediaAccessStatus('microphone')
      return status === 'granted' || status === 'denied' || status === 'restricted' ? status : 'not-determined'
    }
    const status = systemPreferences.getMediaAccessStatus('screen')
    if (status === 'granted') return 'granted'
    return 'not-determined'
  } catch {
    return 'unknown'
  }
}

function windowsStatus(permission: SetupPermissionKind): PermissionStatus {
  if (permission !== 'microphone') return 'granted'
  try {
    const status = systemPreferences.getMediaAccessStatus('microphone')
    return status === 'granted' || status === 'denied' || status === 'restricted' ? status : 'not-determined'
  } catch {
    return 'unknown'
  }
}

function settingsUrl(platform: NodeJS.Platform, permission: SetupPermissionKind): string | undefined {
  if (platform === 'darwin') {
    switch (permission) {
      case 'screen': return 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      case 'accessibility': return 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
      case 'microphone': return 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
    }
  }
  if (platform === 'win32') {
    switch (permission) {
      case 'microphone': return 'ms-settings:privacy-microphone'
      case 'screen': return 'ms-settings:privacy'
      case 'accessibility': return 'ms-settings:easeofaccess-mousepointer'
    }
  }
  return undefined
}

/**
 * Build a snapshot for one OS permission on the current platform.
 * @param permission - permission kind.
 * @param platform - current platform.
 * @returns snapshot.
 */
export function readSetupPermission(
  permission: SetupPermissionKind,
  platform: NodeJS.Platform = process.platform,
): SetupPermissionSnapshot {
  const status = platform === 'darwin' ? macStatus(permission) : platform === 'win32' ? windowsStatus(permission) : 'unknown'
  return Object.freeze({
    permission,
    status,
    canRequest: permission === 'microphone' ? status === 'not-determined' : permission === 'screen' && platform === 'darwin' && status !== 'granted',
    canOpenSettings: settingsUrl(platform, permission) !== undefined,
  })
}

/**
 * Perform a permission action and return the refreshed snapshot.
 * @param permission - permission kind.
 * @param action - query, request prompt, or open system settings.
 * @returns snapshot after the action settles.
 */
export async function performSetupPermission(
  permission: SetupPermissionKind,
  action: string,
): Promise<SetupPermissionSnapshot> {
  if (typeof permission !== 'string' || !['microphone', 'screen', 'accessibility'].includes(permission)) {
    throw new Error('desktop setup: unsupported permission')
  }
  if (action === 'query') return readSetupPermission(permission)
  if (action === 'openSettings') {
    const url = settingsUrl(process.platform, permission)
    if (url !== undefined) await shell.openExternal(url)
    return readSetupPermission(permission)
  }
  if (action !== 'request') throw new Error('desktop setup: unsupported permission action')
  if (process.platform === 'darwin') {
    if (permission === 'microphone') await systemPreferences.askForMediaAccess('microphone')
    else if (permission === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true)
    else {
      await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => [])
    }
  } else if (permission === 'microphone' && process.platform === 'win32') {
    await systemPreferences.askForMediaAccess('microphone')
  }
  return readSetupPermission(permission)
}
