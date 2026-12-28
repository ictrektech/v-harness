/** Isolated pre-Host setup wizard window and its sender-checked IPC handlers. */

import { fileURLToPath } from 'node:url'
import { BrowserWindow, dialog, ipcMain, type BrowserWindowConstructorOptions, type IpcMainInvokeEvent } from 'electron'
import type { DesktopLocale } from './locale.ts'
import { performSetupPermission } from './setup-permissions.ts'
import {
  encodeSetupState,
  isDesktopAppIcon,
  parseSetupWizardSelection,
  SETUP_IPC,
  type SetupWizardSelection,
  type SetupWizardState,
} from './setup-wizard-api.ts'

/** Main-owned handlers called by the wizard window. */
export interface SetupWizardWindowOperations {
  readonly initialState: SetupWizardState
  readonly locale: DesktopLocale
  /** Persist and apply the icon immediately without closing the wizard. */
  readonly onIcon: (icon: SetupWizardSelection['appIcon']) => Promise<void>
  /** Commit all profile and shell settings. */
  readonly onComplete: (selection: SetupWizardSelection) => Promise<void>
  /** Record skip without changing profile settings. */
  readonly onSkip: () => Promise<void>
  /** Back up profile patch and disable third-party bundles. */
  readonly onDisablePlugins: () => Promise<void>
  /** Save the local LAN CA certificate to a user-chosen path. */
  readonly onExportLanCa: () => Promise<void>
  /** Optional caller hook when the user closes the window without completing or skipping. */
  readonly onClosedBeforeDecision?: () => void
}

/** Outcome of one wizard window lifetime. */
export type SetupWizardOutcome =
  | { readonly action: 'completed'; readonly selection: SetupWizardSelection }
  | { readonly action: 'skipped' }
  | { readonly action: 'closed' }

/**
 * Resolve window options for the 1040x720 setup surface.
 * @param locale - localized shell strings for the title and language argument.
 * @param initialState - state encoded into the sandboxed preload argument.
 * @returns Electron BrowserWindow options.
 */
export function setupWizardWindowOptions(locale: DesktopLocale, initialState: SetupWizardState): BrowserWindowConstructorOptions {
  return {
    width: 1040,
    height: 720,
    minWidth: 920,
    minHeight: 640,
    useContentSize: true,
    center: true,
    show: false,
    title: locale.id.startsWith('zh') ? '初始设置' : 'Initial setup',
    backgroundColor: '#FFFFFF',
    ...(process.platform === 'linux' ? { autoHideMenuBar: true } : {}),
    ...(process.platform === 'darwin' ? {
      titleBarStyle: 'hiddenInset' as const,
      trafficLightPosition: { x: 20, y: 18 },
    } : {}),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload-setup.cjs', import.meta.url)),
      additionalArguments: [
        `--dsh-setup-locale=${locale.id}`,
        `--dsh-setup-state=${encodeSetupState(initialState)}`,
      ],
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  }
}

/**
 * Open the wizard window and settle when it completes, skips, or closes.
 * Renderer-supplied selections are strictly validated in Main before they reach profile files.
 * @param options - wizard state and main-owned persistence callbacks.
 * @returns outcome promise and window handle.
 */
