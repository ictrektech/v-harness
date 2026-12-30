import {microsoftId} from './graph.mjs'
globalThis[Symbol.for('vivi.msId')]=microsoftId
import {googleConfig,googleLogin} from './oauth.mjs'
import {createHub} from './hub.mjs'
// One Nitro listener per desktop profile or VOS tenant. Only its host can reach it.
import {createServer} from 'node:http'
import {createHash,createHmac,randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {dispatch, review} from './agent.mjs'
const parent=process.parentPort
const post=data=>parent?parent.postMessage(data):process.send(data)
const token=randomBytes(32).toString('hex')
const internal=randomBytes(32).toString('hex')
const base=process.env.NUXT_APP_BASE_URL || '/'
function privateValue(file,create) {
  try {return readFileSync(file,'utf8')} catch(e) {
    if(e.code!=='ENOENT') throw e
    const value=create()
    writeFileSync(file,value,{flag:'wx',mode:0o600})
    return value
  }
}
process.env.NUXT_APP_SECRET=privateValue('vivi.key',()=>randomBytes(48).toString('hex'))
const cookies=JSON.parse(privateValue('vivi.session',()=>'{}'))
const hub=createHub('mail.sqlite',process.env.NUXT_APP_SECRET,api)
globalThis[Symbol.for('vivi.dav')]=hub.resolve
api.workspace=hub.run
const google=googleLogin(googleConfig(parent!=null),(email,oauth)=>api('oauth/google','POST',{email,oauth}))
globalThis[Symbol.for('vivi.login')]=internal
globalThis[Symbol.for('vivi.refresh')]=google.refresh
const {listener}=await import('./server/index.mjs')
let origin
const server=createServer(async(req,res)=>{
  const deny=(status=403)=>{res.writeHead(status);res.end()}
  if(req.headers['x-vivi-key']!==token || 'http://'+req.headers.host!==origin || !req.url.startsWith(base))return deny()
  const agent=req.headers['x-vivi-internal']===internal
  delete req.headers['x-vivi-key']
  delete req.headers['x-vivi-internal']
  delete req.headers['x-vivi-login']
  if(agent && req.url===base+'api/oauth/google')req.headers['x-vivi-login']=internal
  if(!agent)delete req.headers['x-vivi-sender']
  if(req.headers['x-vivi-sender']?.startsWith('dav%3A')&&!/^api\/(contacts|events|calendars|books)([/?]|$)/.test(req.url.slice(base.length)))return deny()
  {
    const before=JSON.stringify(cookies)
    const change=req.method!=='GET'&&/^api\/(session(?:\/mailbox)?|account|oauth\/google|_auth\/session)$/.test(req.url.slice(base.length).split('?')[0])
    req.headers.cookie=Object.entries(cookies).map(([k,v])=>k+'='+v).join('; ')
    const write=res.writeHead
    res.writeHead=function(...args) {
      const list=this.getHeader('set-cookie')
      if(list)this.removeHeader('set-cookie')
      if(list && before===JSON.stringify(cookies)) {
        if(change && this.statusCode<400)hub.invalidate()
        for (const row of [list].flat()) {
          const pair=row.split(';')[0],i=pair.indexOf('='),name=pair.slice(0,i)
          if(!/^citrusmail-session(?:\.\d+)?$/.test(name)) continue
          if(pair.slice(i+1)) cookies[name]=pair.slice(i+1)
          else delete cookies[name]
        }
        writeFileSync('vivi.session.new',JSON.stringify(cookies),{mode:0o600})
        renameSync('vivi.session.new','vivi.session')
      }
      return write.apply(this,args)
    }
  }
  if(req.url===base+'vivi-review') {
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return deny()
    try {
      let size=0
      const chunks=[]
      for await(const part of req){if((size+=part.length)>4*1024*1024)return deny(413);chunks.push(part)}
      const {name,args}=JSON.parse(Buffer.concat(chunks).toString())
      let value
      if(name==='google:start'&&parent)value=await google.start()
      else if(name==='google:status')value=parent?google.status():'disabled'
      else if(name==='workspace')value=await hub.run(args[0],args[1],true)
      else if(name==='bot:accounts'&&parent){
        const accounts=(await api('_auth/session')).user?.mailboxes||[]
        value=accounts.map(({email,viviProvider})=>({
          id:createHmac('sha256',process.env.NUXT_APP_SECRET).update('bot-mail:'+email).digest('hex'),
          label:email,provider:viviProvider==='google'?'gmail':viviProvider==='microsoft'?'outlook':null
        }))
      }
      else if(name==='calendar:accounts')value=(await api('_auth/session')).user?.mailboxes?.map(a=>a.email)||[]
      else if(name==='calendar:sources')value=(await hub.run('sources:list')).filter(s=>s.calendar!==false)
      else if(name==='calendar:targets')value=await hub.run('calendars:list',{sourceId:args[0]})
      else if(name==='calendar:import'){
        const [email,{calendarId,title,start,end,id},zone]=args
        const uid='vivi-'+createHash('sha256').update(id).digest('hex').slice(0,32)
        value=await hub.run('events:create',{sourceId:email,body:{id:uid,title,start,end,calendarId},timezone:zone},true)
      }else value=review(name,args)
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'})
      res.end(JSON.stringify(value??null))
    } catch {deny(400)}
    return
  }
  await listener(req,res)
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
origin='http://127.0.0.1:'+server.address().port
async function api(path,method='GET',body,sender,zone='UTC',version) {
  const headers={'x-vivi-key':token,'x-vivi-internal':internal,origin,'content-type':'application/json',
    cookie:Object.entries(cookies).map(([k,v])=>k+'='+v).join('; ')}
  headers['x-timezone']=zone
  if(version)headers['x-vivi-version']=version
  if(sender) headers['x-vivi-sender']=encodeURIComponent(sender)
  const r=await fetch(origin+base+'api/'+path,{headers,method,redirect:'error',
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(60000)})
  if(!r.ok) throw Error(r.status===401?'configuration_required':[502,503,504].includes(r.status)?'offline':'operation_failed')
  const type=r.headers.get('content-type')||''
  if(path.includes('/attachments/')||path.startsWith('background')&&method==='GET'||path.startsWith('avatar')){
    const bytes=Buffer.from(await r.arrayBuffer())
    if(bytes.length>16*1024*1024)throw Error('operation_failed')
    return {type,base64:bytes.toString('base64')}
  }
  if(r.status===204)return {ok:true}
  if(!type.includes('json'))return {text:await r.text()}
  return r.json()
}
async function receive({id,input}) {
  try {
    const value=input.agent?await dispatch(input.agent,api):review(input.name,input.args)
    post({id,value:value??null})
  }catch(e) {
    const safe=['invalid_request','unsupported','busy','invalid_archive','invalid_draft','invalid_address','unknown_account','unknown_source','not_found','missing_recipient','send_unconfirmed','configuration_required']
    post({id,error:safe.includes(e.message)?e.message:'operation_failed'})
  }
}
if(parent)parent.on('message',e=>receive(e.data))
else {
  process.on('message',receive)
  process.once('disconnect',()=>process.exit())
}
post({ready:true,origin,token})
