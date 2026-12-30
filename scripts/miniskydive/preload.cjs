const { contextBridge, ipcRenderer } = require('electron');
const locale = process.argv.find(arg => arg.startsWith('--vivi-language='))?.split('=')[1] || 'en';
contextBridge.exposeInMainWorld('mini', {
  locale, zh: locale.startsWith('zh'),
  dark: process.argv.includes('--vivi-theme=dark'),
  onState: callback => ipcRenderer.on('vivi:control-state', (_, state) => callback(state)),
  onLocale: callback => ipcRenderer.on('vivi:locale', (_, locale) => callback(locale)),
  request: (action, data) => ipcRenderer.invoke('vivi:mini', action, data),
});
