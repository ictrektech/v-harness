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
const ICONS = {
  mail: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3.5 6 8.5 6.5L20.5 6"/></svg>',
  zip: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M10 11h2m-2 3h2"/></svg>',
  file: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
  chev: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
  close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
}
function svgSpan(markup, className) {
  const span = document.createElement('span')
  span.className = className
  span.append(document.importNode(new DOMParser().parseFromString(markup.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), 'image/svg+xml').documentElement, true))
  span.setAttribute('aria-hidden', 'true')
  return span
}
function render(item) {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
  active = item
  if (!host) {
    host = document.createElement('aside')
    host.setAttribute('aria-live', 'polite')
    shadow = host.attachShadow({ mode: 'closed' })
    document.body.append(host)
  }
  shadow.replaceChildren()
  host.classList.remove('collapsed')
  host.hidden = !item
  if (!item) return
  const { zh, phase, mail, id } = item
  const style = document.createElement('style')
  style.textContent = `
    :host { all:initial; position:fixed; right:20px; bottom:20px; z-index:2147483646;
      width:min(440px,calc(100vw - 40px)); max-height:82vh; box-sizing:border-box;
      display:flex; flex-direction:column; border-radius:14px; overflow:hidden;
      background:rgba(250,250,252,.88); backdrop-filter:saturate(180%) blur(26px); -webkit-backdrop-filter:saturate(180%) blur(26px);
      border:1px solid rgba(0,0,0,.08);
      box-shadow:0 22px 60px rgba(0,0,0,.18), 0 4px 16px rgba(0,0,0,.08), 0 0 0 .5px rgba(0,0,0,.04);
      font:13px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif;
      color:#1d1d1f; -webkit-font-smoothing:antialiased; color-scheme:light dark;
      -webkit-app-region:no-drag; animation:rise .22s cubic-bezier(.2,.8,.2,1); }
    :host(.collapsed) { width:auto; background:none; border:none; box-shadow:none; backdrop-filter:none; -webkit-backdrop-filter:none; animation:none; }
    @keyframes rise { from { opacity:0; transform:translateY(10px) } to { opacity:1; transform:none } }
    @media (prefers-reduced-motion:reduce) { :host { animation:none } }
    * { box-sizing:border-box }
    .head { display:flex; align-items:center; gap:9px; padding:14px 16px 12px; border-bottom:1px solid rgba(0,0,0,.06); flex:none }
    .head-ic { width:28px; height:28px; border-radius:8px; display:flex; align-items:center; justify-content:center;
      background:rgba(0,122,255,.1); color:#007aff; flex:none }
    .head-title { font-size:13.5px; font-weight:600; letter-spacing:-.01em; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .dot { display:inline-block; width:7px; height:7px; border-radius:50%; margin-right:7px; vertical-align:1px; background:#8e8e93 }
    .dot.sent,.dot.review { background:#34c759 } .dot.writing,.dot.sending,.dot.scheduled { background:#007aff } .dot.failed { background:#ff3b30 } .dot.approval,.dot.setup { background:#ff9500 }
    .close-btn { width:22px; height:22px; border:none; border-radius:50%; background:rgba(0,0,0,.06); color:#6e6e73; cursor:pointer;
      display:flex; align-items:center; justify-content:center; padding:0; flex:none; transition:background .15s }
    .close-btn:hover { background:rgba(0,0,0,.11); color:#1d1d1f }
    .body { padding:12px 16px 14px; overflow:auto; overscroll-behavior:contain }
    .meta { background:rgba(255,255,255,.75); border:1px solid rgba(0,0,0,.05); border-radius:10px; padding:9px 12px; margin-bottom:11px }
    .row { display:flex; align-items:baseline; gap:10px; padding:2.5px 0; font-size:12.5px }
    .k { color:#6e6e73; width:40px; flex:none; font-size:12px }
    .v { flex:1; min-width:0; overflow-wrap:anywhere; color:#1d1d1f }
    select { width:100%; margin:4px 0; padding:6px 28px 6px 10px; font:inherit; font-size:12.5px; color:#1d1d1f;
      background:rgba(0,0,0,.04); border:1px solid rgba(0,0,0,.09); border-radius:8px; appearance:none; cursor:pointer;
      background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%236e6e73' stroke-width='3'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      background-repeat:no-repeat; background-position:right 10px center }
    select:disabled,button:disabled { opacity:.45; cursor:default }
    .subject { font-size:14px; font-weight:600; margin:0 0 8px; line-height:1.45; overflow-wrap:anywhere; letter-spacing:-.01em }
    pre { margin:0 0 10px; padding:10px 12px; border-radius:10px; background:rgba(0,0,0,.035); font:inherit; font-size:12.5px; line-height:1.55;
      white-space:pre-wrap; word-break:break-word; max-height:150px; overflow:auto; color:#3a3a3c }
    .hint { font-size:11.5px; color:#6e6e73; margin:0 0 8px }
    .chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px }
    .chip { display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:#3a3a3c; background:rgba(0,0,0,.045);
      border-radius:7px; padding:4px 8px; max-width:100%; overflow-wrap:anywhere }
    .archive { border:1px solid rgba(0,0,0,.07); border-radius:11px; overflow:hidden; background:rgba(255,255,255,.72); margin-top:4px }
    .archive-head { display:flex; align-items:center; gap:8px; padding:10px 12px; background:rgba(0,0,0,.02) }
    .archive-ic { color:#007aff; display:flex; flex:none }
    .archive-name { font-weight:600; font-size:12.5px; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .size-tag { font-size:11px; font-weight:500; color:#6e6e73; background:rgba(0,0,0,.055); padding:2px 7px; border-radius:6px; flex:none }
    details { border-top:1px solid rgba(0,0,0,.06) }
    summary { list-style:none; cursor:pointer; display:flex; align-items:center; gap:8px; padding:9px 12px; font-size:12px; transition:background .15s; user-select:none }
    summary::-webkit-details-marker { display:none }
    summary:hover { background:rgba(0,0,0,.03) }
    .ext { font-size:9.5px; font-weight:700; letter-spacing:.02em; padding:3px 5px; border-radius:5px; min-width:32px; text-align:center; flex:none;
      background:rgba(52,199,89,.14); color:#248a3d }
    .ext.pdf { background:rgba(255,59,48,.12); color:#d70015 } .ext.img { background:rgba(0,122,255,.12); color:#007aff } .ext.other { background:rgba(0,0,0,.07); color:#6e6e73 }
    .file-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500 }
    .file-size { color:#6e6e73; font-size:11px; flex:none }
    .chev { color:#98989d; display:flex; flex:none; transition:transform .18s ease }
    details[open] .chev { transform:rotate(90deg) }
    .panel { padding:7px 12px 12px; max-height:40vh; overflow:auto }
    .dl-link { display:inline-flex; align-items:center; gap:4px; font-size:12px; font-weight:500; color:#007aff; text-decoration:none; margin:0 0 8px }
    .dl-link:hover { text-decoration:underline }
    .table-wrap { max-height:34vh; overflow:auto; border:1px solid rgba(0,0,0,.08); border-radius:8px }
    table { border-collapse:separate; border-spacing:0; font-size:11.5px; background:rgba(255,255,255,.9) }
    td { padding:5px 9px; border-bottom:1px solid rgba(0,0,0,.05); border-right:1px solid rgba(0,0,0,.05); white-space:nowrap; color:#1d1d1f }
    td:last-child { border-right:none } tr:last-child td { border-bottom:none } tr:nth-child(even) td { background:rgba(0,0,0,.022) }
    iframe,img { width:100%; border:0; border-radius:8px; display:block } iframe { height:34vh }
    .note { font-size:13px; color:#3a3a3c; margin:2px 0 10px; line-height:1.6 }
    .actions { display:flex; justify-content:flex-end; gap:8px; padding:12px 16px 14px; border-top:1px solid rgba(0,0,0,.06); flex:none; margin-top:auto }
    button { font:inherit }
    .btn { border-radius:8px; padding:7px 15px; font-size:13px; font-weight:500; cursor:pointer; border:1px solid rgba(0,0,0,.1);
      transition:filter .15s,background .15s,transform .06s; -webkit-app-region:no-drag }
    .btn:active:not(:disabled) { transform:scale(.97) }
    .btn:focus-visible { outline:none; box-shadow:0 0 0 3.5px rgba(0,122,255,.3) }
    .btn.secondary { background:rgba(255,255,255,.9); color:#1d1d1f }
    .btn.secondary:hover { background:rgba(245,245,247,.98) }
    .btn.primary { background:#007aff; color:#fff; border-color:transparent; box-shadow:0 1px 3px rgba(0,122,255,.25) }
    .btn.primary:hover:not(:disabled) { filter:brightness(1.07) }
    .pill { display:inline-flex; align-items:center; gap:7px; padding:9px 15px; border-radius:999px; cursor:pointer;
      background:rgba(250,250,252,.92); backdrop-filter:saturate(180%) blur(20px); -webkit-backdrop-filter:saturate(180%) blur(20px);
      border:1px solid rgba(0,0,0,.1); box-shadow:0 8px 24px rgba(0,0,0,.14); font:inherit; font-weight:500; font-size:12.5px; color:#1d1d1f }
    .pill .mail-ic { color:#007aff; display:flex }
    @media (prefers-color-scheme:dark) {
      :host { background:rgba(30,30,32,.88); border-color:rgba(255,255,255,.12); box-shadow:0 24px 64px rgba(0,0,0,.5),0 4px 16px rgba(0,0,0,.3); color:#f5f5f7 }
      .head { border-color:rgba(255,255,255,.08) }
      .head-ic { background:rgba(10,132,255,.2); color:#0a84ff }
      .close-btn { background:rgba(255,255,255,.1); color:#aeaeb2 } .close-btn:hover { background:rgba(255,255,255,.18); color:#fff }
      .meta,.archive { background:rgba(255,255,255,.05); border-color:rgba(255,255,255,.08) }
      .archive-head { background:rgba(255,255,255,.04) }
      .k,.file-size,.size-tag { color:#98989d }
      .v { color:#f5f5f7 }
      pre { background:rgba(255,255,255,.06); color:#d1d1d6 }
      .chip { background:rgba(255,255,255,.08); color:#e5e5ea }
      .ext.other { background:rgba(255,255,255,.12); color:#aeaeb2 }
      details { border-color:rgba(255,255,255,.07) } summary:hover { background:rgba(255,255,255,.05) }
      table { background:rgba(36,36,38,.95) } td { color:#f5f5f7; border-color:rgba(255,255,255,.06) } tr:nth-child(even) td { background:rgba(255,255,255,.035) }
      .note { color:#d1d1d6 }
      .actions { border-color:rgba(255,255,255,.08) }
      .btn { border-color:rgba(255,255,255,.14) }
      .btn.secondary { background:rgba(255,255,255,.12); color:#f5f5f7 } .btn.secondary:hover { background:rgba(255,255,255,.2) }
      .btn.primary { background:#0a84ff; color:#fff }
      .pill { background:rgba(36,36,38,.92); border-color:rgba(255,255,255,.14); color:#f5f5f7 }
      .dl-link { color:#0a84ff }
    }
  `
  shadow.append(style)

  const add = (tag, className, text, parent = shadow) => {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined && text !== '') element.textContent = text
    parent.append(element)
    return element
  }
  const labels = {approval:['允许本次邮箱操作？','Allow this mail action?'],setup:['需要配置发件邮箱','Set up a sender'],writing:['正在起草','Writing'],review:['请核对后发送','Review before sending'],
    scheduled:['已定时发送','Scheduled'],sending:['正在发送','Sending'],sent:['已发送','Sent'],cancelled:['已取消发送','Cancelled'],
    failed:['发送结果未知，请检查已发送邮件','Send unconfirmed. Check Sent.'],
    credentials:['请在本机输入邮箱授权码或密码','Enter the app password on this device']}

  const collapse = () => {
    host.classList.add('collapsed')
    shadow.replaceChildren(style)
    const pill = add('button', 'pill', undefined)
    pill.type = 'button'
    pill.append(svgSpan(ICONS.mail, 'mail-ic'), document.createTextNode(zh ? '查看邮件' : 'Show message'))
    pill.onclick = () => render(active)
  }

  const cardHead = () => {
    const head = add('div', 'head')
    head.append(svgSpan(ICONS.mail, 'head-ic'))
    const title = add('div', 'head-title', undefined, head)
    const dot = document.createElement('span')
    dot.className = 'dot ' + phase
    title.append(dot, document.createTextNode('Agent · ' + (labels[phase] ? labels[phase][zh ? 0 : 1] : phase)))
    if (!id) {
      const closeBtn = add('button', 'close-btn', undefined, head)
      closeBtn.type = 'button'
      closeBtn.setAttribute('aria-label', zh ? '收起' : 'Hide')
      closeBtn.append(svgSpan(ICONS.close, ''))
      closeBtn.onclick = collapse
    }
  }

  const size = n => n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
  const fileBadge = name => {
    const ext = name.split('.').pop().toLowerCase()
    const kind = ext === 'pdf' ? 'pdf' : ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? 'img' : ext === 'xlsx' ? 'xlsx' : 'other'
    const badge = document.createElement('span')
    badge.className = 'ext ' + kind
    badge.textContent = ext.slice(0, 4).toUpperCase()
    return badge
  }

  cardHead()
  const body = add('div', 'body')

  if (phase === 'setup') {
    add('p', 'note', zh ? '请先配置邮箱地址、登录用户名和密码或客户端授权码。请勿在聊天中输入密码。' : 'Set up your email address, login and password or app password in Mail. Never enter passwords in chat.', body)
    if (item.addr) add('p', 'note', item.addr, body)
    const actions = add('div', 'actions')
    add('button', 'btn secondary', zh ? '稍后' : 'Later', actions).onclick = collapse
    add('button', 'btn primary', item.accountId ? (zh ? '检查账户' : 'Check account') : (zh ? '添加邮箱账户' : 'Add account'), actions).onclick = () => {
      host.hidden = true
      location.assign(base + 'login?add=1')
    }
    return
  }

  let sender
  if (mail) {
    const meta = add('div', 'meta', undefined, body)
    const row = (labelText, valueText) => {
      const r = add('div', 'row', undefined, meta)
      add('span', 'k', labelText, r)
      add('span', 'v', valueText, r)
      return r
    }
    if (phase === 'review') {
      if (item.senders.length === 1) {
        const only = item.senders[0]
        row(zh ? '发件人' : 'From', only.label ? only.label + ' · ' + only.email : only.email)
        sender = { value: only.id }
      } else {
        const r = add('div', 'row', undefined, meta)
        add('span', 'k', zh ? '发件人' : 'From', r)
        const wrap = add('div', 'v', undefined, r)
        sender = document.createElement('select')
        sender.setAttribute('aria-label', zh ? '发件邮箱' : 'Sending account')
        sender.add(new Option(zh ? '选择发件邮箱' : 'Choose sender', ''))
        for (const a of item.senders) sender.add(new Option(a.label ? a.label + ' · ' + a.email : a.email, a.id))
        if (item.from && item.senders.some(a => a.id === item.from)) sender.value = item.from
        wrap.append(sender)
      }
    } else row(zh ? '发件人' : 'From', item.from || (zh ? '发送前选择' : 'Choose before sending'))
    for (const [key, label] of [['to', zh ? '收件人' : 'To'], ['cc', zh ? '抄送' : 'Cc'], ['bcc', zh ? '密送' : 'Bcc']])
      if (mail[key] && mail[key].length) row(label, mail[key].map(a => a.address).join(', '))
    if (mail.sendAt) row(zh ? '定时' : 'Scheduled', new Date(mail.sendAt).toLocaleString())

    add('div', 'subject', mail.subject, body)
    add('pre', '', mail.bodyText, body)
    if (mail.readReceipt) add('div', 'hint', zh ? '请求已读回执' : 'Request read receipt', body)
    if (mail.attachments && mail.attachments.length) {
      const chips = add('div', 'chips', undefined, body)
      for (const file of mail.attachments) {
        const chip = add('span', 'chip', undefined, chips)
        chip.append(svgSpan(ICONS.file, ''), document.createTextNode(file.filename + ' · ' + size(file.size)))
      }
    }
    if (mail.archive) {
      const archiveBox = add('div', 'archive', undefined, body)
      const archiveHead = add('div', 'archive-head', undefined, archiveBox)
      archiveHead.append(svgSpan(ICONS.zip, 'archive-ic'))
      add('span', 'archive-name', mail.archive.name, archiveHead)
      add('span', 'size-tag', size(mail.archive.size), archiveHead)
      for (const [index, file] of mail.archive.files.entries()) {
        const row = add('details', '', undefined, archiveBox)
        const label = document.createElement('summary')
        label.append(fileBadge(file.name), add('span', 'file-name', file.name), add('span', 'file-size', size(file.size)), svgSpan(ICONS.chev, 'chev'))
        const panel = document.createElement('div')
        panel.className = 'panel'
        row.append(label, panel)
        row.ontoggle = async () => {
          if (!row.open || panel.dataset.loaded) return
          panel.textContent = zh ? '正在读取…' : 'Loading…'
          try {
            const data = await ipcRenderer.invoke('mail:file', item.draftId, index)
            if (!row.isConnected) return
            panel.dataset.loaded = '1'
            const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0))
            const ext = file.name.split('.').pop().toLowerCase()
            const mime = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[ext]
            const url = URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' }))
            urls.push(url)
            panel.replaceChildren()
            const link = document.createElement('a')
            link.className = 'dl-link'
            link.href = url
            link.download = file.name
            link.textContent = zh ? '下载原文件' : 'Download original'
            panel.append(link)
            if (data.sheet) {
              const parse = xml => new DOMParser().parseFromString(xml, 'application/xml')
              const strings = [...parse(data.strings || '<sst/>').getElementsByTagNameNS('*', 'si')].map(x => x.textContent)
              const tableWrap = document.createElement('div')
              tableWrap.className = 'table-wrap'
              const table = document.createElement('table')
              for (const r of parse(data.sheet).getElementsByTagNameNS('*', 'row')) {
                const tr = table.insertRow()
                for (const c of r.getElementsByTagNameNS('*', 'c')) {
                  const col = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0] || ''
                  const number = [...col].reduce((n, ch) => 26 * n + ch.charCodeAt(0) - 64, 0)
                  if (number > 100 || table.rows.length > 1000) throw Error()
                  while (tr.cells.length + 1 < number) tr.insertCell()
                  const text = c.querySelector('v,is')?.textContent || ''
                  tr.insertCell().textContent = c.getAttribute('t') === 's' ? strings[Number(text)] :
                    text || (c.querySelector('f') ? '=' + c.querySelector('f').textContent : '')
                }
              }
              tableWrap.append(table)
              panel.append(tableWrap)
            } else if (mime) {
              const view = document.createElement(ext === 'pdf' ? 'iframe' : 'img')
              view.title = file.name
              view.src = ext === 'pdf' ? url : 'data:' + mime + ';base64,' + data.base64
              panel.append(view)
            } else if (['xml', 'txt', 'csv'].includes(ext)) {
              const pre = document.createElement('pre')
              pre.textContent = new TextDecoder().decode(bytes)
              panel.append(pre)
            }
          } catch { panel.textContent = zh ? '预览不可用，请核对原件。' : 'Preview unavailable. Check the original.' }
        }
      }
    }
  } else {
    add('pre', '', item.detail || '', body)
  }

  if (id) {
    const actions = add('div', 'actions')
    const answer = result => void ipcRenderer.invoke('mail:answer', id, result)
    add('button', 'btn secondary', zh ? '取消' : 'Cancel', actions).onclick = () => answer(null)
    const confirm = add('button', 'btn primary', phase === 'approval' ? (zh ? '允许一次' : 'Allow once') : (zh ? '确认发送' : 'Send'), actions)
    if (sender && sender.tagName === 'SELECT') {
      confirm.disabled = !sender.value
      sender.onchange = () => { confirm.disabled = !sender.value }
    }
    confirm.onclick = () => {
      if (sender) return sender.value && answer(sender.value)
      answer(true)
    }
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
