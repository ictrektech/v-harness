import {randomUUID,createHmac,randomBytes} from 'node:crypto'
import {validate} from './providers.mjs'

// Console #13 is provisional. Only a dedicated OAuth client may supply this
// transport. Never use the OpenBot or model credential for this request.
export async function deviceDirectory(consoleGet) {
  if (!consoleGet) return {available:false, devices:[]}
  const devices = [], cursors = new Set()
  let cursor
  do {
    const path = '/api/v1/vivi/devices?limit=50' + (cursor ? '&cursor='+encodeURIComponent(cursor) : '')
    const page = await consoleGet(path)
    if (!Array.isArray(page?.devices)) throw Error('directory')
    for (const item of page.devices) {
      if (!item.deviceId || !Array.isArray(item.instances)) throw Error('directory')
      devices.push({deviceId:item.deviceId,displayName:item.displayName,kind:item.kind,
        online:item.online===true,instances:item.instances.map(({instanceId,app,state,access,leaseExpiresAt})=>({
          instanceId,app,state:!(Date.parse(leaseExpiresAt)>Date.parse(page.serverTime)) || !['ready','unavailable','busy'].includes(state)?'offline':state,
          access:access==='authorized'?'authorized':access==='blocked'?'blocked':'pairing_required'
        }))})
    }
    cursor=page.nextCursor
    if (cursor && (typeof cursor!=='string'||cursors.has(cursor)||cursors.size>=100)) throw Error('cursor')
    cursors.add(cursor)
  } while(cursor)
  return {available:true,devices}
}

export async function services(data,transport=fetch){
  const items=[],seen=new Set()
  let cursor=''
  do{
    if(seen.has(cursor)||seen.size>=100)throw Error('cursor')
    seen.add(cursor)
    const page=await organizationPage({...data,cursor},transport,'people/me/connections')
    for(const entry of page.connections){
      if(typeof entry.appId!=='string'||typeof entry.revoked!=='boolean')throw Error('service')
      items.push({appId:entry.appId,revoked:entry.revoked})
    }
    cursor=page.nextCursor
  }while(cursor)
  return {items}
}

// Keep only opaque fingerprints, never credentials or approval arguments.
const writes=new Map()
function writeKey(token,url,body){
  const now=Date.now()
  for(const [id,item] of writes)if(item.expires<=now)writes.delete(id)
  const id=createHmac('sha256',scopeKey).update(JSON.stringify([token,url,body])).digest('hex')
  if(!writes.has(id))writes.set(id,{key:randomUUID(),expires:now+86400000})
  return {id,key:writes.get(id).key}
}
async function organizationPage(data,transport,resource,method="GET",body){
  const {origin,org,token}=validate({...data,engine:'OpenBot',target:'list',botId:''})
  const url=new URL('/api/v2/organizations/'+encodeURIComponent(org)+'/'+resource,origin)
  if (data.cursor) url.searchParams.set('cursor',data.cursor)
  const write=method==="POST"?writeKey(token,url.href,body):null
  const response=await transport(url.href,{redirect:'error',cache:'no-store',credentials:'omit',
    method,body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+token,...(method==='POST'?{'Content-Type':'application/json','Idempotency-Key':write.key}:{})}})
  if (!response.ok) throw Error('HTTP '+response.status)
  const limit=resource.startsWith("artifacts/")?9*1024*1024:4000000
  let size=0
  const chunks=[]
  for await (const chunk of response.body) {
    if ((size+=chunk.length)>limit) throw Error('size')
    chunks.push(chunk)
  }
  const result=JSON.parse(Buffer.concat(chunks).toString())
  if(write&&writes.get(write.id)?.key===write.key)writes.delete(write.id)
  return result
}
export async function conversations(data,transport=fetch){
  const page=await organizationPage(data,transport,'conversations')
  const items=page.conversations.filter(c=>c.active!==false && typeof c.id==='string' && c.id)
    .map(c=>({id:c.id,...(c.pinned===true?{pinned:true}:{}),name:String(c.name||c.id).slice(0,160),botId:c.botIds?.length===1?c.botIds[0]:''}))
  return {items,cursor:typeof page.nextCursor==='string'?page.nextCursor:''}
}

