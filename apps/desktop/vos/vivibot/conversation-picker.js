'use strict'
function installConversationPicker(loadPage,getSaved){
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
  if(!$('loadChats').hidden){
    const saved=getSaved()
    resetChats()
    $('token').required=!saved || saved.origin!==$('origin').value.trim() || saved.org!==$('org').value.trim()
    if(id!=='token'){$('token').value='';$('target').value='';$('botId').value=''}}
})
$('panel').addEventListener('close',resetChats)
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
    const page=await loadPage(data)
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

  return resetChats
}
