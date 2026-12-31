// Read-only observations about the machine ViviBot is attached to. The butler
// answers questions about its host from these facts and never guesses.

const appPattern=/^[a-zA-Z0-9._-]{1,150}$/
const maxApps=60
const maxModels=24

// The platform answers with {data:{total,data:[]}}, {data:[]} or a bare array.
export function normalizeApps(payload){
  const rows=Array.isArray(payload)?payload:Array.isArray(payload?.data)?payload.data:Array.isArray(payload?.data?.data)?payload.data.data:[]
  return rows.filter(row=>row&&typeof row==='object'&&typeof row.app_id==='string'&&appPattern.test(row.app_id)&&row.state!=='uninstalled')
    .map(row=>({id:row.app_id,name:typeof row.name==='string'?row.name.slice(0,120):'',
      version:typeof row.version==='string'?row.version.slice(0,40):'',
      state:typeof row.state==='string'?row.state.slice(0,40):''}))
    .slice(0,maxApps)
}

const persona=[
  'You are ViviBot, the butler of this user\'s VOS home.',
  'The host facts below are read-only observations of the machine you are attached to.',
  'Answer questions about this host \u2014 what is installed, which models exist, what this box can do \u2014 from those facts.',
  'If a fact is missing or unreadable, say plainly that you cannot see it instead of guessing.'
].join(' ')

export function butlerContext(facts={}){
  const {host={},apps=[],models=[],engines=[],unreachable=''}=facts
  if(unreachable)return persona+'\n\nHost facts unavailable ('+unreachable+'). Say that you cannot read this machine instead of guessing.'
  const lines=[persona]
  const label=[host.name,host.origin].filter(Boolean).join(' \u00b7 ')
  lines.push('Host: '+(label||'this VOS host')+(host.username?' \u00b7 signed in as '+host.username:''))
  if(apps.length){
    lines.push('Installed applications ('+apps.length+'):')
    for(const app of apps)
      lines.push('- '+(app.name?app.name+' ('+app.id+')':app.id)+(app.version?' \u00b7 '+app.version:'')+(app.state&&app.state!=='installed'?' \u00b7 '+app.state:''))
  } else lines.push('Installed applications: none reported by this host.')
  if(engines.length)lines.push('Linked engines: '+engines.slice(0,8).join(', '))
  if(models.length)lines.push('Chat models available here: '+models.slice(0,maxModels).join(', '))
  return lines.join('\n')
}

// Some upstreams reject a second system message, so an existing one is merged.
export function withButler(messages,context){
  if(!context)return messages
  const head=messages?.[0]
  if(head&&(head.role==='system'||head.role==='developer')){
    const content=String(head.content||'')
    if(content.includes(context))return messages
    return [{...head,content:content+'\n\n'+context},...messages.slice(1)]
  }
  return [{role:'system',content:context},...messages]
}