// App credentials and action grants stay in OpenBot. Only expose the fields used by the picker.
const scopeKey=randomBytes(32)
export async function connectors(config,input={},transport=fetch){
  if(!config)throw Error('setup')
  // Keep a stale screen from using the new account after credentials change.
  const binding=createHmac('sha256',scopeKey).update(JSON.stringify([config.origin,config.org,config.token,config.target,config.botId])).digest('hex')
  const listing=input.action==='directory'||collections.has(input.action)||(input.action??'list')==='list'
  if(!listing&&input.binding!==binding)throw Object.assign(Error('stale'),{status:409})
  const result=await directoryRequest(config,input,transport)
  return listing?{...result,binding}:result
}
async function directoryRequest(config,input,transport){
  if(!config)throw Error('setup')
  const {action='list',appId}=input
  if(action==='directory'){
    const {search='',cursor='',source='directory'}=input
    if(!['directory','catalogue'].includes(source)||typeof search!=='string'||search.length>200||typeof cursor!=='string'||cursor.length>4096)throw Error('invalid')
    const query=new URLSearchParams({source,limit:'50',unavailable:'true'})
    if(search.trim())query.set('search',search.trim())
    const page=await organizationPage({...config,cursor},transport,'app-directory?'+query)
    const items=page.entries.slice(0,50).map(row=>{
      if(typeof row.id!=='string'||typeof row.title!=='string')throw Error('invalid')
      const entry={id:row.id,title:row.title.slice(0,150),detail:String(row.summary||'').slice(0,600),count:row.actionCount,
        appId:row.appId,mode:row.connectsWith,reason:row.cannotConnect}
      if(row.keyVersion)entry.key={appId:row.keyVersion.appId,count:row.keyVersion.actionCount}
      return entry
    })
    return {items,cursor:page.nextCursor||'',total:page.total}
  }
  if(action==='install'){
    if(typeof input.id!=='string'||!input.id||input.id.length>500)throw Error('invalid')
    const body={from:'directory',directoryEntryId:input.id}
    if(input.key===true)body.connectsWith='key'
    const created=await organizationPage(config,transport,'apps','POST',body)
    if(!created.id)throw Error('invalid')
    return {appId:created.id}
  }
  if(action==='list'){
    const {items}=await services(config,transport)
    const rows=new Map(items.map(i=>[i.appId,{...i,title:i.appId}]))
    const seen=new Set()
    let cursor=''
    do{
      if(seen.has(cursor)||seen.size>=100)throw Error('cursor')
      seen.add(cursor)
      const page=await organizationPage({...config,cursor},transport,'apps')
      for(const app of page.apps){
        if(typeof app.id!=='string'||typeof app.title!=='string')continue
        rows.set(app.id,{...rows.get(app.id),appId:app.id,title:app.title.slice(0,120),shared:!!app.sharedOnly})
      }
      cursor=page.nextCursor
    }while(cursor)
    return {items:[...rows.values()]}
  }
  if(!['connect','confirm'].includes(action))return workspaceRequest(config,input,transport)
  if(typeof appId!=='string'||!appId||appId.length>500||/^\.{1,2}$/.test(appId))throw Error('invalid')
  const data=await organizationPage(config,transport,'people/me/connections/'+encodeURIComponent(appId)+'/'+action,'POST',
    action==='connect'?{returnTo:'connections'}:undefined)
  if(action==='confirm')return {next:'refresh'}
  if(data.next==='consent'){
    const url=new URL(data.authorizationUrl)
    if(url.protocol!=='https:'||url.username||url.password)throw Error('address')
    return {next:'consent',url:url.href}
  }
  if(!['connected','form'].includes(data.next))throw Error('invalid')
  return {next:data.next}
}

// Only these organization resources are reachable from the renderer. Never accept a URL.
const collections=new Map([['bots','bots'],['approvals','people/me/approvals'],['artifacts','artifacts']])
const decisions=['allow_once','allow_conversation','allow_always','deny','handled']
async function workspaceRequest(config,input,transport){
  const {action,id,decision}=input
  const page=(resource,method,body)=>organizationPage({...config,cursor:''},transport,resource,method,body)
  if(collections.has(action)){
    const resource=collections.get(action)
    const seen=new Set(),items=[]
    let cursor=''
    do{
      if(seen.has(cursor)||seen.size>=100)throw Error('cursor')
      seen.add(cursor)
      const result=await organizationPage({...config,cursor},transport,resource)
      if(!Array.isArray(result[action]))throw Error('response')
      for(const row of result[action]){
        if(typeof row?.id!=='string'||!row.id)continue
        if(action==='bots')items.push({id:row.id,title:row.name||row.title||row.id,detail:row.roleDescription||row.title,pinned:row.pinned===true})
        if(action==='artifacts')items.push({id:row.id,title:row.title,detail:row.kind})
        if(action==='approvals'&&row.status==='pending'&&row.action){
          const {botId,toolRef,effect,scope,account,args,target,threadId}=row.action
          items.push({id:row.id,title:toolRef,detail:[botId,account,effect,scope].filter(Boolean).join(' · '),
            context:JSON.stringify({threadId,target,args},null,2),
            choices:(Array.isArray(row.allowedDecisions)?row.allowedDecisions:[]).filter(key=>decisions.includes(key))})
        }
      }
      cursor=result.nextCursor
      if(cursor!=null&&typeof cursor!=='string')throw Error('cursor')
    }while(cursor)
    if(action==='bots')items.sort((a,b)=>Number(b.pinned)-Number(a.pinned))
    return {items}
  }
  if(typeof id!=='string'||!id||id.length>500||/^\.{1,2}$/.test(id))throw Error('invalid')
  const key=encodeURIComponent(id)
  if(action==='pin'||action==='unpin'){
    await page('bots/'+key+'/'+action,'POST')
    return {next:'refresh'}
  }
  if(action==='decide'&&decisions.includes(decision)){
    const result=await page('people/me/approvals/'+key+'/decide','POST',{decision})
    if(result.id!==id||result.decision!==decision)throw Error('response')
    return {next:'refresh'}
  }
  if(action==='content'){
    const row=await page('artifacts/'+key+'/content')
    if(row.artifactId!==id||!row.content)throw Error('response')
    const text=row.content.markdown??row.content.source
    return {text:typeof text==='string'?text:JSON.stringify(row.content,null,2)}
  }
  throw Error('invalid')
}
