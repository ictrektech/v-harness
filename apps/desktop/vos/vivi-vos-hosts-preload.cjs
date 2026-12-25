const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('viviVos', {
  chinese: process.argv.includes('--vivi-language=zh'),
  standalone: process.argv.includes('--vivi-standalone'),
  platform: process.platform,
  request: (command, data) => ipcRenderer.invoke('vivi:vos-hosts', command, data),
});
