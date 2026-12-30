import {randomUUID} from 'node:crypto'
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

async function organizationPage(data,transport,resource,method="GET",body){
  const {origin,org,token}=validate({...data,engine:'OpenBot',target:'list',botId:''})
  const url=new URL('/api/v2/organizations/'+encodeURIComponent(org)+'/'+resource,origin)
  if (data.cursor) url.searchParams.set('cursor',data.cursor)
  const response=await transport(url.href,{redirect:'error',cache:'no-store',credentials:'omit',
    method,body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+token,...(method==='POST'?{'Content-Type':'application/json','Idempotency-Key':randomUUID()}:{})}})
  if (!response.ok) throw Error('HTTP '+response.status)
  let size=0
  const chunks=[]
  for await (const chunk of response.body) {
    if ((size+=chunk.length)>4000000) throw Error('size')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
export async function conversations(data,transport=fetch){
  const page=await organizationPage(data,transport,'conversations')
  const items=page.conversations.filter(c=>c.active!==false && typeof c.id==='string' && c.id)
    .map(c=>({id:c.id,...(c.pinned===true?{pinned:true}:{}),name:String(c.name||c.id).slice(0,160),botId:c.botIds?.length===1?c.botIds[0]:''}))
  return {items,cursor:typeof page.nextCursor==='string'?page.nextCursor:''}
}

// App credentials and action grants stay in OpenBot. Only expose the fields used by the picker.
export async function connectors(config,input={},transport=fetch){
  if(!config)throw Error('setup')
  const {action='list',appId}=input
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
  if(!['connect','confirm'].includes(action)||typeof appId!=='string'||!appId||appId.length>500||/^\.{1,2}$/.test(appId))throw Error('invalid')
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
