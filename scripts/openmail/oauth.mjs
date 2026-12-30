import { randomBytes, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const random=()=>randomBytes(32).toString('base64url')
const scopes=['openid','email','https://mail.google.com/','https://www.googleapis.com/auth/calendar','https://www.googleapis.com/auth/contacts']
export function googleConfig(desktop) {
  if(!desktop)return
  try{
    const json=JSON.parse(readFileSync(join(homedir(),'.config/viviagent/google-desktop.json'),'utf8')).installed
    if(!json.client_id?.endsWith('.apps.googleusercontent.com')||!json.client_secret)return
    return {client_id:json.client_id,client_secret:json.client_secret}
  }catch{return}
}
export function googleLogin(config,save,request=fetch){
  let pending, status='idle'
  async function token(fields,old){
    if(!config)throw Error('configuration_required')
    const r=await request('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      body:new URLSearchParams({client_id:config.client_id,client_secret:config.client_secret,...fields})})
    if(!r.ok)throw Error('authorization_failed')
    const data=await r.json()
    if(!data.access_token||!(data.refresh_token||old?.refreshToken))throw Error('authorization_failed')
    return {provider:'google',accessToken:data.access_token,refreshToken:data.refresh_token||old.refreshToken,
      expiresAt:Date.now()+Number(data.expires_in||3600)*1000,secret:old?.secret||random()}
  }
  async function finish(params){
    if(!pending||pending.state!==params.get('state')||pending.expires<Date.now())return false
    const attempt=pending
    pending=undefined
    clearTimeout(attempt.timer)
    attempt.server?.close()
    try {
      const code=params.get('code')
      if(!code||params.has('error'))throw Error('denied')
      const oauth=await token({grant_type:'authorization_code',code,code_verifier:attempt.verifier,redirect_uri:attempt.redirect})
      const r=await request('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+oauth.accessToken},redirect:'error',signal:AbortSignal.timeout(15000)})
      if(!r.ok)throw Error('identity_failed')
      const user=await r.json()
      if(!user.email_verified||!user.email)throw Error('identity_failed')
      await save(user.email,oauth)
      status='connected'
      return true
    }catch{status='failed';return false}
  }
  async function start(){
    if(!config||status==='pending')throw Error('configuration_required')
    const a={state:random(),verifier:random(),expires:Date.now()+300000,redirect:config.redirect}
    if(!a.redirect){
      a.server=createServer(async(req,res)=>{
        const url=new URL(req.url,a.redirect)
        const ok=req.method==='GET'&&req.headers.host===new URL(a.redirect).host&&url.pathname==='/google/callback'&&await finish(url.searchParams)
        res.writeHead(ok?200:400,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
        res.end(ok?'Connected. Return to Vivi Mail.':'Sign-in failed. Return to Vivi Mail.')
      })
      await new Promise((resolve,reject)=>a.server.once('error',reject).listen(0,'127.0.0.1',resolve))
      a.redirect='http://127.0.0.1:'+a.server.address().port+'/google/callback'
    }
    pending=a
    status='pending'
    a.timer=setTimeout(()=>{if(pending===a){pending=undefined;status='expired';a.server?.close()}},300000)
    a.timer.unref()
    return 'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:config.client_id,
      redirect_uri:a.redirect,response_type:'code',scope:scopes.join(' '),state:a.state,access_type:'offline',prompt:'consent',
      code_challenge_method:'S256',code_challenge:createHash('sha256').update(a.verifier).digest('base64url')})
  }
  return {start,finish,status:()=>config?status:'unconfigured',refresh:oauth=>token({grant_type:'refresh_token',refresh_token:oauth.refreshToken},oauth)}
}
