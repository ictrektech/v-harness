import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'

vi.mock('../src/setup-permissions.ts', () => ({
  performSetupPermission: vi.fn(async (permission: string) => ({ permission, status: 'granted', canRequest: false, canOpenSettings: false })),
}))

const harness = vi.hoisted(() => {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
  const shown: FakeWindow[] = []
  class FakeWindow {
    destroyed = false
    shown = false
    closedHandlers: Array<() => void> = []
    webContents = { mainFrame: {}, setWindowOpenHandler: vi.fn(), on: vi.fn() }
    loadFile = vi.fn(async () => {})
    isDestroyed = () => this.destroyed
    once(event: string, handler: () => void) { if (event === 'closed') this.closedHandlers.push(handler) }
    show() { this.shown = true }
    close() { this.destroyed = true; for (const handler of this.closedHandlers) handler() }
    constructor() { shown.push(this) }
  }
  return {
    handlers, shown, FakeWindow,
    showMessageBox: vi.fn(async () => ({ response: 1 })),
    removeHandler: vi.fn((channel: string) => { handlers.delete(channel) }),
  }
})

vi.mock('electron', () => ({
  BrowserWindow: harness.FakeWindow,
  dialog: { showMessageBox: harness.showMessageBox },
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      harness.handlers.set(channel, handler)
    },
    removeHandler: harness.removeHandler,
  },
}))

import { openSetupWizardWindow } from '../src/setup-wizard-window.ts'
import { SETUP_IPC, type SetupWizardSelection, type SetupWizardState } from '../src/setup-wizard-api.ts'
import { resolveDesktopLocale } from '../src/locale.ts'

function initialState(): SetupWizardState {
  return {
    profile: 'desktop', platform: 'win32', required: true, initialStep: 0, appIcon: 'default',
    marketEnabled: true, market: 'dsh-market', customIndexEnabled: false, customIndexUrl: '',
    payloadPlugins: [{ name: 'dshmarket', version: '1', enabled: true }], remoteControl: false, computerUse: false,
    browserAccess: false, networkExposure: 'loopback', dshMarketAvailable: true, defaultIndexUrl: 'https://example.com/index.json', lanAddresses: [],
  }
}

function selection(): SetupWizardSelection {
  return {
    appIcon: 'classic', marketEnabled: true, market: 'dsh-market', customIndexEnabled: false, customIndexUrl: '',
    payloadPlugins: { dshmarket: false }, remoteControl: true, computerUse: true, browserAccess: false, networkExposure: 'loopback',
  }
}

const ownerEvent = (): IpcMainInvokeEvent => {
  const win = harness.shown.at(-1)!
  const webContents: { mainFrame: object } = win.webContents
  return { sender: webContents, senderFrame: webContents.mainFrame } as unknown as IpcMainInvokeEvent
}

beforeEach(() => {
  harness.handlers.clear()
  harness.shown.length = 0
})

describe('setup wizard window IPC', () => {
  it('validates sender, persists icon, and completes once', async () => {
    const onComplete = vi.fn(async () => {})
    const onIcon = vi.fn(async () => {})
    const opened = openSetupWizardWindow({
      initialState: initialState(), locale: resolveDesktopLocale('zh-CN'),
      onIcon, onComplete, onSkip: vi.fn(async () => {}), onDisablePlugins: vi.fn(async () => {}), onExportLanCa: vi.fn(async () => {}),
    })
    expect(opened.window).toBeDefined()
    const otherEvent = { sender: {}, senderFrame: {} } as unknown as IpcMainInvokeEvent
    await expect(harness.handlers.get(SETUP_IPC.selectIcon)!(otherEvent, 'classic')).rejects.toThrow('unowned frame')
    await expect(harness.handlers.get(SETUP_IPC.selectIcon)!(ownerEvent(), 'neon')).rejects.toThrow('invalid app icon')
    await harness.handlers.get(SETUP_IPC.selectIcon)!(ownerEvent(), 'classic')
    expect(onIcon).toHaveBeenCalledWith('classic')

    await harness.handlers.get(SETUP_IPC.complete)!(ownerEvent(), selection())
    await expect(opened.result).resolves.toEqual({ action: 'completed', selection: selection() })
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(harness.handlers.size).toBe(0)
  })

  it('keeps wizard open when persistence fails and resolves closed when user closes window', async () => {
    const onClosed = vi.fn()
    const opened = openSetupWizardWindow({
      initialState: initialState(), locale: resolveDesktopLocale('en'),
      onIcon: vi.fn(async () => {}), onComplete: vi.fn(async () => { throw new Error('disk full') }),
      onSkip: vi.fn(async () => {}), onDisablePlugins: vi.fn(async () => {}),
      onExportLanCa: vi.fn(async () => {}), onClosedBeforeDecision: onClosed,
    })
    await expect(harness.handlers.get(SETUP_IPC.complete)!(ownerEvent(), { bad: true })).rejects.toThrow()
    expect(harness.handlers.has(SETUP_IPC.complete)).toBe(true)
    harness.shown[0]!.close()
    await expect(opened.result).resolves.toEqual({ action: 'closed' })
    expect(onClosed).toHaveBeenCalledTimes(1)
  })

  it('returns LAN confirmation choice from native dialog and handles skip', async () => {
    const onSkip = vi.fn(async () => {})
    const opened = openSetupWizardWindow({
      initialState: initialState(), locale: resolveDesktopLocale('zh-CN'),
      onIcon: vi.fn(async () => {}), onComplete: vi.fn(async () => {}), onSkip,
      onDisablePlugins: vi.fn(async () => {}), onExportLanCa: vi.fn(async () => {}),
    })
    await expect(harness.handlers.get(SETUP_IPC.confirmLan)!(ownerEvent())).resolves.toBe(true)
    harness.showMessageBox.mockResolvedValueOnce({ response: 0 })
    await expect(harness.handlers.get(SETUP_IPC.confirmLan)!(ownerEvent())).resolves.toBe(false)
    await harness.handlers.get(SETUP_IPC.skip)!(ownerEvent())
    await expect(opened.result).resolves.toEqual({ action: 'skipped' })
    expect(onSkip).toHaveBeenCalledTimes(1)
  })
})
