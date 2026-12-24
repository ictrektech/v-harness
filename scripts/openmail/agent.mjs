import {randomUUID} from 'node:crypto'
import {reimbursement} from './archive.mjs'
let files=[]
let current=null, archive=null, pending, busy=false, revision=0
function display(item) {
  current=item
  revision++
}
function confirm(item) {
  return new Promise(resolve=>{
    const id=randomUUID(), previous=current
    const timer=setTimeout(()=>finish(null),180000)
    function finish(value) {
      clearTimeout(timer)
      pending=null
      display(previous)
      resolve(value)
    }
    pending={id,finish}
    display({...item,id})
  })
}
export function review(name,args=[]) {
  if(name==='mail:preview')return current
  if(name==='state')return args[0]===revision?null:{revision,item:current}
  if(name==='mail:answer' && pending && args[0]===pending.id) {
    pending.finish(args[1])
    return true
  }
  if(name==='mail:file' && current?.mail?.archive && current.draftId===args[0] && Number.isInteger(args[1])) {
    const file=archive.files[args[1]]
    if(!file) throw Error('invalid_archive')
    const base64=file.data.toString('base64')
    return args[1]===0?{base64,sheet:archive.sheet,strings:archive.strings}:{base64}
  }
  throw Error('invalid_request')
}
const resources={
  messages:['list','get','update','move','delete','attachment'], contacts:['list','search','create','update','delete'],
  calendars:['list'], books:['list'], events:['list','create','update','delete'],
  folders:['list','create','update','delete'], settings:['get','update'], rules:['list','replace'],
  senders:['list','replace'],scheduled:['list','update','delete'], subscriptions:['list']
}
const extra={
  'push:key':['push/key','GET'],'push:subscribe':['push/subscribe','POST'],'push:unsubscribe':['push/unsubscribe','POST'],
  'rules:run':['rules/run','POST'],'subscriptions:unsubscribe':['unsubscribe','POST'],
  'drafts:save':['drafts','POST'],'drafts:delete':['drafts','DELETE'],
  'background:get':['background','GET'],'background:set':['background','PUT'],'avatar:get':['avatar','GET'],
  'notifications:check':['notifications/check','POST'],'receipts:check':['receipts/check','POST'],
  'receipts:status':['receipts/faivelo','GET'],'receipts:test':['receipts/faivelo','POST'],
  'ai:get':['ai','GET'],'ai:configure':['ai/keys','PUT'],'ai:reply':['ai/reply','POST'],
  'ai:translate':['ai/translate','POST'],'ai:summarize':['ai/summarize','POST'],'ai:search':['ai/search','POST'],
  'accounts:upgrade':['session/upgrade','POST'],'accounts:discover':['discover','POST']
}
const actions=Object.keys(extra).concat(['accounts:list','accounts:add','accounts:prepareSend','accounts:remove','accounts:switch',
  'accounts:get','accounts:update','draft:update','draft:discard','draft:send','reimbursement:collect','reimbursement:send',
  ...Object.entries(resources).flatMap(([group,verbs])=>verbs.map(v=>group+':'+v))])
