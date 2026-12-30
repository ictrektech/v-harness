import {endpoint,registry,mcp} from './mcp.mjs'
import {randomUUID} from 'node:crypto'

// Only these read operations may receive a credential. Never follow provider redirects.
const providers={
  github:['https://api.github.com/user/repos?sort=updated&per_page=10',x=>x.map(r=>r.full_name)],
  drive:['https://www.googleapis.com/drive/v3/files?pageSize=10&fields=files(name)',x=>x.files.map(r=>r.name)],
  calendar:['https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=10',x=>x.items.map(r=>r.summary)],
  gmail:['https://gmail.googleapis.com/gmail/v1/users/me/labels',x=>x.labels.map(r=>r.name)],
  outlook:['https://graph.microsoft.com/v1.0/me/mailFolders?$select=displayName',x=>x.value.map(r=>r.displayName)],
  teams:['https://graph.microsoft.com/v1.0/me/joinedTeams',x=>x.value.map(r=>r.displayName)],
  slack:['https://slack.com/api/conversations.list?limit=10',x=>x.channels.map(r=>r.name)],
  notion:['https://api.notion.com/v1/search',x=>x.results.map(r=>r.title?.[0]?.plain_text||r.url),{page_size:10}],
  linear:['https://api.linear.app/graphql',x=>x.data.viewer.assignedIssues.nodes.map(r=>r.title),{query:'{ viewer { assignedIssues(first: 10) { nodes { title } } } }'}],
  hubspot:['https://api.hubapi.com/crm/v3/objects/companies?limit=10&properties=name',x=>x.results.map(r=>r.properties.name)]
}
const valid=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)
const requireValid=ok=>{if(!ok)throw Object.assign(Error('invalid connection'),{status:400})}
export async function preview(provider,token,transport=fetch){
  requireValid(Object.hasOwn(providers,provider)&&typeof token==='string'&&/^\S{1,8192}$/.test(token))
  const [url,read,body]=providers[provider]
  const headers={Authorization:provider==='linear'&&token.startsWith('lin_api_')?token:'Bearer '+token,Accept:'application/json'}
  if(body)headers['Content-Type']='application/json'
  if(provider==='notion')headers['Notion-Version']='2022-06-28'
  const res=await transport(url,{headers,method:body?'POST':'GET',body:JSON.stringify(body),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)})
  if(!res.ok)throw Error('provider')
  const data=await res.json()
  if(data.errors||data.ok===false)throw Error('provider')
  return read(data).slice(0,10).filter(x=>typeof x==='string').map(x=>x.slice(0,300))
}
export function direct({load,save,allowed,transport}){
  return async input=>{
    const {action,id,provider,label,token}=input
    requireValid(allowed())
    const records=()=>load()||[]
    if(action==='registry')return registry(input,transport)
    if(action==='list')return records().map(({id,provider,label,url})=>({id,provider,label,url}))
    if(action==='add'){
      requireValid(typeof label==='string'&&label.trim()&&label.length<=80)
      const url=provider==='mcp'?endpoint(input.url):undefined
      const {items}=url?await mcp({url,token},{},allowed):{items:await preview(provider,token,transport)}
      requireValid(allowed())
      const rows=records()
      requireValid(rows.length<100&&!rows.some(r=>r.provider===provider&&r.label===label.trim()))
      const row={id:randomUUID(),provider,label:label.trim(),url}
      save([...rows,{...row,token}])
      return {...row,items}
    }
    const row=records().find(r=>r.id===id)
    requireValid(row)
    if(action==='remove'){save(records().filter(r=>r.id!==id));return {}}
    if(row.provider==='mcp'){
      requireValid(action==='read'||action==='invoke')
      const active=()=>allowed()&&records().some(r=>r.id===id)
      const result=await mcp(row,input,active)
      requireValid(active())
      return result
    }
    requireValid(action==='read')
    const items=await preview(row.provider,row.token,transport)
    requireValid(allowed()&&records().some(r=>r.id===id))
    return {items}
  }
}
export async function connections(api,{action,id,provider,label,revision,url,tool,args},transport,allowed=()=>true){
  requireValid(allowed())
  const root='/api/v1/vivi/connections'
  if(action==='list'){
    const rows=new Map(),seen=new Set()
    let cursor=''
    do{
      requireValid(!seen.has(cursor)&&seen.size<100)
      seen.add(cursor)
      const page=await api(root+'?limit=50'+(cursor?'&cursor='+encodeURIComponent(cursor):''))
      for(const r of page.connections){
        requireValid(valid(r.id))
        if(r.deletedAt||r.state==='revoked'){rows.delete(r.id);continue}
        if(!['direct','openbot'].includes(r.source))continue
        rows.set(r.id,{id:r.id,provider:r.provider,label:r.displayName,source:r.source,state:r.state,revision:r.revision,organizationId:r.organizationId,url:r.provider==='mcp'?endpoint(r.endpoint):undefined})
      }
      cursor=page.nextCursor
    }while(cursor)
    return [...rows.values()]
  }
  requireValid(valid(id))
  const path=root+'/'+id
  if(action==='remove'){await api(path,'DELETE',undefined,revision);return {}}
  const remote=provider==='mcp'?endpoint(url):undefined
  requireValid(remote||Object.hasOwn(providers,provider))
  if(action==='share'){
    requireValid(typeof label==='string'&&label.trim()&&label.length<=80)
    await api(path,'PUT',{provider,displayName:label.trim(),endpoint:remote,source:'direct',capabilities:remote?['read','invoke']:['read']},revision)
    return {}
  }
  requireValid(action==='read'||(remote&&action==='invoke'))
  const grant=await api(path+'/grants','POST',{provider,scope:action==='invoke'?'invoke':'read',tool:action==='invoke'?tool:undefined})
  requireValid(allowed()&&grant.provider===provider&&grant.connectionId===id)
  if(grant.state==='reauthorize'){
    const url=new URL(grant.authorizationUrl)
    requireValid(url.origin==='https://console.ictrek.com'&&!url.username&&!url.password&&url.pathname.startsWith('/oauth/'))
    return {authorizationUrl:url.href}
  }
  requireValid(grant.expiresIn>0&&grant.expiresIn<=3600)
  if(remote){
    requireValid(remote===grant.endpoint && typeof grant.accessToken==='string' && grant.accessToken.length>0)
    return mcp({url:remote,token:grant.accessToken},{action,tool,args},allowed)
  }
  return {items:await preview(provider,grant.accessToken,transport)}
}
