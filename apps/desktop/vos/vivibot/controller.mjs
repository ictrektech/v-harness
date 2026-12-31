import {randomUUID} from 'node:crypto'
import {models,complete,endpoints} from './models.mjs'
import { engines, exchange, validate } from './providers.mjs'
import { setTimeout as sleep } from 'node:timers/promises'

export function controller({load,save,allowed,notify,host,transport,delay=500}) {
  const active = new Map()
  const live = new Map()
  const names = [...(host ? ['Local'] : []), ...engines.map(e=>'VOS-'+e), ...engines]
  const read = engine => {
    if (!names.includes(engine)) throw Error('invalid')
    return load(engine) ?? {history:[],state:{}}
  }
  function view(engine) {
    const {config,history,state,error,archive=[],chatId} = read(engine)
    const summary=(id,items)=>({id,title:items.find(m=>m.user)?.text.slice(0,100)||''})
    const chats=archive.map(row=>summary(row.id,row.history))
    if(history.length)chats.unshift({...summary(chatId||'active',history),active:true})
    return {engine, history, partial:live.get(engine)?.text, thinking:live.get(engine)?.thinking, chats, chatId:chatId||'active', busy:active.has(engine), canPause:!!state.pending && active.has(engine), paused:!!state.pending && !active.has(engine),
      error, configured:engine==='Local' || !!config,
      origin:config?.origin, org:config?.org, botId:config?.botId, target:config?.target}
  }
  async function run(engine, record, text) {
    const abort = new AbortController()
    active.set(engine,abort)
    const signal = AbortSignal.any([abort.signal,AbortSignal.timeout(660000)])
    let timer, last=0
    const publish=()=>{
      timer=undefined
      if(signal.aborted||active.get(engine)!==abort||!allowed())return
      last=Date.now()
      notify(engine)
    }
    const progress=(value,phase)=>{
      if(phase==='thinking' && !live.has(engine) && !signal.aborted && allowed()){
        live.set(engine,{thinking:true})
        publish()
        return
      }
      if(typeof value!=='string'||!value||signal.aborted||active.get(engine)!==abort||!allowed())return
      live.set(engine,{text:value.slice(0,64000)})
      if(!timer){
        const wait=60-(Date.now()-last)
        if(wait<=0)publish()
        else timer=setTimeout(publish,wait)
      }
    }
    const commit = () => { save(engine,record); notify(engine) }
    try {
      record.error = ''
      if (text) {
        record.error = 'uncertain'
        record.history = [...record.history.slice(-98), {user:true,text},{text:''}]
        commit()
      }
      const answer = record.history.at(-1)
      do {
        const result = engine === 'Local'
          ? await host(record.state,text,signal,undefined,progress)
          : Object.hasOwn(endpoints,engine)
          ? await complete(record.config,record.history,allowed,signal,transport,progress)
          : await exchange(record.config,record.state,text,allowed,signal,transport)
        if (!allowed()) throw Error('blocked')
        if (typeof result.reply === 'string') {
          if(result.pending && result.reply.length>(live.get(engine)?.text?.length??0))progress(result.reply)
          answer.text = result.reply.slice(0,64000)
          if(result.hostOnly){
            answer.hostOnly=true
            record.history.at(-2).hostOnly=true
          }
        }
        record.error = ''
        record.state = {...result,reply:undefined}
        if (result.failed || (!result.pending && !answer.text)) record.error='failed'
        commit()
        signal.throwIfAborted()
        if (result.pending) await sleep(delay,undefined,{signal})
        text = undefined
      } while (record.state.pending)
    } catch (e) {
      const partial=live.get(engine)?.text
      if(partial && allowed() && record.history.at(-1)?.user===undefined && partial.length>record.history.at(-1)?.text.length)
        record.history.at(-1).text=partial
      record.error = signal.aborted && record.state.pending ? 'paused' : /^HTTP \d{3}$/.test(e.message) ? e.message : 'uncertain'
      save(engine,record)
    } finally {
      clearTimeout(timer)
      live.delete(engine)
      abort.abort()
      active.delete(engine)
      notify(engine)
    }
  }
  function request(command, data={}) {
    const {engine} = data
    if (!allowed()) throw Error('blocked')
    const record = read(engine)
    if(command==='models')return models(engine,data.token||record.config?.token,new AbortController().signal,transport)
    if (command==='view') return view(engine)
    if (command==='pause') {
      if (!record.state.pending) throw Error('submitting')
      active.get(engine)?.abort()
      return
    }
    if (active.has(engine)) throw Error('busy')
    if (command==='openChat') {
      if(record.state.pending || !(engine==='Local'||Object.hasOwn(endpoints,engine)&&record.config))throw Error('unavailable')
      const archive=record.archive||[]
      if(data.id&&(data.id===(record.chatId||'active')))return view(engine)
      const next=data.id?archive.find(row=>row.id===data.id):{id:randomUUID(),history:[],state:{}}
      if(!next)throw Error('missing')
      const rest=archive.filter(row=>row!==next)
      if(record.history.length)rest.unshift({id:record.chatId||randomUUID(),history:record.history,state:record.state,error:record.error})
      // Bound encrypted storage even for conversations with long tool output.
      let size=0
      const keep=[]
      for(const row of rest){
        size+=JSON.stringify(row).length
        if(keep.length>=39 || (keep.length&&size>8000000))break
        keep.push(row)
      }
      save(engine,{config:record.config,chatId:next.id,history:next.history,state:next.state,error:next.error,archive:keep})
    } else if (command==='forget') save(engine,null)
    else if (command==='configure' && engine!=='Local') {
      if(engine==='OpenBot' && !data.token && record.config?.origin===data.origin && record.config?.org===data.org)
        data={...data,token:record.config.token}
      if(Object.hasOwn(endpoints,engine) && !data.token)data={...data,token:record.config?.token}
      const config = validate(engine.startsWith('VOS-') ? {...data,engine:'VOS',target:engine.slice(4)} : data)
      if(!record.config||Object.keys(config).some(k=>record.config[k]!==config[k])){
        if(Object.hasOwn(endpoints,engine)&&(record.history.length||record.archive?.length)&&data.resetHistory!==true)throw Error('confirm')
        save(engine,{config,history:[],state:{},chatId:randomUUID()})
      }
    } else if (command==='send' && (engine==='Local' || record.config) && !record.state.pending &&
        typeof data.text==='string' && data.text.trim() && data.text.length<=16000) {
      void run(engine,record,data.text.trim()).catch(()=>notify(engine))
    } else if (command==='resume' && record.state.pending) {
      void run(engine,record).catch(()=>notify(engine))
    } else throw Error('invalid')
    return view(engine)
  }
  return {request,stop(){for(const a of active.values()) a.abort()}}
}
