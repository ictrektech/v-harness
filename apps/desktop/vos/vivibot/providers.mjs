import { randomUUID } from 'node:crypto'

import {endpoints,validKey} from './models.mjs'
export const engines = ['OpenBot','Mesh','Zen']
function id(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500 || /^\.{1,2}$/.test(value)) throw Error('invalid')
  return encodeURIComponent(value)
}

export function validate({ engine, origin, target, org, botId = '', token }) {
  if (!engines.includes(engine) && engine!=='VOS') throw Error('invalid')
  if (Object.hasOwn(endpoints,engine)) {
    if(!validKey(token)) throw Error('invalid')
    id(target)
    return {engine,origin:endpoints[engine],target,token}
  }
  let url
  try { url = new URL(origin) } catch { throw Error('invalid') }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) throw Error('invalid')
  if (typeof token !== 'string' || !/^[!-~]{1,8192}$/.test(token)) throw Error('invalid')
  if(engine==='VOS' && (!engines.includes(target)||url.protocol!=='https:'))throw Error('invalid')
  id(target)
  if (engine === 'OpenBot') { id(org); if (botId) { id(botId); if (botId.length>200) throw Error('invalid') } }
  return { engine, botId, origin: url.origin, target, org: engine === 'OpenBot' ? org : '', token }
}

export async function exchange(config, state, text, allowed, signal, transport = fetch) {
  const { engine, origin, target, org, botId = '', token } = validate(config)
  if(Object.hasOwn(endpoints,engine)) throw Error('invalid')
  const call = async (path, body) => {
    if (!allowed()) throw Error('blocked')
    const response = await transport(origin + path, {
      method: body ? 'POST' : 'GET', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    if (!response.ok) throw Error('HTTP ' + response.status)
    if (Number(response.headers.get('content-length')) > 4000000) throw Error('size')
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      if ((size += chunk.length) > 4000000) throw Error('size')
      chunks.push(chunk)
    }
    return JSON.parse(Buffer.concat(chunks).toString())
  }
  if (text !== undefined && (typeof text !== 'string' || !text.trim() || text.length > 16000)) throw Error('invalid')
  if (engine === 'VOS') {
    const base='/app/com.ictrek.vivibot/api/tasks'
    const task=text ? await call(base,{device:target,text,requestId:randomUUID()}) : await call(base+'/'+id(state.id))
    id(task.id)
    return {id:task.id,pending:!!text||task.status==='working',reply:task.output,failed:!text&&task.status!=='completed'&&task.status!=='working'}
  }
  const base = '/api/v2/organizations/' + id(org) + '/conversations/' + id(target) + '/messages'
  if (text) {
    const messageId = randomUUID()
    const sent = await call(base,{id:messageId,text,...(botId ? {botId} : {})})
    if (sent.id !== undefined && sent.id !== messageId) throw Error('invalid receipt')
    if (!sent.id && typeof sent.queued !== 'boolean') throw Error('invalid receipt')
    return {id:messageId,pending:true}
  }
  const {messages,nextCursor} = await call(base + '?after=' + id(state.id) + (botId ? '&botId='+id(botId) : ''))
  if (!Array.isArray(messages) || nextCursor) throw Error('ambiguous reply')
  const answers = []
  for (const item of messages.reverse()) {
    if (item.role !== 'bot') {
      if (!answers.length) throw Error('interrupted')
      break
    }
    answers.push(item)
  }
  return {id:state.id, pending:!answers.length || answers.some(m=>!['completed','failed'].includes(m.status)),
    failed:answers.some(m=>m.status === 'failed'),reply:answers.map(m=>m.text).join('\n')}
}
