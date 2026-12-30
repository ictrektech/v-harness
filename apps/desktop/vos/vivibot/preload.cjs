const {contextBridge, ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('viviBot', (command, data) => ipcRenderer.invoke('vivi:bot', command, data))
contextBridge.exposeInMainWorld('watchBot',(changed,language)=>{
  ipcRenderer.on('vivi:changed',(_,engine)=>changed(engine))
  ipcRenderer.on('vivi:locale',(_,locale)=>language(locale))
})
