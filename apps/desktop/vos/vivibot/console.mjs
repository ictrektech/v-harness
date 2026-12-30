import {connections} from './apps.mjs'
import {createServer} from 'node:http'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {deviceDirectory} from './directory.mjs'

const origin='https://console.ictrek.com'
const random=()=>randomBytes(32).toString('base64url')
export async function authorize(client_id,open) {
  const state=random(), code_verifier=random()
  const code_challenge=createHash('sha256').update(code_verifier).digest('base64url')
  const server=createServer()
  let timer
  try {
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
    const redirect_uri='http://127.0.0.1:'+server.address().port+'/callback'
    const params=new URLSearchParams({client_id,response_type:'code',state,nonce:random(),redirect_uri,
      code_challenge,code_challenge_method:'S256',scope:'directory.read presence.write devices.revoke offline_access connections.read connections.write connections.use'})
    const code=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('timeout')),120000)
      server.on('request',(req,res)=>{
        const url=new URL('http://localhost'+req.url)
        if(req.method!=='GET'||req.headers.host!==new URL(redirect_uri).host||url.pathname!=='/callback'||url.searchParams.get('state')!==state)
          return res.writeHead(400).end()
        res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('Return to ViviBot.')
        const value=url.searchParams.get('code')
        if(value)resolve(value)
        else reject(Error('cancelled'))
      })
      Promise.resolve(open(origin+'/oauth/authorize?'+params)).catch(reject)
    })
    return {grant_type:'authorization_code',code,code_verifier,redirect_uri}
  } finally {clearTimeout(timer);server.close();server.closeAllConnections()}
}

export function consoleClient({load,save,open,app,platform,version,allowed,transport=fetch,login=authorize}) {
  const client_id='vivi-'+app+'-desktop'
  let timer, queue=Promise.resolve()
  async function request(path,options){
    const res=await transport(origin+path,{...options,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})
    if(!res.ok)throw Error(String(res.status))
    return res.status===204?{}:res.json()
  }
  async function exchange(fields){
    const data=await request('/oauth/token',{method:'POST',body:new URLSearchParams({client_id,...fields})})
    if(!data.access_token||!(data.expires_in>0))throw Error('token')
    return {access:data.access_token,refresh:data.refresh_token||fields.refresh_token,expires:Date.now()+data.expires_in*1000}
  }
  async function run(action){
    if(!allowed()&&action!=='disconnect')throw Error('disabled')
    let session=load('Console')
    if(action==='connect'&&!session){
      const grant=await login(client_id,open)
      if(!allowed())throw Error('disabled')
      session=await exchange(grant)
      session.installation=load('Installation')||randomUUID()
      save('Installation',session.installation)
    }
    if(!session&&typeof action==='object')throw Error('login')
    if(!session)return {connected:false,devices:[]}
    const api=async(path,method='GET',body,revision)=>{
      if(Date.now()+30000>=session.expires){
        if(!session.refresh)throw Error('expired')
        Object.assign(session,await exchange({grant_type:'refresh_token',refresh_token:session.refresh}))
        save('Console',session)
      }
      if(!allowed())throw Error('disabled')
      return request(path,{method,headers:{Authorization:'Bearer '+session.access,
        ...(revision!=null?{'If-Match':String(revision)}:{}),...(method==='GET'?{}:{'Idempotency-Key':randomUUID(),'Content-Type':'application/json'})},body:body&&JSON.stringify(body)})
    }
    if(typeof action==='object')return connections(api,action,transport,allowed)
    const base='/api/v1/vivi/instances/'
    if(action==='disconnect'){
      clearInterval(timer)
      try {if(session.id&&allowed())await api(base+encodeURIComponent(session.id),'DELETE')
        else if(session.id)throw Error('disabled')
      } finally {save('Console',null)}
      return {connected:false,devices:[]}
    }
    if(!session.id){
      const registration=await api(base+session.installation,'PUT',{app,platform,displayName:app+' · '+platform,version,capabilities:['chat']})
      if(!registration.instanceId)throw Error('registration')
      session.id=registration.instanceId
      session.interval=Math.min(120,Math.max(15,Number(registration.heartbeatSeconds)||60))
      save('Console',session)
    } else if(['heartbeat','offline','resume'].includes(action)){
      await api(base+encodeURIComponent(session.id)+(action==='offline'?'/offline':'/heartbeat'),'POST',action==='offline'?{}:{state:'ready'})
    }
    if(action==='offline'){clearInterval(timer);return}
    if(action!=='heartbeat'){
      clearInterval(timer)
      timer=setInterval(()=>execute('heartbeat').catch(()=>{}),session.interval*1000)
      timer.unref()
    }
    if(action==='heartbeat'||action==='resume')return
    return {connected:true,...await deviceDirectory(api)}
  }
  function execute(action){
    queue=queue.catch(()=>{}).then(()=>run(action))
    return queue
  }
  return execute
}
