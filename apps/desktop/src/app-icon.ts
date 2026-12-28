/** Application icon paths and live Dock, window, tray, and shortcut icon application. */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { App, BrowserWindow, NativeImage, Tray } from 'electron'
import type { DesktopAppIcon } from './setup-wizard-api.ts'
import { syncLinuxDesktopEntry, syncWindowsShortcuts, windowsShortcutDirectories, type WindowsShortcutShell } from './installed-app-icon.ts'

export type { DesktopAppIcon } from './setup-wizard-api.ts'

/** Roots needed to locate icon files in development and in a packaged application. */
export interface AppIconLocations {
  readonly platform: NodeJS.Platform
  readonly packaged: boolean
  readonly appPath: string
  readonly resourcesPath: string
  readonly icon: DesktopAppIcon
}

function classicDir(locations: AppIconLocations): string {
  return locations.packaged
    ? join(locations.resourcesPath, 'app-icons', 'classic')
    : join(locations.appPath, 'resources', 'app-icons', 'classic')
}

/**
 * Path of the window frame icon, or undefined on macOS where windows do not carry custom icons.
 * @param locations - icon roots and selection.
 * @returns icon path or undefined.
 */
export function appWindowIconPath(locations: AppIconLocations): string | undefined {
  if (locations.platform === 'darwin') return undefined
  if (locations.icon === 'classic') {
    return locations.platform === 'win32'
      ? join(classicDir(locations), 'app-icon.ico')
      : join(classicDir(locations), 'app-icon.png')
  }
  return locations.packaged
    ? join(locations.resourcesPath, 'icon.png')
    : join(locations.appPath, 'resources', locations.platform === 'win32' ? 'icon-windows.png' : 'icon-macos.png')
}

/**
 * Path of the tray icon for the selected artwork.
 * @param locations - icon roots and selection.
 * @returns tray icon path.
 */
export function appTrayIconPath(locations: AppIconLocations): string {
  if (locations.icon === 'classic') {
    return locations.platform === 'win32'
      ? join(classicDir(locations), 'app-icon.ico')
      : join(classicDir(locations), 'app-icon.png')
  }
  if (locations.platform === 'win32') {
    return locations.packaged
      ? join(locations.resourcesPath, 'tray.ico')
      : join(locations.appPath, 'resources', 'tray-windows.ico')
  }
  return locations.packaged
    ? join(locations.resourcesPath, 'icon.png')
    : join(locations.appPath, 'resources', 'icon-windows.png')
}

/**
 * Dock image path on macOS, or null to keep the signed bundle's own icon.
 * @param locations - icon roots and selection.
 * @returns path, or null for bundle default, or undefined outside macOS.
 */
export function appDockIconPath(locations: AppIconLocations): string | null | undefined {
  if (locations.platform !== 'darwin') return undefined
  return locations.icon === 'default' ? null : join(classicDir(locations), 'app-icon-mac.png')
}

/** Electron services needed to apply an icon without importing Electron into pure helpers. */
export interface AppIconRuntime {
  readonly app: App
  readonly shell: WindowsShortcutShell
  readonly createEmptyImage: () => NativeImage
  readonly createImageFromPath: (path: string) => NativeImage
  readonly windows: () => readonly BrowserWindow[]
  readonly tray: () => Tray | undefined
  readonly shortcutName: string
  readonly desktopId: string
}

/**
 * Apply a saved icon choice to Dock, open windows, tray, and installed shortcuts/desktop entries.
 * Every failure of an external shortcut write is reported in the result, never throws into startup.
 * @param locations - icon roots and selection.
 * @param runtime - Electron boundary services.
 */
export function applyAppIcon(locations: AppIconLocations, runtime: AppIconRuntime): void {
  const dockPath = appDockIconPath(locations)
  if (dockPath !== undefined && runtime.app.dock !== undefined) {
    try {
      runtime.app.dock.setIcon(dockPath === null ? runtime.createEmptyImage() : runtime.createImageFromPath(dockPath))
    } catch (error) {
      console.warn('desktop app icon: Dock icon update failed', error)
    }
  }
  const windowIcon = appWindowIconPath(locations)
  if (windowIcon !== undefined) {
    for (const window of runtime.windows()) {
      if (window.isDestroyed()) continue
      try { window.setIcon(windowIcon) } catch (error) { console.warn('desktop app icon: window icon update failed', error) }
    }
  }
  const tray = runtime.tray()
  if (tray !== undefined && !tray.isDestroyed()) {
    try {
      const image = runtime.createImageFromPath(appTrayIconPath(locations))
      if (!image.isEmpty()) tray.setImage(image)
    } catch (error) {
      console.warn('desktop app icon: tray icon update failed', error)
    }
  }
  try {
    if (locations.platform === 'win32' && locations.packaged) {
      const defaultExeIcon = runtime.app.getPath('exe')
      const classicIco = join(classicDir(locations), 'app-icon.ico')
      const wanted = locations.icon === 'classic' && existsSync(classicIco) ? classicIco : defaultExeIcon
      syncWindowsShortcuts({
        icon: wanted,
        ours: [defaultExeIcon, classicIco],
        execPath: defaultExeIcon,
        name: runtime.shortcutName,
        directories: windowsShortcutDirectories({ desktop: runtime.app.getPath('desktop'), appData: runtime.app.getPath('appData') }, process.env),
        shell: runtime.shell,
      })
    } else if (locations.platform === 'linux' && locations.packaged) {
      const classicPng = join(classicDir(locations), 'app-icon.png')
      const defaultPng = join(locations.resourcesPath, 'icon.png')
      syncLinuxDesktopEntry({
        image: locations.icon === 'classic' ? classicPng : defaultPng,
        label: locations.icon,
        execPath: runtime.app.getPath('exe'),
        desktopId: runtime.desktopId,
        home: runtime.app.getPath('home'),
        env: process.env,
      })
    }
  } catch (error) {
    console.warn('desktop app icon: installed shortcut sync failed', error)
  }
}
