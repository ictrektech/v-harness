import {builtins} from './mcp.mjs'
import {direct} from './apps.mjs'
import {linked} from './linked.mjs'
import {consoleClient} from './console.mjs'
import {services,conversations,connectors} from './directory.mjs'
import {app, dialog, WebContentsView, ipcMain, safeStorage, shell} from 'electron'
import {existsSync, readFileSync, writeFileSync, renameSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {controller} from './controller.mjs'

import {mountBot} from './dock.mjs'
let manager
let current, chat, owner, generation=0, turn, policy
function detach() {
  linkedRequest?.stopActions()
  manager?.('close')
  manager=undefined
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
let savedHosts, linkedRequest
const localApps=direct({load:()=>load('DirectApps'),save:rows=>save('DirectApps',rows),allowed:()=>policy?.()})
let resumed=false
ipcMain.handle('vivi:bot',async (event,command,data)=>{
  if (!current || event.sender!==current.webContents || event.senderFrame!==event.sender.mainFrame ||
      event.senderFrame?.url.split('?')[0]!==new URL('chat.html',import.meta.url).href) throw Error('denied')
  if(['directApps','accountApps','mailApps'].includes(command)){
    if(!policy?.()||!data||typeof data!=='object')throw Error('denied')
    try{
      if(command==='directApps'&&data.action==='publicTools')return builtins
      if(command==='directApps')return await localApps(data)
      if(command==='accountApps'){
        const result=await directory(data)
        if(!policy?.())throw Error('denied')
        if(result.authorizationUrl){await shell.openExternal(result.authorizationUrl);return {authorizing:true}}
        return result
      }
      const mail=await savedHosts?.loadMail?.()
      if(!mail||!policy?.())throw Error('denied')
      return await mail.connectFromBot(data,()=>!!policy?.())
    }catch{throw Error('connection unavailable')}
  }
  if(command==='directory' && ['connect','list','disconnect'].includes(data))return directory(data)
  if(command==='consoleDevices') return shell.openExternal('https://console.ictrek.com/console/devices/list')
  if((command==='services'||command==='conversations')&&policy?.()){
    const read=command==='services'?services:conversations
    const saved=load('OpenBot')?.config
    if(data.token)return read(data)
    if(!saved||saved.origin!==data.origin||saved.org!==data.org)throw Error('sign in')
    return read({...saved,cursor:data.cursor})
  }
  if(command==='browseApps'&&policy?.())return shell.openExternal('https://my.open.bot/connections')
  if(command==='connectors'&&policy?.()){
    const result=await connectors(load('OpenBot')?.config,data)
    if(result.next==='consent'){
      if(!policy())throw Error('blocked')
      await shell.openExternal(result.url)
      return {next:'consent'}
    }
    return result
  }
  if(command==='createKey') return shell.openExternal('https://token.ictrek.com/#/console/keys')
  if(command==='context') return owner?.webContents.executeJavaScript('window.viviBotDock?.context()')
  if(command==='manageHosts'&&policy?.()&&owner){
    if(manager){manager('close');manager=undefined;return false}
    const win=owner, api=savedHosts, key='vivibot-'+generation
    const language=String(data.locale||app.getLocale())
    manager=op=>{
      const rect=current.getBounds(), zoom=win.webContents.getZoomFactor()
      const top=Math.min(116,rect.height/3)
      const bounds={x:rect.x/zoom,y:(rect.y+top)/zoom,width:rect.width/zoom,height:(rect.height-top)/zoom}
      return api.vosSidebar(win,{op,key,id:'',bounds},language)
    }
    try{await manager('show');return true}catch{manager=undefined;throw Error('manager')}
  }
  if(command==='hostAction'&&!owner)throw Error('detached')
  if(command==='hostAction'||command==='boundDevices'||command==='hosts'||command==='catalogue'||data?.engine?.startsWith?.('linked-'))return linkedRequest(command,data)
  return chat.request(command,data)
})
app.once('before-quit',event=>{
  chat?.stop()
  linkedRequest?.stop()
  if(!resumed)return
  event.preventDefault()
  Promise.race([directory('offline'),new Promise(resolve=>setTimeout(resolve,1200))]).catch(()=>{}).finally(()=>app.quit())
})
export async function openBot(hostWindow,locale,allowed,host,accounts) {
  if (!allowed() || !hostWindow || hostWindow.isDestroyed()) throw Error('blocked')
  detach()
  const ticket=generation
  const page=hostWindow.webContents
  const language=String(locale||app.getLocale())
  policy=allowed
  if(!resumed && allowed()){resumed=true;void directory('resume').catch(()=>{})}
  turn=host
  const notify=engine=>current?.webContents.send('vivi:changed',engine)
  savedHosts=accounts
  linkedRequest ??= linked({approve:async(label,request)=>{
    const win=owner
    if(!win||win.isDestroyed())return false
    const zh=app.getLocale().startsWith('zh')
    const {response}=await dialog.showMessageBox(win,{type:'question',defaultId:0,cancelId:0,
      buttons:zh?['取消','确认执行']:['Cancel','Run action'],message:label+' · '+request.method,
      detail:JSON.stringify(request,null,2)})
    return response===1&&owner===win&&!win.isDestroyed()
  },accounts:()=>savedHosts,local:()=>turn,allowed:()=>policy(),load,save,notify})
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
    if(manager)await manager("resize")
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
  linkedRequest?.stop()
  detach()
  current?.webContents.close()
}

export function updateLocale(language){
  current?.webContents.send('vivi:locale',String(language||app.getLocale()))
}
