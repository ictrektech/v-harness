import {completionBody} from './models.mjs'
import {deviceDirectory} from './directory.mjs'
import {randomUUID,createHash} from 'node:crypto'
import {controller} from './controller.mjs'
import {operationResult,hostTurn,planner,perform,intent,butlerContext,normalizeApps,withButler} from './butler.mjs'

const key = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
const identity = h => key(h.id,h.origin,h.username,h.sessionSuffix,h.pin)
const base = '/api/com.ictrek.v-scheduler/'

// Only the main process resolves saved accounts and talks to their pinned origins.
export function linked({accounts,local,allowed,load,save,notify,approve}) {
  const routes=new Map(), operations=new Set()
  async function hosts(){
    return (await accounts().loadHosts()).map(h=>({id:identity(h),label:[h.name||h.origin,h.username].filter(Boolean).join(' · ')}))
  }
  async function call(id,path,signal,body,progress,write=false,method){
    const api=accounts()
    const h=(await api.loadHosts()).find(h=>identity(h)===id)
    if(!h||!allowed()||api.conflict?.(h))throw Error('removed')
    const valid=async()=>allowed()&&!signal.aborted&&
      (await api.loadHosts()).some(row=>identity(row)===id&&!api.conflict?.(row))
    const token=await api.platformToken(h)
    signal.throwIfAborted()
    if(!token||!await valid()||signal.aborted)throw Error('blocked')
    const response=await api.hostSession(h).fetch(h.origin+path,{
      method:method??(write?'PUT':body?'POST':'GET'),redirect:'error',credentials:'omit',
      signal:AbortSignal.any([signal,AbortSignal.timeout(body?180000:15000)]),
      headers:{authorization:'Bearer '+token,'content-type':write?'application/octet-stream':'application/json'},
      body:write?body:body&&JSON.stringify(body)
    })
    if(!response.ok)throw Error('HTTP '+response.status)
    if(progress)return completionBody(response,progress)
    const result=method?await operationResult(response):response.status===204?{status:204}:await response.json()
    if(!await valid()||signal.aborted||result.success===false||typeof result.code==='number'&&result.code!==0)throw Error('blocked')
    return result.data??result
  }
  // The butler answers from observed host facts. A host that stays silent must not
  // block the conversation, so the facts are cached and every failure degrades.
  const execute=(id,signal,action,zh,input)=>perform(action,
    (path,content)=>call(id,path,signal,content,null,content!==undefined),zh,input)
  const facts=new Map()
  async function hostFacts(id,signal){
    const api=accounts()
    const h=(await api.loadHosts()).find(h=>identity(h)===id)
    if(!h)return {unreachable:'the host is no longer available'}
    const cached=facts.get(id)
    if(cached&&cached.until>Date.now())return cached.value
    const host={name:h.name||'',origin:h.origin||'',username:h.username||''}
    let value
    try{
      const payload=await call(id,'/v1000/app/list?page=0&page_size=100',signal)
      value={host,apps:normalizeApps(payload)}
    }catch{
      value={host,unreachable:'the host did not answer'}
    }
    facts.set(id,{until:Date.now()+(value.unreachable?15000:60000),value})
    return value
  }
  async function list(id,signal){
    if(id==='Local')return await local()?.models?.()??[]
    const remote=await call(id,'/app/com.ictrek.vivibot/api/status',signal).catch(()=>null)
    const links=(remote?.links||[]).filter(x=>['OpenBot','Mesh','Zen'].includes(x.engine)).map(x=>({
      label:({OpenBot:'OpenBot',Mesh:'Token Mesh',Zen:'OpenCode'})[x.engine]+' · '+x.target,
      value:{engine:x.engine,signature:key(x.engine,x.origin,x.org,x.botId,x.target)}
    }))
    const result=await call(id,base+'api/v1/models',signal).catch(error=>{if(links.length)return [];throw error})
    return links.concat((result.models??result).filter(m=>m.kind==='chat'&&typeof m.qualified==='string'&&m.qualified&&!/ocr/i.test(m.qualified)&&
      !m.endpoints?.includes('ocr')&&m.endpoints?.includes('chat_completions')).map(m=>({label:m.qualified,value:m.qualified})))
  }
  async function catalogue(id){
    const options=await list(id,new AbortController().signal)
    return options.map(({label,value})=>{
      const name='linked-'+key(id,value)
      if(!routes.has(name)){
        const host=async(state,text,signal,_model,progress)=>{
          if(id==='Local')return local()(state,text,signal,value,progress)
          const action=intent(text)
          if(action){
            const {reply}=await execute(id,signal,action,/[一-鿿]/.test(text))
            return {reply,hostOnly:true}
          }
          if(text&&!(await list(id,signal)).some(m=>key(m.value)===key(value)))throw Error('unavailable')
          const reply=text&&await hostTurn({text,progress,read:path=>call(id,path,signal),
            plan:typeof value==='object'?undefined:planner(body=>call(id,base+'v1/chat/completions',signal,{...body,model:value})),
            approve:async request=>{
              const h=(await hosts()).find(x=>x.id===id)
              return h&&allowed()&&!signal.aborted&&approve?.(h.label,request)
            },
            execute:req=>call(id,req.path,signal,req.body,null,false,req.method)})
          if(reply)return {reply,hostOnly:true}
          if(typeof value==='object'){
            const path='/app/com.ictrek.vivibot/api/tasks'
            const result=text?await call(id,path,signal,{device:value.engine,text,requestId:randomUUID()})
              :await call(id,path+'/'+encodeURIComponent(state.id),signal)
            if(!/^[a-z0-9-]{16,64}$/i.test(result.id))throw Error('invalid')
            const pending=!!text||result.status==='working'
            return {id:result.id,pending,reply:result.output,failed:!pending&&result.status!=='completed'}
          }
          const history=load(name).history.filter(m=>m.text&&!m.hostOnly).slice(-11).map(m=>({role:m.user?'user':'assistant',content:m.text}))
          const observed=await hostFacts(id,signal)
          if(!allowed())throw Error('blocked')
          const messages=withButler(history,butlerContext({...observed,
            models:options.filter(o=>typeof o.value==='string').map(o=>o.value),
            engines:options.filter(o=>typeof o.value!=='string').map(o=>o.label)}))
          const result=await call(id,base+'v1/chat/completions',signal,{model:value,messages,stream:true,max_tokens:2048},progress)
          return {reply:result.choices?.[0]?.message?.content}
        }
        const route=controller({host,allowed,load:()=>load(name),save:(_,v)=>save(name,v),notify:()=>notify(name)})
        route.canOpenChat=id==='Local'||typeof value==='string'
        routes.set(name,route)
      }
      return {label,name}
    })
  }
  function request(command,data){
    if(!allowed())throw Error('blocked')
    if(command==='boundDevices')return deviceDirectory(path=>call(data.id,path.replace('/api/v1/vivi/','/v1000/vivi/'),new AbortController().signal)).then(result=>({...result,connected:true}))
    if(command==='hostAction'){
      const op=new AbortController()
      operations.add(op)
      return execute(data.id,op.signal,data.action,data.zh,data.input).finally(()=>operations.delete(op))
    }
    if(command==='hosts')return hosts()
    if(command==='catalogue')return catalogue(data.id)
    const route=routes.get(data.engine)
    if(!route||!['view','send','resume','pause','forget','openChat'].includes(command))throw Error('invalid')
    if(command==='openChat'&&!route.canOpenChat)throw Error('unavailable')
    const view=route.request(command,{...data,engine:'Local'})
    return view&&{...view,engine:data.engine,canOpenChat:route.canOpenChat}
  }
  request.stopActions=()=>{for(const op of operations)op.abort()}
  request.stop=()=>{
    request.stopActions()
    for(const route of routes.values())route.stop()
    routes.clear()
  }
  return request
}
