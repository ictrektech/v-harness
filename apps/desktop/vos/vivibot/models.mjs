export const endpoints = Object.freeze({Mesh:'https://token.ictrek.com',Zen:'https://opencode.ai'})
const path = engine => engine==='Mesh'?'/v1':'/inference/openai/v1'
export function validKey(token) {
  return typeof token==='string' && /^[!-~]{1,8192}$/.test(token)
}
async function call(engine,token,resource,signal,transport,body) {
  if (!Object.hasOwn(endpoints,engine) || !validKey(token)) throw Error('invalid')
  const headers={'Content-Type':'application/json'}
  if(engine!=='Zen'||body)headers.Authorization='Bearer '+token
  const response=await transport(endpoints[engine]+path(engine)+resource,{
    method:body?'POST':'GET',headers,body:body&&JSON.stringify(body),
    redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(body?120000:15000)])
  })
  if (!response.ok) throw Error('HTTP '+response.status)
  let size=0
  const chunks=[]
  for await (const chunk of response.body){
    if ((size+=chunk.length)>8000000)throw Error('size')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
export async function models(engine,token,signal,transport=fetch){
  const {data}=await call(engine,token,'/models',signal,transport)
  if(!Array.isArray(data))throw Error('catalogue')
  return data.filter(m=>typeof m?.id==='string' && m.id.length>0 && m.id.length<=500 && (engine==='Mesh'
    ? m.status==='active' && m.protocols?.includes('openai.chat')
    : m.api?.['chat-completions']!=null && m.cost?.text?.input?.price===0 && m.cost?.text?.output?.price===0))
    .map(m=>m.id)
}
export async function complete({engine,token,target},history,allowed,signal,transport=fetch){
  if(!allowed()||!(await models(engine,token,signal,transport)).includes(target)||!allowed()) throw Error('unavailable')
  const messages=history.filter(m=>m.text).slice(-11).map(m=>({role:m.user?'user':'assistant',content:m.text}))
  const result=await call(engine,token,'/chat/completions',signal,transport,{model:target,messages,stream:false})
  const reply=result?.choices?.[0]?.message?.content
  if(typeof reply!=='string'||!reply.trim())throw Error('empty')
  return {reply}
}
