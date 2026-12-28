import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appDockIconPath, appTrayIconPath, appWindowIconPath, applyAppIcon } from '../src/app-icon.ts'

let root: string | undefined
afterEach(() => {
  if (root !== undefined) rmSync(root, { recursive: true, force: true })
  root = undefined
})

describe('app icon path resolution and live apply', () => {
  it('resolves default and classic paths per platform', () => {
    const base = { packaged: false, appPath: '/app', resourcesPath: '/res' }
    expect(appWindowIconPath({ ...base, platform: 'darwin', icon: 'classic' })).toBeUndefined()
    expect(appWindowIconPath({ ...base, platform: 'win32', icon: 'default' })).toBe(join('/app', 'resources', 'icon-windows.png'))
    expect(appWindowIconPath({ ...base, platform: 'win32', icon: 'classic' })).toContain('classic/app-icon.ico')
    expect(appWindowIconPath({ ...base, platform: 'linux', icon: 'classic' })).toContain('classic/app-icon.png')
    expect(appDockIconPath({ ...base, platform: 'darwin', icon: 'default' })).toBeNull()
    expect(appDockIconPath({ ...base, platform: 'darwin', icon: 'classic' })).toContain('app-icon-mac.png')
    expect(appTrayIconPath({ ...base, platform: 'win32', icon: 'default' })).toBe(join('/app', 'resources', 'tray-windows.ico'))
  })

  it('applies window, tray and dock icons for classic without throwing', () => {
    root = mkdtempSync(join(tmpdir(), 'dsh-app-icon-'))
    mkdirSync(join(root, 'resources'), { recursive: true })
    const setIcon = vi.fn()
    const traySetImage = vi.fn()
    const dockSetIcon = vi.fn()
    const tray = { isDestroyed: () => false, setImage: traySetImage }
    applyAppIcon({ platform: 'darwin', packaged: false, appPath: root, resourcesPath: join(root, 'res'), icon: 'classic' }, {
      app: { dock: { setIcon: dockSetIcon } } as never,
      shell: { readShortcutLink: () => ({ target: '' }), writeShortcutLink: () => false },
      createEmptyImage: () => ({ empty: true } as never),
      createImageFromPath: path => ({ path, isEmpty: () => false } as never),
      windows: () => [{ isDestroyed: () => false, setIcon } as never],
      tray: () => tray as never,
      shortcutName: 'ViviHarness',
      desktopId: 'vivi.desktop',
    })
    expect(dockSetIcon).toHaveBeenCalledTimes(1)
    expect(traySetImage).toHaveBeenCalledTimes(1)
    // macOS skips window.setIcon for custom paths (appWindowIconPath is undefined).
    expect(setIcon).not.toHaveBeenCalled()
  })
})
