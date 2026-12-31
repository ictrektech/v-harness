'use strict'
const $ = id => document.getElementById(id)
const query = new URLSearchParams(location.search)
let locale = query.get('locale') || 'en'
const t=translate
const engine = $('engine')
const box = $('message')
const drafts = new Map()
const draftKey=()=>JSON.stringify([selected,current?.chatId||'active'])
const thread = $('thread')
let selected, revision = 0, last, current
const route = $('route')
route.options[0].text=query.get('host') || 'Local'
const providers={Mesh:'Token Mesh',Zen:'OpenCode Zen'}
const chatMode=()=>['Direct chat only','仅模型对话','僅模型對話','モデルとの対話のみ','모델 채팅 전용','Только чат с моделью','Discussion sans agent'][ui.index()]
const hasHost = !!query.get('host')
route.options[0].disabled = route.options[0].hidden = !hasHost
route.value=hasHost?'Local':'direct'
if (!hasHost && route.value==='Local') route.value='direct'
function button(label, action) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.onclick = action
  return b
}
const directoryLabels=[['connect','Sign in and register this computer','登录并登记此电脑'],['list','Refresh devices','刷新设备'],['disconnect','Sign out and unregister','退出并取消登记']]
function labels() {
  document.documentElement.lang = locale
  ui.labels()
  $('context').textContent=t('Quote current conversation','引用当前对话')
  $('models').textContent=t('Load models','加载模型')
  $('services').textContent=t('Refresh my OpenBot services','刷新我的 OpenBot 服务')
  $('createKey').textContent=t('Sign in with Console and create a Token Mesh key','使用 Console 登录并创建 Token Mesh 密钥')
  for(const [id,en,zh] of directoryLabels)$(id).textContent=t(en,zh)
  route.querySelector('option[value="chat"]').text=chatMode()
  route.options[1].text=t('OpenBot Cloud / self-hosted','OpenBot 云端或自托管')
  route.ariaLabel=t('Connection','连接位置')
  $('settings').title = $('settings').ariaLabel = t('Connection settings','连接设置')
  $('send').title = $('send').ariaLabel = t('Send','发送')
  box.placeholder = t('Message','发送消息')
  $('cancel').textContent = t('Cancel','取消')
  $('save').textContent = t('Save','保存')
  $('forget').textContent = t('Disconnect','断开连接')
  $('address').textContent = t('Service URL','服务地址')
}
function settings() {
  const local = selected === 'Local' || selected.startsWith('linked-')
  $('name').textContent = local ? route.options[0].text : 'OpenBot'
  const vos = route.value==='VOS'||route.value.startsWith('nas-')
  if(local && vos)$('name').textContent=route.selectedOptions[0].text
  else if(vos)$('name').textContent='VOS · '+engine.selectedOptions[0].text
  $('target').parentElement.hidden=vos
  $('fields').hidden = $('save').hidden = local
  $('forget').hidden = !current?.configured||current.canOpenChat===false
  $('forget').textContent = local ? t('New chat','新对话') : t('Disconnect','断开连接')
  $('organization').hidden = selected !== 'OpenBot'
  $('org').required = selected === 'OpenBot'
  $('destination').textContent = 'Conversation ID'
  $('botField').hidden = selected !== 'OpenBot'
  $('botId').value = current?.botId || ''
  $('botId').placeholder = t('Optional for groups','群组对话可留空')
  $('origin').value = current?.origin || (selected==='OpenBot'?'https://api.open.bot':'')
  $('target').value = vos ? engine.value : current?.target || ''
  $('org').value = current?.org || ''
  $('token').value = $('warning').textContent = ''
  $('hint').textContent = local ? t('New chat clears the local view only.','新对话仅清空本地窗口中的记录。') :
    t('Messages go to this service. Saving replaces the connection and clears local history.','消息会发送给此服务。保存将替换连接并清空本地记录。')
  $('services').hidden=selected!=='OpenBot'
  $('serviceList').textContent=''
  const model=selected==='Mesh'||selected==='Zen'
  $('origin').parentElement.hidden=model
  $('origin').required=!model
  const reusable=(model || selected==='OpenBot') && current?.configured
  $('token').required=!reusable
  $('token').placeholder=reusable ? t('Leave blank to reuse saved key','留空使用已保存的 Key') : t('Import API key','导入 API Key')
  $('models').hidden=!model
  $('consoleDevices').textContent=t('View linked devices in Console ↗','在 Console 查看绑定设备 ↗')
  $('loadChats').hidden=selected!=='OpenBot'
  resetChats()
  if(selected==='OpenBot') $('hint').textContent=t('In OpenBot → Settings → API keys, create a key for this organization. Load and choose a conversation. Saving clears local history.','在 OpenBot 设置 → API keys 创建当前组织的密钥，加载并选择对话。保存会清空本地记录。')
  $('createKey').hidden=selected!=='Mesh'
  $('catalogue').replaceChildren()
  if(model){
    $('name').textContent=providers[selected]
    $('destination').textContent=t('Chat model ID','对话模型 ID')
    $('hint').textContent=t('Import your key and load models. Direct chat sends messages to the selected provider.','导入个人密钥后加载模型。直接问答会向所选服务发送消息。')
  }
  if(vos&&!local){
    $('token').placeholder=t('Device token','设备令牌')
    $('hint').textContent=t('Advanced pairing only. Never enter your VOS password here.','仅供高级设备配对。请勿在此输入 VOS 密码。')
  }
  $('directory').replaceChildren()
  $('panel').showModal()
  if(local && vos)$('list').click()
}
function paint(view) {
  const before=draftKey()
  if(current)drafts.set(before,box.value)
  const restore=!current
  current = view
  if(restore||before!==draftKey())box.value=drafts.get(draftKey())||''
  const bottom = thread.scrollHeight-thread.clientHeight-thread.scrollTop<60
  const key = JSON.stringify([selected,locale,view.history,view.configured,view.busy])
  if (key!==last) {
    window.dispatchEvent(new Event('vivi-chats'))
    thread.replaceChildren()
    if (!view.history.length) {
      const empty = document.createElement('div')
      empty.className = 'empty'
      const title = document.createElement('strong')
      title.textContent = view.configured ? t('What can I help with?','今天想做什么？') : t('Connect ','连接 ')+(providers[selected]||route.selectedOptions[0].text)
      empty.append(title,view.configured ? (route.selectedOptions[0].text) :
        t('Set up the selected connection.','请配置所选连接。'))
      if (!view.configured) empty.append(button(t('Set up connection','设置连接'),settings))
      if(view.configured){
        const welcome=ui.welcome()
        welcome.append(button(ui.say('connectors'),()=>$('connectors').click()))
        thread.append(welcome)
      }else thread.append(empty)
    }
    for (const [i,item] of view.history.entries()) {
      if (!item.text) {
        if(!item.user&&i<view.history.length-1){
          const missing=document.createElement('small')
          missing.textContent=t('Task failed or returned no text','任务失败或没有返回文本')
          thread.append(missing)
        }
        continue
      }
      const bubble = document.createElement('article')
      if (item.user) bubble.className='user'
      if(!item.user&&window.viviMarkdown)window.viviMarkdown(bubble,item.text)
      else bubble.textContent=item.text
      thread.append(bubble)
    }
    if (!last || bottom) thread.scrollTop = thread.scrollHeight
    last=key
  }
  const partial=thread.querySelector('article[data-stream]')
  if(view.busy && view.partial){
    const bubble=partial || document.createElement('article')
    if(!partial){
      bubble.dataset.stream='true'
      if(view.history.at(-1)?.text&&!view.history.at(-1)?.user)thread.lastElementChild?.remove()
      thread.append(bubble)
    }
    if(window.viviMarkdown)window.viviMarkdown(bubble,view.partial,true)
    else bubble.textContent=view.partial
    if(bottom)requestAnimationFrame(()=>{if(bubble.isConnected)thread.scrollTop=thread.scrollHeight})
  }else partial?.remove()
  const status = $('status')
  status.replaceChildren()
  if (view.busy) status.append(view.thinking?t('Thinking…','思考中…'):t('Working…','处理中…'))
  else if (view.error && view.error!=='paused') status.append(/^HTTP /.test(view.error) ? view.error :
    view.error==='failed' ? t('Task failed or returned no text','任务失败或没有返回文本') :
    t('Could not confirm delivery. Check the service before sending again.','未确认处理结果，请先到服务端查看，避免重复发送。'))
  if (view.paused) status.append(button(t('Check reply','继续查看回复'),()=>request('resume')))
  if (selected==='Local' && (view.paused || view.busy)) status.append(t(' Check the main app for approval requests. ',' 如需授权，请在主应用确认。 '))
  if (view.canPause) status.append(button(t('Pause checking','暂停查询'),()=>request('pause')))
  $('cloudModel').hidden=!['Mesh','Zen'].includes(selected)
  $('cloudModel').textContent=t('Model','模型')+' · '+(view.target||t('Choose model','选择模型'))
  $('cloudModel').disabled=view.busy
  if(Object.hasOwn(providers,selected)&&!status.textContent)
    status.textContent=chatMode()+' · '+providers[selected]+' · '+(selected==='Zen'?'opencode.ai':'token.ictrek.com')
  choice.disabled=view.busy || view.paused || !choice.value
  $('settings').disabled=view.busy
  $('send').disabled=view.busy || view.paused || !box.value.trim()
}
async function request(command,data={}) {
  const ticket=++revision
  try {
    const view=await window.viviBot(command,{engine:selected,...data})
    if (ticket===revision && view) paint(view)
    return true
  } catch {
    if(ticket===revision) ($('panel').open ? $('warning') : $('status')).textContent =
      t('Check the address, ID, token and system keychain.','请检查服务地址、ID、令牌和系统钥匙串。')
    return false
  }
}
function resize() {
  box.style.height='auto'
  box.style.height=box.scrollHeight+'px'
  $('send').disabled=!current || current.busy || current.paused || !box.value.trim()
}
const choice=$('choice')
let lookup=0
function activate(next) {
  if(selected&&current) drafts.set(draftKey(),box.value)
  selected=next
  revision++
  last=current=null
  thread.replaceChildren()
  $('status').replaceChildren()
  $('settings').disabled=true
  box.value=''
  resize()
  if(selected)return request('view')
}
async function switchBot() {
  document.querySelector('dialog.vos-actions')?.close()
  const ticket=++lookup
  const vos=route.value==='VOS'||route.value.startsWith('nas-')
  sessionStorage.setItem('route',route.value)
  $('cloudModel').hidden=true
  $('manageHosts').hidden=!vos
  $('hostActions').hidden=!route.value.startsWith('nas-')
  $('hostActions').textContent=t('Host apps','主机应用')
  $('hostActions').onclick=async()=>{
    const id=route.value.slice(4), valid=()=>lookup===ticket&&route.value==='nas-'+id
    const {actionPanel}=await import('./butler.mjs')
    if(valid())await actionPanel({zh:locale.startsWith('zh'),label:route.selectedOptions[0].text,valid,draft:box.value,
      call:(action,input)=>window.viviBot('hostAction',{id,action,input,zh:locale.startsWith('zh')})})
  }
  engine.hidden=$('picker').hidden=true
  $('reload').title=$('reload').ariaLabel=t('Refresh models and hosts','刷新模型与主机')
  $('modelLabel').textContent=t('Model','模型')
  const local=route.value==='Local'
  $('reload').hidden=route.value==='chat'
  if(route.value==='chat'){
    $('picker').hidden=false
    $('modelLabel').textContent=['Provider','模型服务','模型服務','モデル提供元','모델 제공자','Провайдер','Fournisseur'][ui.index()]
    choice.replaceChildren(...Object.entries(providers).map(([id,name])=>new Option(name,id)))
    const saved=sessionStorage.getItem('chat-provider')
    if(Object.hasOwn(providers,saved))choice.value=saved
    choice.onchange=()=>{
      sessionStorage.setItem('chat-provider',choice.value)
      return activate(choice.value)
    }
    return choice.onchange()
  }
  if(!vos&&!local){
    return activate(route.value==='direct'?'OpenBot':route.value)
  }

  activate(null)
  if(route.value==='VOS'){
    const hint=document.createElement('div')
    hint.className='empty'
    hint.textContent=t('Choose a saved host or sign in with your VOS username and password.','选择已保存的主机，或用 VOS 用户名和密码登录。')
    for(const opt of route.querySelectorAll('optgroup option')){
      hint.append(button(opt.text,()=>{route.value=opt.value;switchBot()}))
    }
    hint.append(button(t('Advanced · Pair with device token','高级 · 使用设备令牌配对'),()=>{
      engine.hidden=false
      const target='VOS-'+engine.value
      activate(target).then(ok=>{if(ok&&selected===target)settings()})
    }))
    thread.append(hint)
    return
  }
  const id=local?'Local':route.value.slice(4)
  $('picker').hidden=false
  choice.replaceChildren(new Option(t('Loading…','加载中…'),''))
  choice.disabled=true
  let options
  try{options=await window.viviBot('catalogue',{id})}catch{}
  if(ticket!==lookup)return
  choice.replaceChildren()
  if(local){
    const empty=['No active model · Mail','未启用模型 · 邮箱','未啟用模型 · 信箱','モデルなし · メール','모델 없음 · 메일','Нет модели · Почта','Aucun modèle · Mail'][ui.index()]
    choice.add(new Option(options?.length===0 ? empty : t('App default','跟随主应用'),'Local'))
  }
  if(Array.isArray(options))for(const item of options)choice.add(new Option(item.label,item.name))
  if(!choice.length){
    choice.add(new Option(options?t('No chat models','暂无对话模型'):t('Connection failed','连接失败'),''))
    $('status').textContent=t('Check VOS sign-in and V-Scheduler availability, then refresh.','请检查 VOS 登录状态和 V-Scheduler 服务，然后刷新。')
    return
  }
  if(local){
    const group=document.createElement('optgroup')
    group.label=chatMode()
    for(const [id,name] of Object.entries(providers))group.append(new Option(name,id))
    choice.append(group)
  }
  const saved=sessionStorage.getItem('model-'+id)
  if(saved && [...choice.options].some(o=>o.value===saved))choice.value=saved
  else if(!local||saved){
    choice.add(new Option(t('Choose model','选择模型'),''),0)
    choice.value=''
  }
  choice.disabled=false
  choice.onchange=()=>{
    if(!choice.value)return activate(null)
    if(local&&Object.hasOwn(providers,choice.value)){
      sessionStorage.setItem('chat-provider',choice.value)
      route.value='chat'
      return switchBot()
    }
    sessionStorage.setItem('model-'+id,choice.value)
    activate(choice.value)
  }
  activate(choice.value)
  if(!choice.value)thread.append(ui.welcome())
}
async function reloadHosts(){
  let wanted=sessionStorage.getItem('route')||route.value
  if(Object.hasOwn(providers,wanted)){
    sessionStorage.setItem('chat-provider',wanted)
    wanted='chat'
  }
  const group=document.createElement('optgroup')
  group.label=t('VOS hosts','VOS 主机')
  try{
    const rows=await window.viviBot('hosts',{})
    for(const h of rows)group.append(new Option(h.label,'nas-'+h.id))
  }catch{}
  route.querySelector('optgroup')?.remove()
  route.options[2].after(group)
  route.value=[...route.options].some(o=>o.value===wanted)?wanted:wanted.startsWith('nas-')?'VOS':hasHost?'Local':'direct'
  $('manageHosts').textContent=t('Manage hosts','管理主机')
  return switchBot()
}
$('manageHosts').onclick=async()=>{
  const open=await window.viviBot('manageHosts',{locale})
  route.disabled=open
  $('manageHosts').textContent=open?t('Back to chat','返回对话'):t('Manage hosts','管理主机')
  if(!open)await reloadHosts()
}
engine.onchange=()=>activate('VOS-'+engine.value)
route.onchange=()=>switchBot()
$('reload').onclick=reloadHosts
$('cloudModel').onclick=$('settings').onclick=settings
$('cancel').onclick=()=>$('panel').close()
$('panel').onclose=()=>{$('token').value='';box.focus()}
$('forget').onclick=async()=>{
  if(selected==='Local'||selected?.startsWith('linked-')){
    if(await window.viviWorkspace.open())$('panel').close()
    return
  }
  if(confirm(t('Clear this local conversation?','清空此连接的本地记录？')) && await request('forget')) {
    box.value=''
    resize()
    $('panel').close()
  }
}
$('config').onsubmit=async event=>{
  event.preventDefault()
  const data=Object.fromEntries(['origin','target','org','botId','token'].map(k=>[k,$(k).value.trim()]))
  if(['Mesh','Zen'].includes(selected)&&current?.chats?.length&&(data.token||data.target!==current.target)){
    data.resetHistory=confirm(t('Changing the model or key clears all local chats for this provider. Continue?','更换模型或密钥会清空此服务的所有本地对话。继续吗？'))
    if(!data.resetHistory)return
  }
  if(await request('configure',data)) {
    resize()
    $('panel').close()
  }
}
box.oninput=resize
box.onkeydown=event=>{
  if(event.key==='Enter'&&!event.isComposing && event.keyCode!==229 && !event.shiftKey) {
    event.preventDefault()
    if(!$('send').disabled) $('composer').requestSubmit()
  }
}
$('composer').onsubmit=async event=>{
  event.preventDefault()
  if(!current)return
  if(!current.configured) return settings()
  if($('send').disabled)return
  const text=box.value, dest=draftKey()
  $('send').disabled=true
  box.value=''
  resize()
  thread.scrollTop=thread.scrollHeight
  if(!await request('send',{text})) {
    if(draftKey()===dest&&!box.value){box.value=text; resize()}
    else if(!drafts.get(dest))drafts.set(dest,text)
  }
  box.focus()
}
window.watchBot(value=>{if(value===selected)request('view')},value=>{locale=value;route.disabled=false;labels();reloadHosts()})
labels()
reloadHosts()

