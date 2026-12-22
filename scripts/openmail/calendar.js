// One-way snapshot of the next execution. Never attach prompts or workspace paths.
const taskKey='vivi-calendar-task'
let importDialog
async function offerImport() {
  const raw=sessionStorage.getItem(taskKey)
  if(!raw)return
  const task=JSON.parse(raw)
  const zh=isZh()
  importDialog?.remove()
  const dialog=document.createElement('dialog')
  importDialog=dialog
  dialog.style.cssText='margin:auto;width:min(440px,90vw);background:Canvas;color:CanvasText;border:1px solid #8884;border-radius:14px;padding:22px;box-shadow:0 24px 80px #0003;font:14px/1.6 system-ui;color-scheme:light dark'
  const add=(tag,text='')=>{
    const el=document.createElement(tag)
    el.textContent=text
    el.style.cssText='display:block;width:100%;padding:6px 0;overflow-wrap:anywhere'
    if(tag==='select'||tag==='button')el.style.cssText+=';border:1px solid #8886;border-radius:7px;padding:7px 10px;margin-top:8px'
    dialog.append(el)
    return el
  }
  const date=new Date(task.at)
  add('b',zh?'导入下次执行时间':'Import next run')
  add('div',task.title)
  add('div',date.toLocaleString(zh?'zh-CN':'en')+' · '+Intl.DateTimeFormat().resolvedOptions().timeZone)
  const account=add('select'), calendar=add('select')
  account.setAttribute('aria-label',zh?'邮箱账户':'Mailbox')
  calendar.setAttribute('aria-label',zh?'目标日历':'Calendar')
  const note=add('p')
  const save=add('button',zh?'导入到邮箱日历':'Import to calendar')
  save.style.cssText+=';background:#6b56cd;color:white'
  save.disabled=true
  const cancel=add('button',zh?'取消':'Cancel')
  dialog.oncancel=cancel.onclick=()=>{sessionStorage.removeItem(taskKey);dialog.remove()}
  document.body.append(dialog)
  dialog.showModal()
  const setup=()=>{
    dialog.remove()
    location.assign(base+'login?add=1')
  }
  const empty=zh?'此邮箱没有可用日历。请在邮箱账户设置中检查 CalDAV 地址。':'No calendars. Check the CalDAV URL in account settings.'
  account.onchange=async()=>{
    const target=account.value
    calendar.replaceChildren()
    save.disabled=true
    note.textContent=zh?'正在读取日历…':'Loading calendars…'
    try {
      const calendars=await ipcRenderer.invoke('calendar:targets',target)
      if(account.value!==target)return
      for(const c of calendars)calendar.add(new Option(c.name,c.id))
      save.disabled=!calendar.value
      note.textContent=calendar.value?(zh?'仅导入下次执行，时长 30 分钟。再次导入将更新同一日程。':'Next run only, 30 minutes. Importing again updates this event.'):empty
    } catch {note.textContent=empty}
  }
  try {
    const accounts=await ipcRenderer.invoke('calendar:accounts')
    if(!accounts.length) {
      account.hidden=calendar.hidden=true
      note.textContent=zh?'请先登录邮箱。':'Sign in to Mail first.'
      save.textContent=zh?'添加邮箱':'Add mailbox'
      save.onclick=setup
      save.disabled=false
      return
    }
    for(const email of accounts)account.add(new Option(email,email))
    await account.onchange()
  } catch {note.textContent=empty}
  save.onclick=async()=>{
    save.disabled=account.disabled=calendar.disabled=true
    const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19)
    try {
      await ipcRenderer.invoke('calendar:import',account.value,{
        calendarId:calendar.value,title:task.title.slice(0,100),id:task.id,
        start:local(date),end:local(new Date(date.getTime()+1800000))
      },Intl.DateTimeFormat().resolvedOptions().timeZone)
      sessionStorage.removeItem(taskKey)
      note.textContent=zh?'已导入到邮箱日历。':'Imported to calendar.'
      save.remove()
      cancel.textContent=zh?'完成':'Done'
    } catch {
      note.textContent=zh?'未确认写入，请检查日历权限和网络。':'Import unconfirmed. Check calendar permissions and network.'
      save.disabled=account.disabled=calendar.disabled=false
    }
  }
}
window.addEventListener('message',e=>{
  if(e.source!==window.parent||e.origin!==location.origin||e.data?.type!=='vivi-calendar')return
  const {id,title,at}=e.data.task||{}
  if(![id,title].every(text=>typeof text==='string'&&text.trim())||!Number.isFinite(new Date(at).getTime()))return
  sessionStorage.setItem(taskKey,JSON.stringify({id,title,at}))
  void offerImport()
})
window.addEventListener('vivi-language',()=>{if(importDialog?.open)void offerImport()})
const resumeImport=()=>{
  if(sessionStorage.getItem(taskKey)&&!location.pathname.endsWith('/login')&&!importDialog?.open)void offerImport()
}
useRouter().afterEach(()=>setTimeout(resumeImport,200))
window.viviMailReady=true
if(window.parent!==window)window.parent.postMessage({type:'vivi-mail-ready'},location.origin)
setTimeout(resumeImport,1200)
