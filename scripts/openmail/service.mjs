// One Nitro listener per desktop profile or VOS tenant. Only its host can reach it.
import {createServer} from 'node:http'
import {createHash,randomBytes} from 'node:crypto'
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
const {listener}=await import('./server/index.mjs')
let origin
const server=createServer(async(req,res)=>{
  const deny=(status=403)=>{res.writeHead(status);res.end()}
  if(req.headers['x-vivi-key']!==token || 'http://'+req.headers.host!==origin || !req.url.startsWith(base))return deny()
  const agent=req.headers['x-vivi-internal']===internal
  delete req.headers['x-vivi-key']
  delete req.headers['x-vivi-internal']
  if(!agent) {
    delete req.headers['x-vivi-sender']
    req.headers.cookie=Object.entries(cookies).map(([k,v])=>k+'='+v).join('; ')
    const write=res.writeHead
    res.writeHead=function(...args) {
      const list=this.getHeader('set-cookie')
      if(list) {
        for (const row of [list].flat()) {
          const pair=row.split(';')[0],i=pair.indexOf('='),name=pair.slice(0,i)
          if(!/^citrusmail-session(?:\.\d+)?$/.test(name)) continue
          if(pair.slice(i+1)) cookies[name]=pair.slice(i+1)
          else delete cookies[name]
        }
        writeFileSync('vivi.session.new',JSON.stringify(cookies),{mode:0o600})
        renameSync('vivi.session.new','vivi.session')
        this.removeHeader('set-cookie')
      }
      return write.apply(this,args)
    }
  }
  if(req.url===base+'vivi-review') {
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return deny()
    try {
      let size=0
      const chunks=[]
      for await(const part of req){if((size+=part.length)>32768)return deny(413);chunks.push(part)}
      const {name,args}=JSON.parse(Buffer.concat(chunks).toString())
      let value
      if(name==='calendar:accounts')value=(await api('_auth/session')).user?.mailboxes?.map(a=>a.email)||[]
      else if(name==='calendar:targets')value=await api('calendars','GET',undefined,args[0])
      else if(name==='calendar:import'){
        const [email,{calendarId,title,start,end,id},zone]=args
        const uid='vivi-'+createHash('sha256').update(id).digest('hex').slice(0,32)
        value=await api('events','POST',{id:uid,title,start,end,calendarId},email,zone)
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
async function api(path,method='GET',body,sender,zone='UTC') {
  const headers={'x-vivi-key':token,'x-vivi-internal':internal,origin,'content-type':'application/json',
    cookie:Object.entries(cookies).map(([k,v])=>k+'='+v).join('; ')}
  headers['x-timezone']=zone
  if(sender) headers['x-vivi-sender']=encodeURIComponent(sender)
  const r=await fetch(origin+base+'api/'+path,{headers,method,redirect:'error',
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(60000)})
  if(!r.ok) throw Error(r.status===401?'configuration_required':'operation_failed')
  const type=r.headers.get('content-type')||''
  if(path.includes('/attachments/')||path.startsWith('background')&&method==='GET'||path.startsWith('avatar')){
    const bytes=Buffer.from(await r.arrayBuffer())
    if(bytes.length>16*1024*1024)throw Error('operation_failed')
    return {type,base64:bytes.toString('base64')}
  }
  if(r.status===204)return {ok:true}
  if(!type.includes('json'))return {text:await r.text()}
  const data=await r.json()
  if(['session/mailbox','session/switch','account'].includes(path.split('?')[0]) && method!=='GET') {
    for(const row of r.headers.getSetCookie()) {
      const [name,...parts]=row.split(';')[0].split('=')
      if(!/^citrusmail-session(?:\.\d+)?$/.test(name))continue
      if(parts.join('=')) cookies[name]=parts.join('=')
      else delete cookies[name]
    }
    writeFileSync('vivi.session',JSON.stringify(cookies),{mode:0o600})
  }
  return data
}
async function receive({id,input}) {
  try {
    const value=input.agent?await dispatch(input.agent,api):review(input.name,input.args)
    post({id,value:value??null})
  }catch(e) {
    const safe=['invalid_request','unsupported','busy','invalid_archive','invalid_draft','invalid_address','unknown_account','missing_recipient','send_unconfirmed','configuration_required']
    post({id,error:safe.includes(e.message)?e.message:'operation_failed'})
  }
}
if(parent)parent.on('message',e=>receive(e.data))
else {
  process.on('message',receive)
  process.once('disconnect',()=>process.exit())
}
post({ready:true,origin,token})
