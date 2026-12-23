// Render a locally approved draft separately from the mailbox content.
const base=useRuntimeConfig().app.baseURL
const ipcRenderer={
  async invoke(name,...args) {
    const response=await fetch(base+'vivi-review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,args})})
    if(!response.ok)throw Error('Review failed')
    return response.json()
  }
}
let host, shadow, active
const urls = []
function render(item) {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
  active = item
  if (!host) {
    host = document.createElement('aside')
    shadow = host.attachShadow({ mode: 'closed' })
    document.body.append(host)
  }
  shadow.replaceChildren()
  host.hidden = !item
  if (!item) return
  const { zh, phase, mail, id } = item
  const add = (tag, text = '') => {
    const element = document.createElement(tag)
    element.textContent = text
    shadow.append(element)
    return element
  }
  add('style', `
    :host { position:fixed; right:18px; bottom:18px; z-index:2147483646;
      width:min(460px,90vw);max-height:80vh;overflow:auto;box-sizing:border-box;
      padding:20px;border-radius:16px;box-shadow:0 8px 50px #0003;
      font:14px/1.6 system-ui;color-scheme:light dark;color:CanvasText;background:Canvas;
      border:1px solid #8885;overflow-wrap:anywhere; -webkit-app-region:no-drag }
    strong {display:block;font-size:16px;margin-bottom:12px}
    pre {white-space:pre-wrap;font:inherit;border-block:1px solid #8884;padding:12px 0}
    button,input,select {font:inherit;border:1px solid #8886;border-radius:8px;padding:6px 14px;background:transparent;color:inherit}
    input,select {width:100%;box-sizing:border-box;margin:12px 0}
    button {cursor:pointer;margin-right:8px}button:last-child {background:#2362c2;color:white}
  `)
  const labels = {approval:['允许本次邮箱操作？','Allow this mail action?'],setup:['需要配置发件邮箱','Set up a sender'],writing:['正在起草','Writing'],review:['请核对后发送','Review before sending'],
    scheduled:['已定时发送','Scheduled'],sending:['正在发送','Sending'],sent:['已发送','Sent'],cancelled:['已取消发送','Cancelled'],
    failed:['发送结果未知，请检查已发送邮件','Send unconfirmed. Check Sent.'],
    credentials:['请在本机输入邮箱授权码或密码','Enter the app password on this device']}
  add('strong','Agent · '+labels[phase][zh?0:1])
  let sender
  if (phase === 'setup') {
    add('p',zh?'请先配置邮箱地址、登录用户名和密码或客户端授权码。请勿在聊天中输入密码。':'Set up your email address, login and password or app password in Mail. Never enter passwords in chat.')
    if (item.addr) add('p',item.addr)
    add('button',zh?'稍后':'Later').onclick = () => { host.hidden = true }
    add('button',item.accountId?(zh?'检查账户':'Check account'):(zh?'添加邮箱账户':'Add account')).onclick = () => {
      host.hidden = true
      location.assign(base+'login?add=1')
    }
    return
  }
  if (mail) {
    if (phase === 'review') {
      if (item.senders.length === 1) {
        const only = item.senders[0]
        add('div',(zh?'发件人　':'From  ')+(only.label ? only.label+' · '+only.email : only.email))
        sender = { value: only.id }
      } else {
        add('div',zh?'请选择并确认本次发件账户':'Select the sending account for this message')
        sender = add('select')
        sender.setAttribute('aria-label',zh?'发件邮箱':'Sending account')
        sender.add(new Option(zh?'选择发件邮箱':'Choose sender',''))
        for (const a of item.senders) sender.add(new Option(a.label ? a.label+' · '+a.email : a.email,a.id))
        if (item.from && item.senders.some(a=>a.id===item.from)) sender.value = item.from
      }
    } else add('div',(zh?'发件人　':'From  ')+(item.from || (zh?'发送前选择':'Choose before sending')))
    for (const [key,label] of [['to',zh?'收件人':'To'],['cc',zh?'抄送':'Cc'],['bcc',zh?'密送':'Bcc']])
      if (mail[key].length) add('div',label+'　'+mail[key].map(a=>a.address).join(', '))
    if(mail.sendAt)add('div',(zh?'定时发送　':'Scheduled for ')+new Date(mail.sendAt).toLocaleString())
    add('b',mail.subject)
    add('pre',mail.bodyText)
    if(mail.readReceipt)add('b',zh?'请求已读回执':'Request read receipt')
    for(const file of mail.attachments)add('div',file.filename+' · '+Math.ceil(file.size/1024)+' KB')
    if (mail.archive) {
      const size = n => n < 1048576 ? Math.ceil(n/1024)+' KB' : (n/1048576).toFixed(1)+' MB'
      add('b',mail.archive.name+' · '+size(mail.archive.size))
      add('style',`
        details {border-bottom:1px solid #8883;padding:8px 0}
        details:last-of-type {margin-bottom:16px}
        summary {cursor:pointer;font-size:13px}
        details>div {overflow:auto;max-height:40vh}
        table {border-collapse:collapse;font-size:12px;white-space:nowrap}
        td {border:1px solid #8884;padding:4px 8px}
        img,iframe {width:100%;border:0} iframe {height:38vh}
        a {color:LinkText} button:disabled {opacity:.5;cursor:default}
      `)
      for (const [index,file] of mail.archive.files.entries()) {
        const row = add('details')
        const label = document.createElement('summary')
        label.textContent = file.name+' · '+size(file.size)
        const panel = document.createElement('div')
        row.append(label,panel)
        row.ontoggle = async () => {
          if (!row.open || panel.hasChildNodes()) return
          panel.textContent = zh?'正在读取…':'Loading…'
          try {
            const data = await ipcRenderer.invoke('mail:file',item.draftId,index)
            if (!row.isConnected) return
            const bytes = Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0))
            const ext = file.name.split('.').pop().toLowerCase()
            const mime = {pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}[ext]
            const url = URL.createObjectURL(new Blob([bytes],{type:mime||'application/octet-stream'}))
            urls.push(url)
            const link = document.createElement('a')
            link.href = url
            link.download = file.name
            link.textContent = zh?'下载原文件':'Download original'
            panel.replaceChildren(link)
            if (data.sheet) {
              const parse = xml => new DOMParser().parseFromString(xml,'application/xml')
              const strings = [...parse(data.strings||'<sst/>').getElementsByTagNameNS('*','si')].map(x=>x.textContent)
              const table = document.createElement('table')
              for (const r of parse(data.sheet).getElementsByTagNameNS('*','row')) {
                const tr = table.insertRow()
                for (const c of r.getElementsByTagNameNS('*','c')) {
                  const col = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0]||''
                  const number = [...col].reduce((n,ch)=>26*n+ch.charCodeAt(0)-64,0)
                  if (number>100 || table.rows.length>1000) throw Error()
                  while (tr.cells.length+1<number) tr.insertCell()
                  const text = c.querySelector('v,is')?.textContent||''
                  tr.insertCell().textContent = c.getAttribute('t')==='s'?strings[Number(text)]:
                    text || (c.querySelector('f')?'='+c.querySelector('f').textContent:'')
                }
              }
              panel.append(table)
            } else if (mime) {
              const view = document.createElement(ext==='pdf'?'iframe':'img')
              view.title = file.name
              view.src = ext==='pdf'?url:'data:'+mime+';base64,'+data.base64
              panel.append(view)
            } else if (['xml','txt','csv'].includes(ext)) {
              const pre = document.createElement('pre')
              pre.textContent = new TextDecoder().decode(bytes)
              panel.append(pre)
            }
          } catch { panel.append(zh?' 预览不可用，请核对原件。':' Preview unavailable. Check the original.') }
        }
      }
    }

  } else add('pre',item.detail)
  const answer = result => void ipcRenderer.invoke('mail:answer',id,result)
  if (id) {
    add('button',zh?'取消':'Cancel').onclick = () => answer(null)
    const confirm = add('button',phase==='approval'?(zh?'允许一次':'Allow once'):(zh?'确认发送':'Send'))
    if (sender && sender.tagName === 'SELECT') {
      confirm.disabled = !sender.value
      sender.onchange = () => { confirm.disabled = !sender.value }
    }
    confirm.onclick = () => {
      if (sender) return sender.value && answer(sender.value)
      answer(true)
    }
  } else add('button',zh?'收起':'Hide').onclick = () => {
    shadow.replaceChildren(shadow.querySelector('style'))
    add('button',zh?'查看邮件':'Show message').onclick = () => render(active)
  }
}
let revision = -1
const isZh=()=>document.documentElement.lang.startsWith('zh')
window.addEventListener('vivi-language',()=>{
  if(active)render({...active,zh:isZh()})
})
async function poll() {
  try {
    const change = await ipcRenderer.invoke('state',revision)
    if(change){
      revision=change.revision
      render(change.item && {...change.item,zh:isZh()})
    }
  } catch {} finally {setTimeout(poll,document.hidden?3000:750)}
}
void poll()