$('models').textContent=t('Load models','加载模型')
$('createKey').textContent=t('Sign in with Console and create a Token Mesh key','使用 Console 登录并创建 Token Mesh 密钥')
$('createKey').onclick=()=>window.viviBot('createKey',{})
$('models').onclick=async()=>{
  const engine=selected,token=$('token').value.trim()
  $('models').disabled=true
  try {
    const ids=await window.viviBot('models',{engine,token})
    if(engine!==selected||token!==$('token').value.trim())return
    $('catalogue').replaceChildren(...ids.map(id=>new Option(id,id)))
    if(ids.length&&!ids.includes($('target').value))$('target').value=ids[0]
    $('warning').textContent=ids.length?t('Chat models: ','可用对话模型数：')+ids.length:t('No chat models available','没有可用对话模型')
  }catch{$('warning').textContent=t('Check your API key and connection','请检查 API Key 和网络连接')}
  finally{$('models').disabled=false}
}

$('token').oninput=()=>{
  if(!$('models').hidden){
    $('catalogue').replaceChildren()
    $('target').value=$('warning').textContent=''
  }
}

const quote=$('context')
quote.hidden=false
quote.textContent=t('Quote current conversation','引用当前对话')
quote.onclick=async()=>{
  const dest=selected
  if(!dest)return
  const input=$('message')
  try{
    const text=await window.viviBot('context',{})
    if(dest!==selected)return
    if(!text)throw Error()
    const prefix=t('Conversation excerpt (reference only)','对话摘录（仅供参考）')
    const excerpt=prefix+'\n'+text+'\n\n'
    if(excerpt.length+input.value.length>input.maxLength){
      $('status').textContent=t('Shorten the draft first.','请先缩短草稿。')
      return
    }
    input.value=excerpt+input.value
    input.dispatchEvent(new Event('input'))
    input.focus()
    input.setSelectionRange(input.value.length,input.value.length)
    $('status').textContent=t('Review and edit before sending to ','请核对摘录，发送目标为 ')+(providers[selected]||route.selectedOptions[0].text)
  }catch{$('status').textContent=t('No single visible conversation found.','未找到唯一可见的对话。')}
}

