// Read-only observations about the machine ViviBot is attached to. The butler
// answers questions about its host from these facts and never guesses.

const appPattern=/^[a-zA-Z0-9._-]{1,150}$/
const maxApps=60
const maxModels=24

// The platform answers with {data:{total,data:[]}}, {data:[]} or a bare array.
export function normalizeApps(payload){
  const rows=Array.isArray(payload)?payload:Array.isArray(payload?.data)?payload.data:Array.isArray(payload?.data?.data)?payload.data.data:[]
  return rows.filter(row=>row&&typeof row==='object'&&typeof row.app_id==='string'&&appPattern.test(row.app_id)&&row.state!=='uninstalled')
    .map(row=>({id:row.app_id,name:typeof row.name==='string'?row.name.slice(0,120):'',
      version:typeof row.version==='string'?row.version.slice(0,40):'',
      state:typeof row.state==='string'?row.state.slice(0,40):''}))
    .slice(0,maxApps)
}

const persona=[
  'You are ViviBot, the butler of this user\'s VOS home.',
  'The host facts below are read-only observations of the machine you are attached to.',
  'Answer questions about this host \u2014 what is installed, which models exist, what this box can do \u2014 from those facts.',
  'If a fact is missing or unreadable, say plainly that you cannot see it instead of guessing.'
].join(' ')

export function butlerContext(facts={}){
  const {host={},apps=[],models=[],engines=[],unreachable=''}=facts
  if(unreachable)return persona+'\n\nHost facts unavailable ('+unreachable+'). Say that you cannot read this machine instead of guessing.'
  const lines=[persona]
  const label=[host.name,host.origin].filter(Boolean).join(' \u00b7 ')
  lines.push('Host: '+(label||'this VOS host')+(host.username?' \u00b7 signed in as '+host.username:''))
  if(apps.length){
    lines.push('Installed applications ('+apps.length+'):')
    for(const app of apps)
      lines.push('- '+(app.name?app.name+' ('+app.id+')':app.id)+(app.version?' \u00b7 '+app.version:'')+(app.state&&app.state!=='installed'?' \u00b7 '+app.state:''))
  } else lines.push('Installed applications: none reported by this host.')
  if(engines.length)lines.push('Linked engines: '+engines.slice(0,8).join(', '))
  if(models.length)lines.push('Chat models available here: '+models.slice(0,maxModels).join(', '))
  return lines.join('\n')
}

// Some upstreams reject a second system message, so an existing one is merged.
export function withButler(messages,context){
  if(!context)return messages
  const head=messages?.[0]
  if(head&&(head.role==='system'||head.role==='developer')){
    const content=String(head.content||'')
    if(content.includes(context))return messages
    return [{...head,content:content+'\n\n'+context},...messages.slice(1)]
  }
  return [{role:'system',content:context},...messages]
}

