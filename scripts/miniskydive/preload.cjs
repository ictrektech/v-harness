const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mini', {
  zh: process.argv.includes('--vivi-language=zh'),
  dark: process.argv.includes('--vivi-theme=dark'),
  request: (action, data) => ipcRenderer.invoke('vivi:mini', action, data),
});
