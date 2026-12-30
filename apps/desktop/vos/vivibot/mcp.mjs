import {request} from 'node:https'
import {lookup} from 'node:dns'
import {isIPv4} from 'node:net'
import {randomUUID} from 'node:crypto'

export function publicAddress(ip){
  if(!isIPv4(ip))return false
  const [a,b,c]=ip.split('.').map(Number)
  return a>0 && a<224 && ![10,127].includes(a) &&
    !(a===100&&b>=64&&b<=127) && !(a===169&&b===254) && !(a===172&&b>=16&&b<=31) &&
    !(a===192&&(b===168||b===0||b===88&&c===99)) &&
    !(a===198&&(b===18||b===19||b===51&&c===100)) && !(a===203&&b===0&&c===113)
}
export function endpoint(raw){
  const u=new URL(raw)
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||
     !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname)||u.hostname.endsWith('.local')||u.href.length>1024)throw Error('address')
  return u.href
}
export async function registry({search='',cursor=''},transport=fetch){
  if(typeof search!=='string'||typeof cursor!=='string'||search.length>200||cursor.length>4096)throw Error('invalid')
  const query=new URLSearchParams({version:'latest',limit:'50'})
  if(search)query.set('search',search)
  if(cursor)query.set('cursor',cursor)
  const result=await transport('https://registry.modelcontextprotocol.io/v0.1/servers?'+query,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000)})
  if(!result.ok)throw Error('registry')
  const data=await result.json()
  const items=[]
  for(const {server} of data.servers.slice(0,50)){
    for(const item of (server.remotes||[]).slice(0,5)){
      if(item.type!=='streamable-http')continue
      try{
        const url=endpoint(item.url)
        if(!/[{}]/.test(item.url))items.push({title:server.title||server.name,detail:server.description,url})
      }catch{}
    }
  }
  return {items,cursor:data.metadata?.nextCursor||''}
}
// Desktop split-DNS proxies can use RFC 2544 addresses for public names.
// Only the exact, built-in anonymous tools may use those synthetic answers.
export const builtins=Object.freeze({
  'Microsoft Learn':'https://learn.microsoft.com/api/mcp',
  DeepWiki:'https://mcp.deepwiki.com/mcp',
  Context7:'https://mcp.context7.com/mcp',
  'Cloudflare Docs':'https://docs.mcp.cloudflare.com/mcp',
  'grep.app':'https://mcp.grep.app/'
})
export function desktopProxy(ip,url,headers){
  return isIPv4(ip)&&/^198\.(18|19)\./.test(ip)&&Object.values(builtins).includes(url)&&
    !Object.keys(headers).some(key=>/^(authorization|cookie|proxy-authorization)$/i.test(key))
}
// Resolve in the socket lookup itself. No proxy, redirects, pooled sockets, cookies or LAN targets.
export function exchange(url,headers,payload){
  return new Promise((resolve,reject)=>{
    const req=request(endpoint(url),{method:'POST',agent:false,rejectUnauthorized:true,family:4,autoSelectFamily:false,headers,
      signal:AbortSignal.timeout(15000),lookup:(host,options,done)=>lookup(host,{family:4},(err,ip)=>{
        if(err||!(publicAddress(ip)||(process.type==='browser'&&process.versions.electron&&desktopProxy(ip,url,headers))))return done(Error('address'))
        done(null,ip,4)
      })},res=>{
        const fail=()=>{reject(Error('mcp'));res.destroy()}
        if(res.statusCode<200||res.statusCode>=300)return fail()
        const session=res.headers['mcp-session-id']
        if(!payload.id){res.destroy();resolve({});return}
        let size=0,body=''
        const accept=data=>{
          try{
            const packet=JSON.parse(data)
            if(packet.id!==payload.id)return
            if(packet.error||!packet.result)return fail()
            resolve({session,result:packet.result})
            res.destroy()
          }catch{fail()}
        }
        res.setEncoding('utf8')
        res.on('error',fail)
        res.on('data',chunk=>{
          if((size+=chunk.length)>2_000_000)return fail()
          body+=chunk
          if(res.headers['content-type']?.includes('text/event-stream')){
            const events=body.split(/\r?\n\r?\n/)
            body=events.pop()
            for(const event of events){
              const text=event.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n')
              if(text)accept(text)
            }
          }
        })
        res.on('end',()=>{accept(body);reject(Error('empty'))})
      })
    req.on('error',()=>reject(Error('transport')))
    req.end(JSON.stringify(payload))
  })
}
function readable(text){
  try{
    const {results}=JSON.parse(text)
    if(Array.isArray(results)&&results.length&&results.every(row=>typeof row?.title==='string'&&typeof row.content==='string')){
      text=results.map(row=>[row.title,row.content,row.contentUrl].filter(x=>typeof x==='string').join('\n')).join('\n\n')
    }
  }catch{}
  return text.length>12000?text.slice(0,11999)+'…':text
}
export async function mcp({url,token},input={},allowed=()=>true,send=exchange){
  url=endpoint(url)
  const headers={Accept:'application/json, text/event-stream','Content-Type':'application/json'}
  if(token){
    if(typeof token!=='string'||!/^\S{1,8192}$/.test(token))throw Error('credential')
    headers.Authorization='Bearer '+token
  }
  const call=(method,params,notify=false)=>{
    if(!allowed())throw Error('denied')
    return send(url,{...headers},{jsonrpc:'2.0',...(notify?{}:{id:randomUUID()}),method,params})
  }
  const init=await call('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'ViviBot',version:'1.0.2'}})
  if(!['2025-03-26','2025-06-18','2025-11-25'].includes(init.result.protocolVersion))throw Error('protocol')
  headers['MCP-Protocol-Version']=init.result.protocolVersion
  if(init.session)headers['Mcp-Session-Id']=init.session
  await call('notifications/initialized',{},true)
  if(input.action==='invoke'){
    if(!input.tool||typeof input.tool!=='string'||typeof input.args!=='object'||Array.isArray(input.args)||!input.args||JSON.stringify(input.args).length>16000)throw Error('args')
    const {result}=await call('tools/call',{name:input.tool,arguments:input.args})
    return {failed:!!result.isError,items:result.content.filter(c=>c.type==='text').map(c=>readable(String(c.text))).slice(0,10)}
  }
  const tools=[],seen=new Set()
  let cursor
  do{
    if(seen.has(cursor)||seen.size>=20)throw Error('cursor')
    seen.add(cursor)
    const {result}=await call('tools/list',cursor?{cursor}:{})
    for(const tool of result.tools){
      if(typeof tool.name!=='string'||!tool.name)throw Error('tool')
      tools.push({name:tool.name,description:String(tool.description||'').slice(0,800),schema:JSON.stringify(tool.inputSchema||{}).slice(0,8000)})
    }
    cursor=result.nextCursor
  }while(cursor)
  return {tools,items:tools.map(t=>t.name)}
}
