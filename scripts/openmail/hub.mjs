import {microsoft,microsoftId} from './graph.mjs'
import { randomUUID, randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { chmodSync } from 'node:fs'

const groups = ['contacts', 'events', 'tasks']
export const hubActions = [
  'sources:list', 'inbox:list', 'inbox:read', 'inbox:search', 'inbox:suggestions',
  'contacts:merge', 'contacts:search', 'calendars:list', 'books:list',
  ...groups.flatMap(g => ['list', 'create', 'update', 'delete'].map(v => g + ':' + v))
]
function check(ok) { if (!ok) throw Error('invalid_request') }
function required(value) {
  check(typeof value === 'string' && value.trim() && value.length <= 4096)
  return value.trim()
}
function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(s) && Number.isFinite(Date.parse(s))
}
function localBody(group, body) {
  if (group === 'events') {
    check(body.calendarId === 'local' && validDate(body.start) && validDate(body.end) && body.end > body.start)
    return {...body, title: required(body.title)}
  }
  if (group === 'tasks') return {...body, title: required(body.title), done: body.done === true}
  check(body.bookId === 'local')
  return {...body, name: required(body.name), emails: body.emails.map(required), phones: body.phones.map(required)}
}
function cleanURL(raw) {
  if (!raw) return ''
  const u = new URL(required(raw))
  check(u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.search)
  return u.href
}
function suggestions(rows) {
  const found = new Map()
  for (const row of rows) {
    const email = row.from?.address?.toLowerCase()
    if (!email || /^(no-?reply|mailer-daemon)@/.test(email) || found.has(email)) continue
    const signature = (row.text || '').trim().split(/\r?\n/).slice(-8).join('\n')
    const phone = signature.match(/(?:手机|电话|tel|mob(?:ile)?|phone)\s*[:：]?\s*(\+?\d[\d ()-]{6,24}\d)/i)?.[1]
    const company = signature.match(/(?:公司|company)\s*[:：]\s*([^\n]{1,100})/i)?.[1]
    found.set(email, {name:row.from.name || email, emails:[email], phones:phone?[phone]:[], company})
  }
  return [...found.values()]
}