// Only these operations can reach the signed-in host. Never accept a URL from chat.
const scheduler='/api/com.ictrek.v-scheduler/scheduler/api/v1/'
const studio='/api/com.ictrek.image-studio/api/v1/'
const office='/api/com.ictrek.v-office/api/v1/files'
const actions={
  apps:['VOS','已安装应用','Installed apps','/v1000/app/list?page=0&page_size=100'],
  nodes:['v-scheduler','算力节点','Compute nodes',scheduler+'nodes'],
  tasks:['v-scheduler','调度任务','Scheduled tasks',scheduler+'tasks'],
  files:['v-office','办公文件','Office files',office],
  jobs:['image-studio','生成任务','Generation jobs',studio+'jobs'],
  outputs:['image-studio','生成结果','Generated files',studio+'outputs'],
  bases:['hybrag','知识库','Knowledge bases','/app/com.ictrek.hybrag/api/v1/knowledge-bases']
}
export function intent(text){
  if(typeof text!=='string'||text.length>150||/删除|取消|重启|停止|写入|新建|创建|生成一|\b(delete|create|stop|restart|cancel)\b/i.test(text))return
  const query=text.trim().toLowerCase().replace(/[?？。!！.]+$/,'').trim()
  const topic=query.replace(/^(?:请|麻烦)?(?:帮我|给我)?(?:查看|看看|看一下|查一下|列出|显示|查询|获取)?(?:这台|当前|本机)?(?:vos|主机|设备)?(?:上|中)?(?:的)?\s*/,'')
    .replace(/^(?:please )?(?:show me |show |list |check |get )?(?:the |my )?/,'')
  if(/^(?:(?:安装|装)了(?:什么|哪些)(?:应用|软件|app)?|有哪些应用|已安装(?:的)?(?:应用|软件)(?:列表)?|应用列表|installed (?:apps|applications)|apps|what(?:'s| is) installed(?: on this (?:host|vos))?)$/i.test(topic))return 'apps'
  const subject=topic.replace(/^有哪些/,'').replace(/(?:列表|有哪些|怎么样|如何|状态如何)$/,'').trim()
  if(/^(算力节点|调度节点|节点状态|compute nodes|scheduler nodes)$/.test(subject))return 'nodes'
  if(/^(调度任务|任务队列|scheduled tasks|scheduler tasks)$/.test(subject))return 'tasks'
  if(/^(办公文件|(?:v-)?office\s*(?:的|里|中)?(?:有哪些)?(?:文件|文档|files))$/.test(subject))return 'files'
  if(/^(生成任务|生图任务|generation jobs)$/.test(subject))return 'jobs'
  if(/^(生成结果|生图结果|generated files)$/.test(subject))return 'outputs'
  if(/^(知识库|knowledge bases)$/.test(subject))return 'bases'
}
const clean=v=>String(v??'').replace(/[\x00-\x1f`]/g,' ').slice(0,180)
export async function perform(action,fetchHost,zh,input){
  const t=(cn,en)=>zh?cn:en
  try{
    if(action==='save'){
      const {name,text,confirmed}=input??{}
      if(confirmed!==true||typeof name!=='string'||!/^([\p{L}\p{N}_ -]{1,80})\.(md|txt)$/u.test(name)||typeof text!=='string'||!text.trim()||text.length>64000)throw Error('invalid')
      const data=await fetchHost(office+'/'+encodeURIComponent(name)+'?if-match-token=new',text)
      if(data.name!==name||data.unchanged||data.size!==new TextEncoder().encode(text).length)throw Error('receipt')
      return {reply:t('已创建','Created')+' · V-Office · '+name,created:true}
    }
    if(!Object.hasOwn(actions,action))throw Error('invalid')
    const [app,cn,en,path]=actions[action]
    const data=await fetchHost(path)
    let rows=Array.isArray(data)?data:data?.items??data?.files??data?.data
    if(!Array.isArray(rows))throw Error('format')
    if(action==='apps'){
      rows=rows.slice()
      for(let page=1;rows.length<data.total;page++){
        if(page>=50)throw Error('limit')
        const next=await fetchHost(path.replace('page=0','page='+page))
        if(!Array.isArray(next.data)||!next.data.length)throw Error('format')
        rows.push(...next.data)
      }
      rows=rows.filter(x=>x.state!=='uninstalled')
    }
    const lines=rows.slice(0,100).map(x=>{
      const parts={
        apps:[typeof x.name==='string'?x.name:x.name?.[zh?'zh-CN':'en'],x.app_id,x.version,x.state],
        nodes:[x.display_name||x.id,x.health_state,x.report?.arch,x.report?.cpu_used_percent!=null?'CPU '+Math.round(x.report.cpu_used_percent)+'%':''],
        tasks:[x.app_id,x.task_id,x.status,x.created_at],
        files:[x.name,x.size+' B',x.modified],jobs:[x.job_id,x.status,x.updated_at],
        outputs:[x.filename,x.size+' B',x.created_at],bases:[x.name,x.type]
      }[action]
      return '- '+parts.filter(Boolean).map(v=>'`'+clean(v)+'`').join(' · ')
    })
    const total=Number(data.total)||rows.length
    const reply=['**'+app+' · '+t(cn,en)+'** ('+lines.length+(total>lines.length?'/'+total:'')+')','',...lines].join('\n')
    return {reply,available:action==='apps'?Object.keys(actions).filter(k=>k==='apps'||rows.some(x=>x.app_id==='com.ictrek.'+actions[k][0])):undefined}
  }catch(e){
    if(e.name==='AbortError')throw e
    const why=/\b401\b/.test(e.message)?t('请重新登录主机','Sign in to the host again'):
      /\b403\b/.test(e.message)?t('当前账号没有权限','Access denied for this account'):
      /\b404\b/.test(e.message)?t('应用未安装或服务不可用','App missing or unavailable'):
      /\b(409|412)\b/.test(e.message)?t('文件已存在，请换名','File exists. Choose another name'):
      action==='save'?t('未确认保存，请先检查文件列表','Save unconfirmed. Check files before retrying'):
      t('无法读取，请检查主机连接和应用状态','Cannot read data. Check the host and app status')
    return {reply:'VOS · '+why,failed:true}
  }
}

export async function actionPanel({label,zh,call,valid,draft}){
  const t=(cn,en)=>zh?cn:en
  const dialog=document.createElement('dialog')
  dialog.className='vos-actions'
  function add(parent,tag,text){
    const node=document.createElement(tag)
    node.textContent=text||''
    parent.append(node)
    return node
  }
  const head=add(dialog,'header')
  add(head,'strong',label)
  const close=add(head,'button',t('关闭','Close'))
  close.onclick=()=>dialog.close()
  dialog.onclose=()=>dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
  const menu=add(dialog,'nav'),body=add(dialog,'section')
  let busy=false
  async function run(key,input){
    if(busy||!valid())return
    busy=true
    menu.inert=true
    const status=add(body,'p',t('正在访问主机…','Contacting host…'))
    status.role='status'
    try{
      const result=await call(key,input)
      if(!valid()||!dialog.open)return dialog.close()
      if(key!=='save'||result.created)body.replaceChildren()
      else status.remove()
      add(body,'pre',result.reply.replace(/\*\*|`/g,'')).role='status'
      if(result.available){
        menu.replaceChildren()
        for(const id of result.available){
          const a=actions[id]
          const b=add(menu,'button',t(a[1],a[2]))
          b.title=a[0]
          b.onclick=()=>run(id)
        }
        if(result.available.includes('files'))add(menu,'button',t('新建文档','New document')).onclick=edit
      }
    }catch{status.textContent=t('连接中断，请检查主机后重试','Connection interrupted. Check the host.')}
    finally{busy=false;menu.inert=false}
  }
  function edit(){
    body.replaceChildren()
    add(body,'p',t('在此主机的 V-Office 创建新文件，不覆盖已有文件。','Create a new V-Office file on this host without overwriting existing files.'))
    const name=add(body,'input'),text=add(body,'textarea')
    name.value='ViviBot-'+Date.now()+'.md'
    name.ariaLabel=t('文件名','Filename')
    text.value=draft
    text.maxLength=64000
    text.placeholder=t('输入或粘贴正文','Enter or paste text')
    const save=add(body,'button',t('确认创建','Confirm creation'))
    save.onclick=async()=>{
      if(busy)return
      if(!/^[\p{L}\p{N}_ -]{1,80}\.(md|txt)$/u.test(name.value)||!text.value.trim()){
        add(body,'p',t('请填写正文，文件名使用文字、数字、空格、短横线或下划线，后缀 .md 或 .txt','Enter text and a simple .md or .txt filename.'))
        return
      }
      save.disabled=name.disabled=text.disabled=true
      try{await run('save',{name:name.value,text:text.value,confirmed:true})}
      finally{save.disabled=name.disabled=text.disabled=false}
    }
  }
  await run('apps')
}