export function openSetupWizardWindow(
  options: SetupWizardWindowOperations,
): { readonly window: BrowserWindow; readonly result: Promise<SetupWizardOutcome> } {
  const { initialState, locale, onIcon, onComplete, onSkip, onDisablePlugins, onExportLanCa, onClosedBeforeDecision } = options
  const window = new BrowserWindow(setupWizardWindowOptions(locale, initialState))
  let settled: SetupWizardOutcome | undefined
  let closed = false
  let busy = false
  const allowedPluginNames = initialState.payloadPlugins.map(plugin => plugin.name)
  const disposeIpc = (): void => {
    for (const channel of Object.values(SETUP_IPC)) ipcMain.removeHandler(channel)
  }
  const assertSender = (event: IpcMainInvokeEvent): void => {
    if (closed || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('desktop setup: rejected action from an unowned frame')
    }
  }
  const finish = (value: SetupWizardOutcome): void => {
    settled = value
    disposeIpc()
    if (!window.isDestroyed()) window.close()
  }

  ipcMain.handle(SETUP_IPC.selectIcon, async (event, icon: unknown) => {
    assertSender(event)
    if (!isDesktopAppIcon(icon)) throw new Error('desktop setup: invalid app icon')
    await onIcon(icon)
  })
  ipcMain.handle(SETUP_IPC.confirmLan, async (event) => {
    assertSender(event)
    const zh = locale.id.startsWith('zh')
    const answer = await dialog.showMessageBox(window, {
      type: 'warning',
      title: zh ? '开启局域网访问？' : 'Enable local-network access?',
      message: zh ? '同一局域网中的其他设备可以访问这个桌面环境' : 'Devices on your local network will be able to reach this desktop',
      detail: zh
        ? '只有持有登录链接并信任本机证书的设备可以登录。请只在可信局域网中开启。连接使用 HTTPS；访问设备需要安装并信任本机提供的证书。'
        : 'Only devices holding the login link that trust this computer’s certificate can sign in. Enable only on a trusted network. Connections use HTTPS and require trusting the local certificate.',
      buttons: zh ? ['保持仅本机访问', '开启局域网访问'] : ['Keep this computer only', 'Enable local-network access'],
      defaultId: 0,
      cancelId: 0,
    })
    return answer.response === 1
  })
  ipcMain.handle(SETUP_IPC.complete, async (event, value: unknown) => {
    assertSender(event)
    if (busy || settled !== undefined) return
    const selection = parseSetupWizardSelection(value, allowedPluginNames, initialState.dshMarketAvailable)
    busy = true
    try {
      await onComplete(selection)
      finish({ action: 'completed', selection })
    } finally {
      busy = false
    }
  })
  ipcMain.handle(SETUP_IPC.skip, async (event) => {
    assertSender(event)
    if (busy || settled !== undefined) return
    busy = true
    try {
      await onSkip()
      finish({ action: 'skipped' })
    } finally {
      busy = false
    }
  })
  ipcMain.handle(SETUP_IPC.permissionAction, async (event, permission: unknown, action: unknown) => {
    assertSender(event)
    if (permission !== 'microphone' && permission !== 'screen' && permission !== 'accessibility') throw new Error('desktop setup: invalid permission')
    if (action !== 'query' && action !== 'request' && action !== 'openSettings') throw new Error('desktop setup: invalid permission action')
    return performSetupPermission(permission, action)
  })
  ipcMain.handle(SETUP_IPC.disablePlugins, async (event) => {
    assertSender(event)
    if (busy) return
    busy = true
    try { await onDisablePlugins() } finally { busy = false }
  })
  ipcMain.handle(SETUP_IPC.exportLanCa, async (event) => {
    assertSender(event)
    await onExportLanCa()
  })
  ipcMain.handle(SETUP_IPC.close, (event) => {
    assertSender(event)
    disposeIpc()
    if (!window.isDestroyed()) window.close()
  })

  const result = new Promise<SetupWizardOutcome>((resolve) => {
    window.once('closed', () => {
      closed = true
      disposeIpc()
      if (settled !== undefined) {
        resolve(settled)
        return
      }
      onClosedBeforeDecision?.()
      resolve({ action: 'closed' })
    })
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => { event.preventDefault() })
  const htmlPath = fileURLToPath(new URL('../renderer/setup.html', import.meta.url))
  void window.loadFile(htmlPath).then(() => {
    if (!window.isDestroyed()) window.show()
  }).catch((error: unknown) => {
    console.error('desktop setup: failed to load wizard document', error)
    if (!window.isDestroyed()) window.close()
  })
  return { window, result }
}