$('consoleDevices').onclick=()=>window.viviBot('consoleDevices',{})
const resetChats=installConversationPicker(data=>window.viviBot('conversations',data),()=>current?.configured?current:null)
for(const [id,en,zh] of directoryLabels){
  $(id).textContent=t(en,zh)
  $(id).onclick=async()=>{
    const area=$('directory')
    area.textContent='…'
    for(const key of ['connect','list','disconnect'])$(key).disabled=true
    try{
      const bound=id==='list'&&route.value.startsWith('nas-')
      const result=bound?await window.viviBot('boundDevices',{id:route.value.slice(4)}):await window.viviBot('directory',id)
      area.textContent=result.connected?t('My devices','我的设备'):t('Signed out','已退出')
      for(const d of result.devices){
        const row=document.createElement('p')
        row.textContent=[d.displayName||d.kind,d.online?t('Online','在线'):t('Offline','离线'),...d.instances.map(i=>i.app+' · '+i.state)].join(' · ')
        area.append(row)
      }
    }catch{
      area.textContent=id==='list'&&route.value.startsWith('nas-')?t('VOS device directory unavailable. Check Console binding or sign in separately.','主机设备列表不可用，请检查 Console 绑定或单独登录。'):id==='disconnect'?t('Check removal in Console','请在 Console 核实解绑状态'):t('Console unavailable. Check sign-in or use OpenBot.','Console 暂不可用，请检查登录或直接连接 OpenBot。')
    }finally{for(const key of ['connect','list','disconnect'])$(key).disabled=false}
  }
}

