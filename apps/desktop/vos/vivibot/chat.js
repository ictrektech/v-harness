'use strict'
const $ = id => document.getElementById(id)
const query = new URLSearchParams(location.search)
let locale = query.get('locale') || 'en'
const t=translate
const engine = $('engine')
const box = $('message')
const drafts = new Map()
const thread = $('thread')
let selected, revision = 0, last, current
const route = $('route')
route.options[0].text=query.get('host') || 'Local'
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
  $('forget').hidden = !current?.configured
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
    $('name').textContent=route.selectedOptions[0].text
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
  current = view
  const bottom = thread.scrollHeight-thread.clientHeight-thread.scrollTop<60
  const key = JSON.stringify([selected,locale,view.history,view.configured,view.busy])
  if (key!==last) {
    thread.replaceChildren()
    if (!view.history.length) {
      const empty = document.createElement('div')
      empty.className = 'empty'
      const title = document.createElement('strong')
      title.textContent = view.configured ? t('What can I help with?','今天想做什么？') : t('Connect ','连接 ')+route.selectedOptions[0].text
      empty.append(title,view.configured ? (route.selectedOptions[0].text) :
        t('Set up the selected connection.','请配置所选连接。'))
      if (!view.configured) empty.append(button(t('Set up connection','设置连接'),settings))
      thread.append(view.configured?ui.welcome():empty)
    }
    for (const item of view.history) {
      if (!item.text) continue
      const bubble = document.createElement('article')
      if (item.user) bubble.className='user'
      bubble.textContent=item.text
      thread.append(bubble)
    }
    if (!last || bottom) thread.scrollTop = thread.scrollHeight
    last=key
  }
  const status = $('status')
  status.replaceChildren()
  if (view.busy) status.append(t('Working…','处理中…'))
  else if (view.error && view.error!=='paused') status.append(/^HTTP /.test(view.error) ? view.error :
    view.error==='failed' ? t('Task failed or returned no text','任务失败或没有返回文本') :
    t('Could not confirm delivery. Check the service before sending again.','未确认处理结果，请先到服务端查看，避免重复发送。'))
  if (view.paused) status.append(button(t('Check reply','继续查看回复'),()=>request('resume')))
  if (selected==='Local' && (view.paused || view.busy)) status.append(t(' Check the main app for approval requests. ',' 如需授权，请在主应用确认。 '))
  if (view.canPause) status.append(button(t('Pause checking','暂停查询'),()=>request('pause')))
  $('cloudModel').hidden=!['Mesh','Zen'].includes(selected)
  $('cloudModel').textContent=t('Model','模型')+' · '+(view.target||t('Choose model','选择模型'))
  $('cloudModel').disabled=view.busy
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
  if(selected) drafts.set(selected,box.value)
  selected=next
  revision++
  last=current=null
  thread.replaceChildren()
  $('status').replaceChildren()
  $('settings').disabled=true
  box.value=drafts.get(selected)||''
  resize()
  if(selected)return request('view')
}
async function switchBot() {
  const ticket=++lookup
  const vos=route.value==='VOS'||route.value.startsWith('nas-')
  sessionStorage.setItem('route',route.value)
  $('cloudModel').hidden=true
  $('manageHosts').hidden=!vos
  engine.hidden=$('picker').hidden=true
  $('reload').title=$('reload').ariaLabel=t('Refresh models and hosts','刷新模型与主机')
  $('modelLabel').textContent=t('Model','模型')
  const local=route.value==='Local'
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
  if(local)choice.add(new Option(t('App default','跟随主应用'),'Local'))
  if(Array.isArray(options))for(const item of options)choice.add(new Option(item.label,item.name))
  if(!choice.length){
    choice.add(new Option(options?t('No chat models','暂无对话模型'):t('Connection failed','连接失败'),''))
    $('status').textContent=t('Check VOS sign-in and V-Scheduler availability, then refresh.','请检查 VOS 登录状态和 V-Scheduler 服务，然后刷新。')
    return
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
    sessionStorage.setItem('model-'+id,choice.value)
    activate(choice.value)
  }
  activate(choice.value)
  if(!choice.value)thread.append(ui.welcome())
}
async function reloadHosts(){
  const wanted=sessionStorage.getItem('route')||route.value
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
  if(confirm(t('Clear this local conversation?','清空此连接的本地记录？')) && await request('forget')) {
    box.value=''
    resize()
    $('panel').close()
  }
}
$('config').onsubmit=async event=>{
  event.preventDefault()
  if(await request('configure',Object.fromEntries(['origin','target','org','botId','token'].map(k=>[k,$(k).value.trim()])))) {
    box.value=''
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
  const text=box.value, dest=selected
  $('send').disabled=true
  box.value=''
  resize()
  thread.scrollTop=thread.scrollHeight
  if(!await request('send',{text})) {
    if(selected===dest&&!box.value){box.value=text; resize()}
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
    $('status').textContent=t('Review and edit before sending to ','请核对摘录，发送目标为 ')+route.selectedOptions[0].text
  }catch{$('status').textContent=t('No single visible conversation found.','未找到唯一可见的对话。')}
}

let chatRevision=0, cursor=''
const chatRows=new Map()
function renderChats(){
  const list=$('chatList'),search=$('findChat')
  search.hidden=!chatRows.size
  search.placeholder=['Search loaded conversations','搜索已加载的对话','搜尋已載入的對話','読み込んだ会話を検索','불러온 대화 검색','Поиск по загруженным чатам','Rechercher dans les conversations chargées'][ui.index()]
  search.ariaLabel=search.placeholder
  const rows=pinnedFirst(matchingChannels([...chatRows.values()],search.value))
  list.replaceChildren(new Option(t('Choose a conversation','选择对话'),''))
  for(const chat of rows){
    const option=new Option((chat.pinned?'📌 ':'')+chat.name,chat.id)
    option.dataset.bot=chat.botId
    option.selected=chat.id===$('target').value
    list.add(option)
  }
  list.hidden=!rows.length
  $('warning').textContent=rows.length?'':t('No active conversations found','未找到活跃对话')
}
$('findChat').oninput=renderChats
function resetChats(){
  chatRevision++
  cursor=''
  chatRows.clear()
  $('findChat').hidden=true
  $('findChat').value=''
  $('chatList').hidden=true
  $('chatList').replaceChildren(new Option(t('Choose a conversation','选择对话'),''))
  $('loadChats').disabled=false
  $('loadChats').textContent=t('Load OpenBot conversations','加载 OpenBot 对话')
  $('chatList').ariaLabel=t('OpenBot conversation','OpenBot 对话')
}
for(const id of ['origin','org','token']) $(id).addEventListener('input',()=>{
  if(selected==='OpenBot'){
    resetChats()
    $('token').required=!current?.configured || current.origin!==$('origin').value.trim() || current.org!==$('org').value.trim()
    if(id!=='token'){$('target').value='';$('botId').value=''}}
})
$('panel').addEventListener('close',resetChats)
$('consoleDevices').onclick=()=>window.viviBot('consoleDevices',{})
$('chatList').onchange=()=>{
  const option=$('chatList').selectedOptions[0]
  $('target').value=option.value
  $('botId').value=option.dataset.bot||''
}
$('loadChats').onclick=async()=>{
  const ticket=++chatRevision
  $('loadChats').disabled=true
  try {
    const data={cursor}
    for(const id of ['origin','org','token']) data[id]=$(id).value.trim()
    const page=await window.viviBot('conversations',data)
    if(ticket!==chatRevision)return
    for(const chat of page.items)chatRows.set(chat.id,{...chat,pinned:chat.pinned===true})
    cursor=page.cursor
    renderChats()
    $('loadChats').textContent=cursor?t('Load more','加载更多'):t('Conversations loaded','已加载对话')
    $('loadChats').disabled=!cursor
  } catch {
    if(ticket!==chatRevision)return
    $('loadChats').disabled=false
    $('warning').textContent=t('Check your OpenBot address, organization ID and API key.','请检查 OpenBot 地址、组织 ID 和 API Key。')
  }
}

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
