import {BrowserWindow,WebContentsView} from 'electron'

// The renderer supplies layout only. File paths and privileged preloads stay in main.
function watchSettings(title,back) {
  const area=document.querySelector('[data-settings-panel-frame],.settings-shell .settings-content')
    || document.querySelector('[data-vivi-sidebar]')
  if(!area)return false
  window.viviSettingsPane?.close()
  window.viviMailDock?.close()
  const fallback=area.hasAttribute('data-vivi-sidebar')
  const header=document.createElement('div')
  header.style.cssText='position:fixed;z-index:1001;height:44px;display:flex;align-items:center;background:Canvas;color:CanvasText;gap:12px;font:13px system-ui;box-sizing:border-box;padding:0 14px;border-bottom:1px solid #8883'
  const btn=document.createElement('button')
  btn.type='button'
  btn.textContent='‹ '+back
  btn.style.cssText='font:inherit;cursor:pointer;app-region:no-drag'
  header.append(btn,title)
  // Keep the original dialog close control above the header and in its focus trap.
  const dialog=area.closest('.settings-dialog')
  if(dialog){
    Object.assign(header.style,{position:'absolute',zIndex:'1',background:'var(--ds-bg-primary)',color:'var(--ds-text-primary)'})
    dialog.append(header)
    window.dispatchEvent(new CustomEvent('vivi-settings-pane',{detail:title.startsWith('VOS')?'vos':'mini'}))
  }else document.body.append(header)
  let closed=false, next, waiting
  function notify(value){
    next=value
    if(waiting){waiting(value);waiting=next=undefined}
  }
  function layout(){
    const rect=area.getBoundingClientRect()
    if(!area.isConnected || (!fallback && (!rect.width || !rect.height)))return close()
    const left=fallback ? Math.max(0,rect.right) : rect.left
    const top=fallback ? 0 : rect.top
    const width=(fallback ? innerWidth : rect.right)-left
    const origin=dialog?.getBoundingClientRect()
    Object.assign(header.style,{left:left-(origin?.left||0)+'px',top:top-(origin?.top||0)+'px',width:width+'px'})
    notify({x:left,y:top+44,width,height:Math.max(1,(fallback ? innerHeight : rect.bottom)-top-44)})
  }
  const observer=new ResizeObserver(layout)
  const leave=e=>{if(e.target.closest('a,button,[role="button"],[role="menuitem"]'))close()}
  const escape=e=>{if(e.key==='Escape')close()}
  function close(){
    if(closed)return
    closed=true
    observer.disconnect()
    removeEventListener('resize',layout)
    document.removeEventListener('click',leave,true)
    document.removeEventListener('keydown',escape,true)
    header.remove()
    if(dialog)window.dispatchEvent(new CustomEvent('vivi-settings-pane',{detail:null}))
    notify(null)
  }
  window.viviSettingsPane={close, read(){
    if(closed)return null
    if(next){const r=next;next=undefined;return r}
    return new Promise(resolve=>{waiting=resolve})
  }}
  document.addEventListener('click',leave,true)
  document.addEventListener('keydown',escape,true)
  observer.observe(area)
  addEventListener('resize',layout)
  layout()
  return true
}

export async function settingsPane(title,locale,preferences,load,onClose){
  const host=BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows().find(w=>w.isVisible())
  if(!host)throw Error('Open the main workspace first')
  const page=host.webContents
  const label=locale?.startsWith('zh')?'返回':'Back'
  const ready=await page.executeJavaScript('('+watchSettings.toString()+')('+JSON.stringify(title)+','+JSON.stringify(label)+')')
  if(!ready)throw Error('Open Settings first')
  const view=new WebContentsView({webPreferences:{...preferences,sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const wc=view.webContents
  let closed=false
  function close(){
    if(closed)return
    closed=true
    page.off('did-navigate',close)
    host.off('closed',close)
    if(!host.isDestroyed())host.contentView.removeChildView(view)
    if(!wc.isDestroyed())wc.close()
    onClose?.(wc)
  }
  host.once('closed',close)
  page.once('did-navigate',close)
  wc.once('destroyed',close)
  const script='window.viviSettingsPane?.read()'
  async function layout(){
    const rect=await page.executeJavaScript(script)
    if(!rect||closed){close();return false}
    const scale=page.getZoomFactor()
    view.setBounds(Object.fromEntries(Object.entries(rect).map(([k,v])=>[k,Math.round(v*scale)])))
    return true
  }
  try{
    if(!await layout())return
    host.contentView.addChildView(view)
    void (async()=>{try{while(await layout()){}}catch{close()}})()
    await load(wc,host)
  }catch(e){
    if(closed)return
    close()
    await page.executeJavaScript('window.viviSettingsPane?.close()').catch(()=>{})
    throw e
  }
}
