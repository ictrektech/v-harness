const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('viviVos', {
  chinese: process.argv.includes('--vivi-language=zh'),
  request: (command, data) => ipcRenderer.invoke('vivi:vos-hosts', command, data),
});
