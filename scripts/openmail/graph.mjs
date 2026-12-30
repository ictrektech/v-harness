// Delegated Graph access. Never attach a bearer token to a server-supplied foreign URL.
import {randomBytes} from 'node:crypto'
// Public application identifier, shared by the desktop and VOS device flows.
export const microsoftId=process.env.VIVI_MAIL_MICROSOFT_CLIENT_ID || '5a9ca9e1-f251-40b5-bd06-0eb0f1400f2d'
const root='https://graph.microsoft.com/v1.0/me'
const authority='https://login.microsoftonline.com/common/oauth2/v2.0/'
const id=value=>{
  if(typeof value!=='string'||!value||/^\.+$/.test(value))throw Error('invalid_request')
  return encodeURIComponent(value)
}
const fields='id,displayName,emailAddresses,businessPhones,homePhones,mobilePhone,companyName,jobTitle,personalNotes'
const adjust=s=>s?.slice(0,19)
export function microsoft(clientId,request=fetch){
  let attempt
  async function post(path,body){
    const r=await request(authority+path,{method:'POST',body:new URLSearchParams({client_id:clientId,...body}),redirect:'error',signal:AbortSignal.timeout(15000)})
    const data=await r.json()
    if(!r.ok&&!['authorization_pending','slow_down'].includes(data.error))throw Error('authorization_failed')
    return data
  }
  async function begin(mail=false){
    if(!clientId)throw Error('configuration_required')
    const a=await post('devicecode',{scope:mail?'offline_access openid email profile https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send':'offline_access User.Read Calendars.ReadWrite Contacts.ReadWrite'})
    if(!a.device_code||!a.user_code)throw Error('authorization_failed')
    attempt={mail,code:a.device_code,until:Date.now()+a.expires_in*1000,interval:(a.interval||5)*1000,next:0}
    return {code:a.user_code,url:'https://microsoft.com/devicelogin'}
  }
  async function poll(){
    const a=attempt
    if(!a||Date.now()>=a.until)throw Error('authorization_failed')
    if(a.next>Date.now())return
    a.next=Date.now()+a.interval
    const data=await post('token',{grant_type:'urn:ietf:params:oauth:grant-type:device_code',device_code:a.code})
    if(data.error==='slow_down')a.interval+=5000
    if(data.error||a!==attempt)return
    attempt=undefined
    if(!data.access_token||!data.refresh_token)throw Error('authorization_failed')
    if(a.mail){
      // Claims come directly from Microsoft's TLS token endpoint, never the renderer.
      const claims=JSON.parse(Buffer.from(data.id_token.split('.')[1],'base64url'))
      const email=(claims.email||claims.preferred_username||'').trim().toLowerCase()
      if(claims.aud!==clientId||!/^\S+@[^@\s]+\.\S+$/.test(email))throw Error('identity_failed')
      return {email,oauth:{provider:'microsoft',accessToken:data.access_token,refreshToken:data.refresh_token,
        expiresAt:Date.now()+data.expires_in*1000,secret:randomBytes(32).toString('hex')}}
    }
    const auth=tokens(data)
    const user=await send(auth,'?$select=id,mail,userPrincipalName')
    if(!user.id||!(user.mail||user.userPrincipalName))throw Error('identity_failed')
    return {...auth,label:user.mail||user.userPrincipalName,remote:user.id}
  }
  function tokens(data,prev){
    return {...prev,access:data.access_token,refresh:data.refresh_token||prev?.refresh,expires:Date.now()+data.expires_in*1000}
  }
  async function send(auth,path,method='GET',body,zone='UTC',version){
    const url=new URL(path.startsWith('https://')?path:root+path)
    if(url.origin!=='https://graph.microsoft.com'||!url.pathname.startsWith('/v1.0/'))throw Error('invalid_request')
    if(!/^[\w+./-]+$/.test(zone))throw Error('invalid_request')
    new Intl.DateTimeFormat('en',{timeZone:zone})
    const response=await request(url.href,{method,redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{...(version?{'If-Match':version}:{}),Authorization:'Bearer '+auth.access,'Content-Type':'application/json',Prefer:'outlook.timezone="'+zone+'", outlook.body-content-type="text"'},
      body:body?JSON.stringify(body):undefined})
    if(!response.ok)throw Error(response.status===401?'configuration_required':'operation_failed')
    return response.status===204?{}:response.json()
  }
  async function perform(auth,save,action,input){
    if(auth.expires<Date.now()+120000){
      const data=await post('token',{grant_type:'refresh_token',refresh_token:auth.refresh})
      if(!data.access_token)throw Error('authorization_failed')
      auth=tokens(data,auth)
      save(auth)
    }
    const [kind,verb]=action.split(':')
    const {body:b,query:q,timezone:zone='UTC'}=input
    async function all(path){
      const rows=[]
      while(path){
        const result=await send(auth,path,'GET',null,zone)
        rows.push(...result.value)
        path=result['@odata.nextLink']
        if(path&&rows.length>=10000)throw Error('too_many_results')
      }
      return rows
    }
    const calendars=async()=> (await all('/calendars?$select=id,name,canEdit')).map(c=>({id:c.id,name:c.name,readOnly:!c.canEdit}))
    if(kind==='calendars')return calendars()
    if(kind==='books')return [{id:'default',name:'Outlook'}]
    const contacts=kind==='contacts'
    const contact=c=>({id:c.id,version:c['@odata.etag'],bookId:'default',name:c.displayName,company:c.companyName,title:c.jobTitle,note:c.personalNotes,
      emails:(c.emailAddresses||[]).map(x=>x.address),phones:[...(c.businessPhones||[]),...(c.homePhones||[]),c.mobilePhone].filter(Boolean)})
    const event=(e,calendarId)=>({id:e.id,version:e['@odata.etag'],calendarId,title:e.subject,start:adjust(e.start.dateTime),end:adjust(e.end.dateTime),allDay:e.isAllDay,description:e.body?.content})
    if(verb==='list'||verb==='search'){
      if(contacts){
        const items=(await all('/contacts?$select='+fields)).map(contact)
        return verb==='list'?items:items.filter(c=>[c.name,...c.emails].join(' ').toLowerCase().includes(input.search.toLowerCase()))
      }
      if(!q?.start||!q.end||!(Date.parse(q.end)>Date.parse(q.start))||Date.parse(q.end)-Date.parse(q.start)>90*86400000)throw Error('invalid_request')
      const range=new URLSearchParams({startDateTime:new Date(Date.parse(q.start)-86400000).toISOString(),endDateTime:new Date(Date.parse(q.end)+86400000).toISOString()})
      const rows=[]
      for(const c of await calendars()){
        for(const e of await all('/calendars/'+id(c.id)+'/calendarView?'+range))rows.push(event(e,c.id))
      }
      return rows.filter(e=>e.start<q.end&&e.end>q.start)
    }
    const path=contacts?'/contacts':'/calendars/'+id(b?.calendarId||q?.calendarId)+'/events'
    if(verb==='delete'){await send(auth,path+'/'+id(input.id),'DELETE',undefined,zone,input.version);return {id:input.id}}
    if(!contacts&&q?.from&&q.from!==b.calendarId)throw Error('unsupported')
    const body=contacts?{displayName:b.name,emailAddresses:b.emails.map(address=>({address})),companyName:b.company,jobTitle:b.title,personalNotes:b.note}:
      {subject:b.title,body:{contentType:'text',content:b.description||''},start:{dateTime:b.start,timeZone:zone},end:{dateTime:b.end,timeZone:zone},isAllDay:!!b.allDay}
    if(contacts){
      if(verb==='create')body.businessPhones=b.phones
      else{
        const current=await send(auth,path+'/'+id(input.id)+'?$select='+fields)
        if(JSON.stringify(contact(current).phones)!==JSON.stringify(b.phones))throw Error('unsupported')
      }
    }
    if(!contacts&&verb==='update'){
      const current=await send(auth,path+'/'+id(input.id)+'?$select=body','GET',undefined,zone)
      if(current['@odata.etag']!==input.version)throw Error('stale_revision')
      if((current.body?.content||'').replaceAll('\r\n','\n')===(b.description||'').replaceAll('\r\n','\n'))delete body.body
    }
    if(!contacts&&verb==='create')body.transactionId=b.id
    const result=await send(auth,verb==='create'?path:path+'/'+id(input.id),verb==='create'?'POST':'PATCH',body,zone,input.version)
    return contacts?contact(result):event(result,b.calendarId)
  }
  return {begin,poll,perform,configured:!!clientId}
}