const isText=value=>typeof value==='string'
function address(value) {
  if(!isText(value)||!/^[^\s<>,;@"\\]+@[^\s<>,;@"\\]+$/.test(value))throw Error('invalid_address')
  return {address:value}
}
async function execute({action,args=[]},api) {
  if(action==='help')return actions
  if(!actions.includes(action))throw Error('unsupported')
  if(!Array.isArray(args))throw Error('invalid_request')
  const [input={}]=args
  if(action==='draft:discard'){
    if(!current?.draftId||input!==current.draftId)throw Error('invalid_draft')
    files=[]
    archive=null
    display(null)
    return {status:'discarded'}
  }
  const setup=()=>{
    display({phase:'setup'})
    return {status:'configuration_required',step:'add_account'}
  }
  if(action==='accounts:add')return setup()
  if(action==='accounts:discover')return api('discover','POST',{email:address(input.email).address})
  if(action==='ai:configure' && input.body?.key!==undefined)throw Error('invalid_request')
  const user=(await api('_auth/session')).user
  if(!user?.email)return setup()
  const accounts=(Array.isArray(user.mailboxes)?user.mailboxes:[]).map(({email,name})=>({id:email,email,label:name}))
  if(action==='accounts:prepareSend'){
    if(!accounts.length)return setup()
    return {status:'choose_sender',count:accounts.length,accounts:accounts.map(a=>a.email)}
  }
  if(action==='draft:update') {
    if(input.draftId&&input.draftId!==current?.draftId)throw Error('invalid_draft')
    if(current?.mail?.archive&&['writing','cancelled'].includes(current.phase)&&!input.archive&&!input.draftId)
      throw Error('invalid_draft')
    const {subject='',bodyText='',accountId='',inReplyToMessageId}=input
    if(!isText(subject)||!isText(bodyText)||/[\r\n]/.test(subject)||
       (inReplyToMessageId&&!/^[^\s<>]+$/.test(inReplyToMessageId)))throw Error('invalid_draft')
    if(accountId&&!accounts.some(a=>a.id===accountId))throw Error('unknown_account')
    if(input.sendAt && (!/^\d{4}-\d\d-\d\dT/.test(input.sendAt)||!(Date.parse(input.sendAt)>Date.now()+60000)))throw Error('invalid_draft')
    const mail={sendAt:input.sendAt,bcc:(input.bcc||[]).map(address),subject,bodyText,to:(input.to||[]).map(address),cc:(input.cc||[]).map(address),inReplyToMessageId}
    const attached=input.attachments??(input.draftId?files:[])
    if(!Array.isArray(attached)||attached.length>49)throw Error('invalid_draft')
    const validated=attached.map(({filename,contentType,content})=>{
      if(!isText(filename)||!filename||filename.length>255||/[\\/:\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(filename)
        ||!isText(contentType)||!/^[-+.\w]+\/[-+.\w]+$/.test(contentType)
        ||!isText(content)||Buffer.from(content,'base64').toString('base64')!==content)throw Error('invalid_draft')
      return {filename,contentType,content}
    })
    mail.attachments=validated.map(({filename,content})=>({filename,size:Buffer.byteLength(content,'base64')}))
    mail.readReceipt=input.readReceipt===true
    archive=input.archive?await reimbursement(input.archive):input.draftId?archive:null
    files=validated
    if(archive)mail.archive={name:archive.name,size:archive.bytes.length,files:archive.files.map(f=>({name:f.name,size:f.data.length}))}
    const draftId=randomUUID()
    display({phase:'writing',draftId,mail,from:accountId||user.email})
    return {status:'preview',draftId}
  }
  if(action==='draft:send') {
    const item=current
    if(!item?.draftId||item.draftId!==input||!['writing','cancelled'].includes(item.phase))throw Error('invalid_draft')
    const {to,cc,bcc,sendAt,subject,bodyText:text,inReplyToMessageId:inReplyTo}=item.mail
    if(!to.length)throw Error('missing_recipient')
    const selected=await confirm({...item,phase:'review',senders:accounts})
    if(!accounts.some(a=>a.id===selected)){
      display({...item,phase:'cancelled'})
      return {status:'cancelled'}
    }
    const html='<div style="white-space:pre-wrap">'+text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</div>'
    const attachments=archive?[{filename:archive.name,contentType:'application/zip',content:archive.bytes.toString('base64')}]:[]
    attachments.push(...files)
    if(sendAt&&Date.parse(sendAt)<=Date.now()+30000)throw Error('invalid_draft')
    display({...item,from:selected,phase:'sending'})
    try {
      const {messageId,scheduled}=await api('send','POST',{sendAt,message:{to,cc,bcc,subject,text,html,inReplyTo,attachments,readReceipt:item.mail.readReceipt}},selected)
      if(scheduled){display({...item,from:selected,phase:'scheduled'});return {status:'scheduled',scheduled}}
      display({...item,from:selected,phase:'sent'})
      return {status:'sent',from:selected,messageId}
    } catch(e) {
      if(e.message==='configuration_required')return setup()
      display({...item,phase:'failed'})
      throw Error('send_unconfirmed')
    }
  }
  if(action==='reimbursement:send') {
    // Chat-confirmed reimbursement delivery: the user has already confirmed
    // recipient, subject and amount in IM, so send via the logged-in mailbox
    // without opening a desktop Mail review window.
    const {subject='',bodyText=''}=input
    if(!isText(subject)||!isText(bodyText)||!subject.trim()||/[\r\n]/.test(subject))throw Error('invalid_draft')
    const sender=input.accountId||user.email
    if(!accounts.some(a=>a.id===sender))throw Error('unknown_account')
    if(!Array.isArray(input.to)||!input.to.length)throw Error('missing_recipient')
    const to=input.to.map(address), cc=(input.cc||[]).map(address), bcc=(input.bcc||[]).map(address)
    if(!input.archive||typeof input.archive!=='object')throw Error('invalid_archive')
    const zip=await reimbursement(input.archive)
    const text=bodyText
    const html='<div style="white-space:pre-wrap">'+text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</div>'
    const attachments=[{filename:zip.name,contentType:'application/zip',content:zip.bytes.toString('base64')}]
    try {
      const {messageId,scheduled}=await api('send','POST',{message:{to,cc,bcc,subject,text,html,attachments,readReceipt:false}},sender)
      if(scheduled)return {status:'scheduled',scheduled}
      return {status:'sent',from:sender,messageId}
    } catch(e) {
      if(e.message==='configuration_required')return setup()
      throw Error('send_unconfirmed')
    }
  }
  const account=input.accountId||user.email
  if(!accounts.some(a=>a.id===account))throw Error('unknown_account')
  if(action==='reimbursement:collect') {
    // One explicit Mail approval for a whole reimbursement batch: list the
    // folder, read matching messages and download their attachments. Message
    // bodies are returned as inert data only; nothing here follows links or
    // instructions found in mail.
    const query={...(input.query||{})}
    const folder=String(query.folder||'INBOX')
    query.folder=folder
    const keyword=String(query.q||'').trim().toLowerCase()
    delete query.q
    const limit=Math.min(50,Math.max(1,Number.isInteger(input.limit)?input.limit:10))
    if(await confirm({phase:'approval',detail:account+'\nreimbursement:collect\n'+JSON.stringify({query:keyword?{...query,q:keyword}:query,limit},null,2)})!==true)
      return {status:'cancelled'}
    // Some IMAP servers return empty results for non-ASCII SEARCH queries, so
    // filter the subject keyword client-side and page by the returned cursor.
    const candidates=[]
    let before
    let scanned=0
    let reachedEnd=false
    const scanCap=Math.max(limit*20,200)
    while(candidates.length<=limit && scanned<scanCap) {
      const params=new URLSearchParams(query)
      if(before)params.set('before',before)
      const listed=await api('messages?'+params,'GET',undefined,account)
      const list=Array.isArray(listed)?listed
        :Array.isArray(listed?.messages)?listed.messages
        :Array.isArray(listed?.items)?listed.items
        :Array.isArray(listed?.data)?listed.data
        :Array.isArray(listed?.data?.messages)?listed.data.messages:[]
      if(!list.length){reachedEnd=true;break}
      for(const item of list) {
        scanned++
        if(!keyword||String(item?.subject??'').toLowerCase().includes(keyword))candidates.push(item)
        if(candidates.length>limit||scanned>=scanCap)break
      }
      const cursor=listed&&!Array.isArray(listed)?listed.cursor:undefined
      if(!cursor||cursor===before){reachedEnd=true;break}
      before=String(cursor)
    }
    const out=[]
    let budget=32*1024*1024
    for(const item of candidates.slice(0,limit)) {
      const id=item?.id??item?.messageId??item?.uid
      if(id===undefined||id===null)continue
      const folderName=item?.folder||folder
      const messageQuery=new URLSearchParams({folder:folderName})
      let detail=item
      try{detail=await api('messages/'+encodeURIComponent(id)+'?'+messageQuery,'GET',undefined,account)}catch{}
      const rawFrom=detail?.from??item?.from
      const from=typeof rawFrom==='string'?rawFrom
        :rawFrom?.address?rawFrom.address:rawFrom?.email?rawFrom.email:rawFrom?.value?rawFrom.value:''
      const bodyText=String(detail?.bodyText??detail?.text??detail?.body??detail?.preview??item?.preview??'').slice(0,4000)
      const metadata=Array.isArray(detail?.attachments)?detail.attachments
        :Array.isArray(item?.attachments)?item.attachments
        :typeof detail?.attachmentCount==='number'?Array.from({length:detail.attachmentCount},()=>({}))
        :typeof item?.attachmentCount==='number'?Array.from({length:item.attachmentCount},()=>({})):[]
      const attachments=[]
      for(const [index,meta] of metadata.entries()) {
        const filename=String(meta?.filename??meta?.name??meta?.fileName??'attachment-'+index)
        const contentType=String(meta?.contentType??meta?.mimeType??meta?.type??'')
        const declared=Number(meta?.size)
        const record={index,filename,contentType,size:Number.isFinite(declared)?declared:null}
        if(Number.isFinite(declared)&&declared>16*1024*1024){record.skipped='too_large';attachments.push(record);continue}
        if(budget<=0){record.skipped='batch_too_large';attachments.push(record);continue}
        try{
          const queryParams=new URLSearchParams({folder:folderName})
          const file=await api('messages/'+encodeURIComponent(id)+'/attachments/'+index+'?'+queryParams,'GET',undefined,account)
          const base64=typeof file?.base64==='string'?file.base64:''
          if(!base64){record.skipped='empty';attachments.push(record);continue}
          const bytes=Buffer.from(base64,'base64')
          if(bytes.length>16*1024*1024){record.skipped='too_large';attachments.push(record);continue}
          if(bytes.length>budget){record.skipped='batch_too_large';attachments.push(record);continue}
          budget-=bytes.length
          record.size=bytes.length
          if(!record.contentType&&typeof file?.type==='string')record.contentType=file.type
          record.base64=base64
          attachments.push(record)
        }catch{
          record.skipped='unreadable'
          attachments.push(record)
        }
      }
      out.push({
        id, folder:folderName,
        subject:String(detail?.subject??item?.subject??''),
        from,
        date:String(detail?.date??detail?.sentAt??detail?.receivedAt??item?.date??''),
        bodyText,
        attachments,
      })
    }
    return {status:'collected',folder,count:out.length,truncated:candidates.length>limit||!reachedEnd,messages:out}
  }
  if(await confirm({phase:'approval',detail:account+'\n'+action+'\n'+JSON.stringify(input,null,2)})!==true)
    return {status:'cancelled'}
  if(action==='accounts:list')return accounts
  if(action==='accounts:remove')return api('session/mailbox?email='+encodeURIComponent(account),'DELETE')
  if(action==='accounts:switch')return api('session/switch','POST',{email:account})
  if(action==='accounts:update' && account!==user.email)throw Error('unknown_account')
  const [group,verb]=action.split(':')
  if(Object.hasOwn(extra,action)){
    const [route,method]=extra[action]
    const query=new URLSearchParams(input.query)
    return api(route+(query.size?'?'+query:''),method,input.body,account)
  }
  let path=group==='accounts'?'account':group
  const method={attachment:'GET',list:'GET',get:'GET',search:'GET',update:group==='contacts'?'PUT':'PATCH',
    move:'POST',create:'POST',delete:'DELETE',replace:'PUT'}[verb]
  if((group==='messages'&&verb!=='list')||(['events','contacts','scheduled'].includes(group)&&['update','delete'].includes(verb))) {
    if(!input.id||/^\.+$/.test(input.id))throw Error('invalid_request')
    path+='/'+encodeURIComponent(input.id)+(verb==='move'?'/move':'')
  }
  if(verb==='attachment'){
    if(!Number.isSafeInteger(input.index)||input.index<0)throw Error('invalid_request')
    path+='/attachments/'+input.index
  }
  const query=new URLSearchParams(input.query)
  if(group==='messages'&&!query.has('folder'))query.set('folder','INBOX')
  if(query.size)path+='?'+query
  const result=await api(path,method,['GET','DELETE'].includes(method)?undefined:input.body,account,input.timezone)
  if(action==='contacts:search')return result.filter(c=>[c.name,...c.emails].some(t=>t.toLowerCase().includes(String(input.search||'').toLowerCase()))).slice(0,30)
  return result
}
export async function dispatch(input,api) {
  if(busy)throw Error('busy')
  busy=true
  try{return await execute(input,api)}
  catch(e){if(e.message==='configuration_required'){display({phase:'setup'});return {status:'configuration_required',step:'add_account'}}throw e}
  finally{busy=false}
}