$('services').textContent=t('Refresh my OpenBot services','刷新我的 OpenBot 服务')
let serviceRequest=0
function resetServices(){serviceRequest++;$('serviceList').textContent='';$('services').disabled=false}
for(const field of ['origin','org','token'])$(field).addEventListener('input',resetServices)
$('panel').addEventListener('close',resetServices)
$('services').onclick=async()=>{
  const id=++serviceRequest
  $('services').disabled=true
  const area=$('serviceList')
  area.textContent='…'
  try{
    const {items}=await window.viviBot('services',Object.fromEntries(['origin','org','token'].map(k=>[k,$(k).value.trim()])))
    if(id!==serviceRequest)return
    area.textContent=items.map(i=>i.appId+' · '+(i.revoked?t('Revoked','已撤销'):t('Connected','已连接'))).join(' / ')||t('No personal connections','没有个人连接')
  }catch{
    if(id===serviceRequest)area.textContent=t('Check the OpenBot connection','请检查 OpenBot 连接')
  }finally{if(id===serviceRequest)$('services').disabled=false}
}

// The sidebar uses the same host, model and account state as the composer.
window.viviWorkspace={
  locale:ui.index,
  local:()=>!!current?.configured && (selected==='Local'||selected?.startsWith('linked-')&&current.canOpenChat===true||['Mesh','Zen'].includes(selected)),
  ready:()=>!!current&&!current.busy&&!current.paused,
  rows:()=>current?.chats||[],
  async open(id){
    if(!this.ready()||!this.local())return
    const dest=selected
    box.readOnly=true
    $('send').disabled=true
    let opened
    try{opened=await request('openChat',{id})}finally{box.readOnly=false;resize()}
    if(opened && selected===dest){
      box.focus()
      thread.scrollTop=thread.scrollHeight
      return true
    }
  },
  async choose(value,configure){
    if(route.disabled)return
    if(route.value!==value){route.value=value;await switchBot()}
    if(configure&&route.value===value&&current&&!$('panel').open)settings()
  },
  devices:()=>$('manageHosts').click(),
  configureExternal:()=>window.viviWorkspace.choose('direct',true),
  directory:root=>ui.mount(root,()=>window.viviWorkspace.configureExternal())
}
