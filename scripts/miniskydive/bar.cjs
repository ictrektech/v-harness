const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('viviBar', {
  send: (command, value) => ipcRenderer.send('vivi:bar', command, value),
  listen: handler => ipcRenderer.on('vivi:paint', (_, value) => handler(value)),
});