export function createHub(file, secret, api) {
  const graph=microsoft(microsoftId)
  const db = new DatabaseSync(file)
  if (file !== ':memory:' && process.platform !== 'win32') chmodSync(file, 0o600)
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS items(kind TEXT,id TEXT,data TEXT,PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,label TEXT,data BLOB);
    CREATE TABLE IF NOT EXISTS inbox(account TEXT,uid TEXT,stamp INTEGER,data TEXT,PRIMARY KEY(account,uid));
    CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(content, tokenize='trigram');`)
  const key = createHash('sha256').update('vivi-mail-sources-v1').update(secret).digest()
  function seal(id, data) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm',key,iv)
    cipher.setAAD(Buffer.from(id))
    const value = Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()])
    return Buffer.concat([iv,cipher.getAuthTag(),value])
  }
  function resolve(id) {
    const row = db.prepare('SELECT data FROM sources WHERE id=?').get(id)
    if (!row) throw Error('unknown_source')
    const data = Buffer.from(row.data)
    const cipher = createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
    cipher.setAAD(Buffer.from(id))
    cipher.setAuthTag(data.subarray(12,28))
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString())
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const value=fn(); db.exec('COMMIT'); return value }
    catch(e) { db.exec('ROLLBACK'); throw e }
  }
  let generation=0
  function invalidate(){
    generation++
    transaction(()=>db.exec('DELETE FROM search; DELETE FROM inbox;'))
  }
  function transient(e){
    return e.message==='offline'||e.name==='TimeoutError'||e.cause?.code==='ECONNRESET'
  }
  function cache(account, message) {
    const uid=String(message.id)
    const old=db.prepare('SELECT data FROM inbox WHERE account=? AND uid=?').get(account,uid)
    const item={...message,accountId:account}
    if(old && !message.text && !message.html) {
      const prev=JSON.parse(old.data)
      if(prev.messageId && prev.messageId===message.messageId) item.text=prev.text
    }
    item.text ||= message.html?.replace(/<[^>]*>/g,' ')
    delete item.html
    const {rowid}=db.prepare('INSERT INTO inbox VALUES(?,?,?,?) ON CONFLICT(account,uid) DO UPDATE SET stamp=excluded.stamp,data=excluded.data RETURNING rowid')
      .get(account,uid,Date.parse(item.date)||0,JSON.stringify(item))
    db.prepare('DELETE FROM search WHERE rowid=?').run(rowid)
    db.prepare('INSERT INTO search(rowid,content) VALUES(?,?)').run(rowid,
      [item.subject,item.from?.name,item.from?.address,item.preview,item.text].join(' '))
    return item
  }
  function local(group,verb,input) {
    if(group==='books'||group==='calendars')return [{id:'local',name:'Local'}]
    check(groups.includes(group))
    const list=()=>db.prepare('SELECT data FROM items WHERE kind=?').all(group).map(r=>JSON.parse(r.data))
    if(verb==='list'||verb==='search'){
      const q=input.query||{}
      return list().filter(x=>group==='events'?(!q.start||x.end>q.start)&&(!q.end||x.start<q.end):
        verb==='list'||JSON.stringify(x).toLowerCase().includes(required(input.search).toLowerCase()))
    }
    const id=verb==='create'?(group==='events'&&/^vivi-[0-9a-f]{32}$/.test(input.body?.id)?input.body.id:randomUUID()):required(input.id)
    const read=k=>db.prepare('SELECT data FROM items WHERE kind=? AND id=?').get(group,k)
    if(verb!=='create'&&!read(id))throw Error('not_found')
    const remove=k=>db.prepare('DELETE FROM items WHERE kind=? AND id=?').run(group,k)
    if(verb==='delete'){remove(id);return {id}}
    let body=input.body
    if(verb==='merge'){
      const other=required(input.otherId)
      check(other!==id && read(other))
      const a=JSON.parse(read(id).data), b=JSON.parse(read(other).data)
      body={...b,...Object.fromEntries(Object.entries(a).filter(([,v])=>typeof v!=='string'||v.trim())),emails:[...new Set([...a.emails,...b.emails])],phones:[...new Set([...a.phones,...b.phones])],
        note:[a.note,b.note].filter(Boolean).join('\n')}
      remove(other)
    }
    const item={...localBody(group,body),id}
    db.prepare('INSERT OR REPLACE INTO items VALUES(?,?,?)').run(group,id,JSON.stringify(item))
    return item
  }
  async function run(action,input={},ui=false) {
    if(ui && action==='microsoft:status')return graph.configured
    if(ui && action==='microsoft:start')return graph.begin(input.mail===true)
    if(ui && action==='microsoft:poll'){
      const auth=await graph.poll()
      if(!auth)return null
      if(auth.oauth){
        await api('oauth/google','POST',auth)
        return {id:'mail:'+auth.email,label:auth.email}
      }
      const id='graph:'+createHash('sha256').update(auth.remote).digest('hex')
      db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?)').run(id,auth.label,seal(id,auth))
      return {id,label:auth.label}
    }
    if(ui && action==='contacts:import'){
      check(Array.isArray(input.cards)&&input.cards.length>0&&input.cards.length<=500)
      return transaction(()=>input.cards.map(body=>local('contacts','create',{body})).length)
    }
    if(ui && action==='sources:add'){
      const id='dav:'+randomUUID(), label=required(input.label)
      const caldav=cleanURL(input.caldav),carddav=cleanURL(input.carddav)
      check(caldav||carddav)
      const username=required(input.username)
      check(typeof input.password==='string' && input.password)
      db.prepare('INSERT INTO sources VALUES(?,?,?)').run(id,label,seal(id,{caldav,carddav,username,email:username,password:input.password}))
      return {id,label}
    }
    if(ui && action==='sources:remove'){
      check(db.prepare('DELETE FROM sources WHERE id=?').run(required(input.sourceId)).changes===1)
      return {ok:true}
    }
    if(ui && action==='inbox:extract'){
      const email=required(input.accountId)
      check((await api('_auth/session')).user?.mailboxes.some(a=>a.email===email))
      return api('ai/extract','POST',{id:required(input.id),zone:required(input.timezone)},email)
    }
    check(hubActions.includes(action))
    const [group,verb]=action.split(':')
    const source=input.sourceId
    if(source==='local' && group!=='inbox' && group!=='sources')return transaction(()=>local(group,verb,ui?input:{...input,body:input.body&&{...input.body,id:undefined}}))
    const epoch=generation
    const accounts=((await api('_auth/session')).user?.mailboxes||[]).map(a=>a.email)
    check(epoch===generation)
    if(action==='sources:list')return [
      {id:'local',label:'Local',type:'local'},
      ...accounts.map(email=>({id:'mail:'+email,label:email,type:'mail'})),
      ...db.prepare('SELECT id,label FROM sources').all().map(row=>{
        if(row.id.startsWith('graph:'))return {...row,type:'graph',calendar:true,contacts:true}
        const s=resolve(row.id)
        return {...row,type:'dav',calendar:!!s.caldav,contacts:!!s.carddav}
      })]
    if(group==='inbox'){
      const ids=input.accountId?[input.accountId]:input.cursors?Object.keys(input.cursors):accounts
      check(ids.every(id=>accounts.includes(id)))
      if(verb==='read'){
        const account=required(input.accountId), uid=required(input.id)
        check(!/^\.+$/.test(uid))
        try {
          const item=await api('messages/'+encodeURIComponent(uid)+'?folder=INBOX&peek=1','GET',undefined,account)
          check(epoch===generation)
          return transaction(()=>cache(account,item))
        } catch(e) {
          if(epoch!==generation||!transient(e))throw e
          const r=db.prepare('SELECT data FROM inbox WHERE account=? AND uid=?').get(account,uid)
          if(!r)throw e
          return {...JSON.parse(r.data),cached:true}
        }
      }
      if(verb==='list'){
        const pages=await Promise.all(ids.map(async account=>{
          try {
            const cursor=input.cursors?.[account]
            const page=await api('messages?folder=INBOX'+(cursor?'&before='+encodeURIComponent(cursor):''),'GET',undefined,account)
            check(epoch===generation)
            return {account,cursor:page.cursor,items:transaction(()=>page.messages.map(m=>cache(account,m)))}
          } catch(e) {
            if(epoch!==generation||!transient(e))return {account,failed:true,items:[]}
            return {account,offline:true,items:db.prepare('SELECT data FROM inbox WHERE account=? ORDER BY stamp DESC LIMIT 50').all(account).map(r=>JSON.parse(r.data))}
          }
        }))
        return {messages:pages.flatMap(p=>p.items).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)),
          failed:pages.filter(p=>p.failed).map(p=>p.account),offline:pages.filter(p=>p.offline).map(p=>p.account),cursors:Object.fromEntries(pages.filter(p=>p.cursor).map(p=>[p.account,p.cursor]))}
      }
      const q=verb==='search'?required(input.search):''
      const where=q.length>=3?'search MATCH ?':'instr(lower(content),lower(?))>0'
      const rows=db.prepare('SELECT data FROM inbox JOIN search ON search.rowid=inbox.rowid WHERE account IN (SELECT value FROM json_each(?)) AND '+where+' ORDER BY stamp DESC LIMIT 500')
        .all(JSON.stringify(ids),q.length>=3?'"'+q.replaceAll('"','""')+'"':q).map(r=>JSON.parse(r.data))
      return verb==='suggestions'?suggestions(rows):rows
    }
    check(['calendars','books','events','contacts'].includes(group)&&verb!=='merge')
    if(['update','delete'].includes(verb)){
      const version=required(input.version)
      check(/^(W\/)?"[^"\r\n]+"$/.test(version) && (source?.startsWith('graph:')||!version.startsWith('W/')))
    }
    if(source?.startsWith('graph:'))return graph.perform(resolve(source),auth=>{
      if(!db.prepare('UPDATE sources SET data=? WHERE id=?').run(seal(source,auth),source).changes)throw Error('unknown_source')
    },action,input)
    const manual=source?.startsWith('dav:')
    if(manual){
      const s=resolve(source)
      check(['calendars','events'].includes(group)?s.caldav:s.carddav)
    } else check(source?.startsWith('mail:')&&accounts.includes(source.slice(5)))
    let path=group
    if(['update','delete'].includes(verb)){
      const id=required(input.id)
      check(!/^\.+$/.test(id))
      path+='/'+encodeURIComponent(id)
    }
    const query=new URLSearchParams(input.query)
    const method={list:'GET',search:'GET',create:'POST',update:group==='contacts'?'PUT':'PATCH',delete:'DELETE'}[verb]
    const result=await api(path+(query.size?'?'+query:''),method,['POST','PUT','PATCH'].includes(method)?input.body:undefined,
      manual?source:source.slice(5),input.timezone,input.version)
    return verb==='search'?result.filter(c=>[c.name,...c.emails].some(t=>t.toLowerCase().includes(required(input.search).toLowerCase()))):result
  }
  return {run,resolve,invalidate,close:()=>db.close()}
}
