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

async function organizationPage(data,transport,resource){
  const {origin,org,token}=validate({...data,engine:'OpenBot',target:'list',botId:''})
  const url=new URL('/api/v2/organizations/'+encodeURIComponent(org)+'/'+resource,origin)
  if (data.cursor) url.searchParams.set('cursor',data.cursor)
  const response=await transport(url.href,{redirect:'error',cache:'no-store',credentials:'omit',
    signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token}})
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
    .map(c=>({id:c.id,name:String(c.name||c.id).slice(0,160),botId:c.botIds?.length===1?c.botIds[0]:''}))
  return {items,cursor:typeof page.nextCursor==='string'?page.nextCursor:''}
}
