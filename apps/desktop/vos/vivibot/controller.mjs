import {models,complete,endpoints} from './models.mjs'
import { engines, exchange, validate } from './providers.mjs'
import { setTimeout as sleep } from 'node:timers/promises'

export function controller({load,save,allowed,notify,host,transport,delay=2000}) {
  const active = new Map()
  const names = [...(host ? ['Local'] : []), ...engines.map(e=>'VOS-'+e), ...engines]
  const read = engine => {
    if (!names.includes(engine)) throw Error('invalid')
    return load(engine) ?? {history:[],state:{}}
  }
  function view(engine) {
    const {config,history,state,error} = read(engine)
    return {engine, history, busy:active.has(engine), canPause:!!state.pending && active.has(engine), paused:!!state.pending && !active.has(engine),
      error, configured:engine==='Local' || !!config,
      origin:config?.origin, org:config?.org, botId:config?.botId, target:config?.target}
  }
  async function run(engine, record, text) {
    const abort = new AbortController()
    active.set(engine,abort)
    const signal = AbortSignal.any([abort.signal,AbortSignal.timeout(660000)])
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
          ? await host(record.state,text,signal)
          : Object.hasOwn(endpoints,engine)
          ? await complete(record.config,record.history,allowed,signal,transport)
          : await exchange(record.config,record.state,text,allowed,signal,transport)
        if (!allowed()) throw Error('blocked')
        if (typeof result.reply === 'string') answer.text = result.reply.slice(0,64000)
        record.error = ''
        record.state = {...result,reply:undefined}
        if (result.failed || (!result.pending && !answer.text)) record.error='failed'
        commit()
        signal.throwIfAborted()
        if (result.pending) await sleep(delay,undefined,{signal})
        text = undefined
      } while (record.state.pending)
    } catch (e) {
      record.error = signal.aborted && record.state.pending ? 'paused' : /^HTTP \d{3}$/.test(e.message) ? e.message : 'uncertain'
      save(engine,record)
    } finally {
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
    if (command==='forget') save(engine,null)
    else if (command==='configure' && engine!=='Local') {
      if(engine==='OpenBot' && !data.token && record.config?.origin===data.origin && record.config?.org===data.org)
        data={...data,token:record.config.token}
      if(Object.hasOwn(endpoints,engine) && !data.token)data={...data,token:record.config?.token}
      const config = validate(engine.startsWith('VOS-') ? {...data,engine:'VOS',target:engine.slice(4)} : data)
      save(engine,{config,history:[],state:{}})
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
