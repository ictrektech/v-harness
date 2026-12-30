import {consoleClient} from './console.mjs'
import {services,conversations} from './directory.mjs'
import {app, WebContentsView, ipcMain, safeStorage, shell} from 'electron'
import {existsSync, readFileSync, writeFileSync, renameSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {controller} from './controller.mjs'

import {mountBot} from './dock.mjs'
let current, chat, owner, generation=0, turn, policy
function detach() {
  generation++
  if (owner && !owner.isDestroyed()) {
    owner.contentView.removeChildView(current)
    void owner.webContents.executeJavaScript('window.viviBotDock?.close()').catch(()=>{})
  }
  owner=undefined
}
const local = name => fileURLToPath(new URL(name,import.meta.url))
const file = engine => join(app.getPath('userData'),'vivibot-'+engine+'.bin')
function load(engine) {
  if (existsSync(file(engine))) return JSON.parse(safeStorage.decryptString(readFileSync(file(engine))))
}
function save(engine,value) {
  const path = file(engine)
  if (!value) return rmSync(path,{force:true})
  if (!safeStorage.isEncryptionAvailable() || (process.platform==='linux' && safeStorage.getSelectedStorageBackend?.()==='basic_text')) throw Error('storage')
  writeFileSync(path+'.tmp',safeStorage.encryptString(JSON.stringify(value)),{mode:0o600})
  renameSync(path+'.tmp',path)
}
const product=app.getName().toLowerCase()
const appId=/harness|dsh/.test(product)?'viviharness':/chamber/.test(product)?'vivichamber':/code/.test(product)?'vivicode':'vivipi'
const directory=consoleClient({load,save,open:url=>shell.openExternal(url),app:appId,
  platform:process.platform==='darwin'?'macos':'windows',version:app.getVersion(),allowed:()=>policy?.()})
let resumed=false
ipcMain.handle('vivi:bot',(event,command,data)=>{
  if (!current || event.sender!==current.webContents || event.senderFrame!==event.sender.mainFrame ||
      event.senderFrame?.url.split('?')[0]!==new URL('chat.html',import.meta.url).href) throw Error('denied')
  if(command==='directory' && ['connect','list','disconnect'].includes(data))return directory(data)
  if(command==='consoleDevices') return shell.openExternal('https://console.ictrek.com/console/devices/list')
  if(command==='services'&&policy?.()){
    const saved=load('OpenBot')?.config
    if(data.token)return services(data)
    if(!saved||saved.origin!==data.origin||saved.org!==data.org)throw Error('sign in')
    return services(saved)
  }
  if(command==='conversations' && policy?.()) return conversations(data)
  if(command==='createKey') return shell.openExternal('https://token.ictrek.com/#/console/keys')
  if(command==='context') return owner?.webContents.executeJavaScript('window.viviBotDock?.context()')
  return chat.request(command,data)
})
app.once('before-quit',event=>{
  chat?.stop()
  if(!resumed)return
  event.preventDefault()
  Promise.race([directory('offline'),new Promise(resolve=>setTimeout(resolve,1200))]).catch(()=>{}).finally(()=>app.quit())
})
export async function openBot(hostWindow,locale,allowed,host) {
  if (!allowed() || !hostWindow || hostWindow.isDestroyed()) throw Error('blocked')
  detach()
  const ticket=generation
  const page=hostWindow.webContents
  const language=String(locale||app.getLocale())
  policy=allowed
  if(!resumed && allowed()){resumed=true;void directory('resume').catch(()=>{})}
  turn=host
  const notify=engine=>current?.webContents.send('vivi:changed',engine)
  chat ??= controller({load,save,allowed:()=>policy(),host:host?(...args)=>turn(...args):undefined,notify})
  if(!current){
    current=new WebContentsView({webPreferences:{preload:local('preload.cjs'),partition:'vivibot',sandbox:true,contextIsolation:true,nodeIntegration:false}})
    const wc=current.webContents
    wc.setWindowOpenHandler(()=>({action:'deny'}))
    wc.on('will-navigate',e=>e.preventDefault())
    wc.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false))
    wc.once('destroyed',()=>{if(current?.webContents===wc){detach();current=undefined}})
    try {await wc.loadFile(local('chat.html'),{query:{locale:language,host:host?app.getName():''}})}
    catch(error){if(!wc.isDestroyed())wc.close();throw error}
  }
  if(ticket!==generation || page.isDestroyed() || !allowed())return
  const view=current
  owner=hostWindow
  const clear=()=>{if(ticket===generation)detach()}
  hostWindow.once('closed',clear)
  page.once('did-navigate',clear)
  async function layout(){
    const rect=await page.executeJavaScript('window.viviBotDock?.read()')
    if(ticket!==generation||!rect||!allowed())return false
    const zoom=page.getZoomFactor()
    const bounds={}
    for(const key of ['x','y','width','height']){
      if(!Number.isFinite(rect[key])||rect[key]<0)return false
      bounds[key]=Math.round(rect[key]*zoom)
    }
    view.setBounds(bounds)
    return true
  }
  try {
    await page.executeJavaScript('('+mountBot.toString()+')('+JSON.stringify(language)+',null,'+(!host)+')')
    if(!await layout()){clear();return}
    hostWindow.contentView.addChildView(view)
    view.webContents.send('vivi:locale',language)
    view.webContents.focus()
    void (async()=>{
      try{while(await layout()){}}
      catch{clear()}
      finally{clear();hostWindow.off('closed',clear);page.off('did-navigate',clear)}
    })()
  }catch(error){clear();throw error}
}
export function lock() {
  chat?.stop()
  detach()
  current?.webContents.close()
}
