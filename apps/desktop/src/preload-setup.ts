/** Sandboxed preload bridge for the isolated pre-Host setup wizard renderer. */

import { contextBridge, ipcRenderer } from 'electron'
import { installLinuxCaption } from './linux-caption.ts'
import {
  decodeSetupState,
  SETUP_IPC,
  type DesktopAppIcon,
  type SetupApi,
  type SetupPermissionKind,
  type SetupWizardSelection,
} from './setup-wizard-api.ts'

const localePrefix = '--dsh-setup-locale='
const statePrefix = '--dsh-setup-state='
const locale = process.argv.find(argument => argument.startsWith(localePrefix))?.slice(localePrefix.length)
const initialState = decodeSetupState(process.argv.find(argument => argument.startsWith(statePrefix))?.slice(statePrefix.length) ?? '')
if (locale === undefined || initialState === undefined) throw new Error('desktop setup: missing window locale or state')
if (process.platform === 'linux') installLinuxCaption(locale)

const api: SetupApi = {
  localeIsZh: locale.startsWith('zh'),
  initialState,
  selectIcon: (icon: DesktopAppIcon) => ipcRenderer.invoke(SETUP_IPC.selectIcon, icon) as Promise<void>,
  confirmLan: () => ipcRenderer.invoke(SETUP_IPC.confirmLan) as Promise<boolean>,
  complete: (selection: SetupWizardSelection) => ipcRenderer.invoke(SETUP_IPC.complete, selection) as Promise<void>,
  skip: () => ipcRenderer.invoke(SETUP_IPC.skip) as Promise<void>,
  permissionAction: (permission: SetupPermissionKind, action: 'query' | 'request' | 'openSettings') =>
    ipcRenderer.invoke(SETUP_IPC.permissionAction, permission, action),
  disablePlugins: () => ipcRenderer.invoke(SETUP_IPC.disablePlugins) as Promise<void>,
  exportLanCa: () => ipcRenderer.invoke(SETUP_IPC.exportLanCa) as Promise<void>,
  close: () => ipcRenderer.invoke(SETUP_IPC.close) as Promise<void>,
}
contextBridge.exposeInMainWorld('dshSetup', api)
