// The host authenticates this page. Mail and contact strings are always plain text.
function mountWorkspace() {
  const root=document.createElement('div')
  const shadow=root.attachShadow({mode:'open'})
  document.body.append(root)
  const t=(zh,en)=>isZh()?zh:en
  const call=(action,input={})=>ipcRenderer.invoke('workspace',action,input)
  function el(parent,tag,text=''){
    const node=document.createElement(tag)
    node.textContent=text
    parent.append(node)
    return node
  }
  el(shadow,'style',`
    :host{font:14px/1.5 system-ui;color-scheme:light dark;color:CanvasText}
    button,input,select,textarea{font:inherit;background:Canvas;color:inherit;border:1px solid #8886;border-radius:8px;padding:7px 10px;min-width:0}
    button{cursor:pointer} button:hover,button[aria-current=true]{background:#7466e023;border-color:#7466e0}
    button:disabled{opacity:.6;cursor:wait}
    #launch{position:fixed;right:16px;bottom:12px;z-index:1000;box-shadow:0 2px 10px #1112}
    section{position:fixed;inset:0;background:Canvas;z-index:1001;overflow:auto;padding:22px max(18px,calc(50vw - 510px));-webkit-app-region:no-drag}
    nav,header,article,form{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
    header{justify-content:space-between} h2{margin:0} nav{margin:18px 0}
    article{border-bottom:1px solid #8884;padding:12px 0;overflow-wrap:anywhere}
    article div{flex:1;min-width:170px} small{display:block;opacity:.76} pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
    form{max-width:600px;align-items:stretch;flex-direction:column;margin:16px 0} label{display:grid;gap:4px}
    [role=alert]{color:light-dark(#aa3027,#ffad99)}
    `)
  const section=el(shadow,'section')
  section.hidden=true
  const header=el(section,'header'), title=el(header,'h2'),nav=el(section,'nav'),status=el(section,'p'),main=el(section,'main')
  status.setAttribute('role','alert')
  let current='inbox', version=0, sourceId='local'
  function button(parent,label,fn){
    const btn=el(parent,'button',label)
    btn.type='button'
    btn.onclick=async()=>{
      btn.disabled=true
      status.textContent=''
      try{await fn()}catch{status.textContent=t('操作未完成。请检查账号、授权和服务地址。','Operation failed. Check the account, authorization and server URL.')}
      finally{btn.disabled=false}
    }
    return btn
  }
  const close=button(header,'',()=>{version++;section.hidden=true;main.replaceChildren()})
  const launch=button(shadow,'',()=>{section.hidden=false;return show('inbox')})
  launch.id='launch'
  function labels(){
    launch.textContent=t('统一收件箱 · 日历与联系人','Unified inbox · Calendar & contacts')
    close.textContent=t('返回邮箱','Back to mail')
    title.textContent='Vivi Mail'
    nav.replaceChildren()
    for(const [key,label] of Object.entries({inbox:t('统一收件箱','Unified inbox'),events:t('日历','Calendar'),contacts:t('联系人','Contacts'),tasks:t('待办','Tasks'),sources:t('账户与来源','Accounts & sources')})){
      button(nav,label,()=>show(key)).setAttribute('aria-current',String(current===key))
    }
  }
  function field(parent,name,value='',type='text'){
    const label=el(parent,'label',name)
    const input=el(label,type==='textarea'?'textarea':'input')
    if(type!=='textarea')input.type=type
    input.value=value||''
    return input
  }
  function editor(group,source,collections,item={},create=false){
    main.replaceChildren()
    const form=el(main,'form')
    form.onsubmit=e=>e.preventDefault()
    const contacts=group==='contacts',events=group==='events'
    const name=field(form,contacts?t('姓名','Name'):t('标题','Title'),contacts?item.name:item.title)
    name.required=true
    let select
    if(group!=='tasks'){
      select=el(form,'select')
      for(const c of collections)el(select,'option',c.id==='local'?t('本地','Local'):c.name).value=c.id
      if(item.calendarId||item.bookId)select.value=item.calendarId||item.bookId
      if(contacts&&item.id)select.disabled=true
    }
    const fields={}
    const inputs=contacts?{emails:t('邮箱（逗号分隔）','Emails, comma separated'),phones:t('电话','Phones'),company:t('公司','Company'),title:t('职位','Job title'),note:t('备注','Notes')}:
      events?{start:t('开始','Start'),end:t('结束','End'),description:t('描述','Description')}:{due:t('截止时间','Due')}
    for(const [key,label] of Object.entries(inputs)){
      const value=item[key]
      fields[key]=field(form,label,Array.isArray(value)?value.join(', '):value,['start','end','due'].includes(key)?'datetime-local':['note','description'].includes(key)?'textarea':'text')
    }
    button(form,t('保存','Save'),async()=>{
      if(!form.reportValidity())return
      const body={...item,[contacts?'name':'title']:name.value}
      for(const [key,input] of Object.entries(fields)){
        body[key]=['emails','phones'].includes(key)?input.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean):input.value
        if(['start','end'].includes(key)&&body[key].length===16)body[key]+=':00'
      }
      if(contacts)body.bookId=select.value
      if(events){body.calendarId=select.value;body.id ||= crypto.randomUUID()}
      await call(group+':'+(item.id&&!create?'update':'create'),{sourceId:source,version:item.version,id:item.id,body,query:item.calendarId?{from:item.calendarId}:{},timezone:Intl.DateTimeFormat().resolvedOptions().timeZone})
      sourceId=source
      await show(group)
    })
    button(form,t('取消','Cancel'),()=>show(current))
  }
  async function show(group){
    const seq=++version
    current=group
    labels()
    main.replaceChildren()
    status.textContent=''
    const area=el(main,'div')
    if(group==='inbox'){
      const search=field(area,t('搜索已缓存的邮件和正文','Search cached messages and text'))
      const list=el(area,'div')
      let request=0
      async function results(cursors){
        const n=++request
        const q=search.value.trim()
        const page=q?{messages:await call('inbox:search',{search:q})}:await call('inbox:list',{cursors})
        if(n!==request)return
        if(!cursors)list.replaceChildren()
        if(page.failed?.length)el(list,'p',t('无法读取，请检查账号 · ','Could not load. Check accounts · ')+page.failed.join(', '))
        if(page.offline?.length)el(list,'p',t('正在使用缓存 · ','Using cache · ')+page.offline.join(', '))
        if(!page.messages.length)el(list,'p',t('暂无邮件。可返回邮箱添加账户。','No messages. Open Mail to add accounts.'))
        for(const m of page.messages){
          const row=el(list,'article'),summary=el(row,'div')
          el(summary,'small',m.accountId+' · '+new Date(m.date).toLocaleString())
          button(summary,m.subject||t('无主题','No subject'),async()=>{
            const msg=await call('inbox:read',{accountId:m.accountId,id:m.id})
            if(seq!==version||!row.isConnected)return
            area.replaceChildren()
            button(area,t('返回','Back'),()=>show('inbox'))
            el(area,'h3',msg.subject)
            el(area,'p',msg.accountId+' · '+msg.from.address+(msg.cached?t(' · 缓存',' · Cached'):''))
            el(area,'pre',msg.text||msg.preview)
            if(!msg.cached)button(area,t('AI 提取日程与待办','Extract events and tasks with AI'),async()=>{
              if(!window.confirm(t('将这封邮件发送给邮箱设置中的 AI 服务商？建议需经你确认才会保存。','Send this message to the AI provider in Mail settings? Review suggestions before saving.')))return
              const result=await call('inbox:extract',{accountId:m.accountId,id:m.id,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone})
              if(seq!==version)return
              const proposals=el(area,'article')
              if(!result.events.length&&!result.tasks.length)el(proposals,'p',t('没有明确的日程或待办。','No clear events or tasks.'))
              for(const event of result.events)button(proposals,event.start+' · '+event.title,()=>editor('events','local',[{id:'local'}],event))
              for(const task of result.tasks)button(proposals,task.title,()=>editor('tasks','local',[],task))
            })
            button(area,t('创建待办','Create task'),()=>editor('tasks','local',[],{title:msg.subject}))
            button(area,t('添加日程','Add event'),()=>editor('events','local',[{id:'local'}],{title:msg.subject,description:msg.preview}))
          })
          el(summary,'small',m.from.address+' · '+m.preview)
        }
        if(Object.keys(page.cursors||{}).length){
          const more=button(list,t('加载更早的邮件','Load older messages'),async()=>{
            await results(page.cursors)
            more.remove()
          })
        }
      }
      search.onkeydown=e=>{if(e.key==='Enter')refresh.click()}
      const refresh=button(area,t('搜索或刷新','Search or refresh'),results)
      area.insertBefore(refresh,list)
      return results()
    }
    const sources=await call('sources:list')
    if(seq!==version)return
    if(group==='sources'){
      const help=el(area,'details')
      el(help,'summary',t('如何连接邮箱、日历和联系人','Connecting mail, calendars and contacts'))
      el(help,'p',t('Outlook 邮件与微软日历、联系人需要分别授权。请在微软页面输入此处显示的代码，两次选择同一账号。独立日历或通讯录可直接填写服务商提供的 HTTPS 地址。','Authorize Outlook mail and Microsoft calendars and contacts separately. Enter the displayed codes on Microsoft’s site and select the same account both times. For standalone calendars or contacts, enter the provider’s HTTPS addresses.'))
      el(help,'p',t('在聊天中让助手列出日程、检索邮件或更新联系人。检查来源后再批准。搜索只包括已缓存的邮件摘要和打开过的正文。','Ask in chat to list events, search mail or update contacts. Check the source before approving. Search covers cached summaries and previously opened messages.'))
      const state=await ipcRenderer.invoke('google:status')
      if(seq!==version)return
      if(state==='unconfigured')el(area,'p',t('尚未配置 Google 登录。','Google sign-in is not configured.'))
      else if(state!=='disabled'){
        const info=el(area,'p')
        const watch=async()=>{
          if(seq!==version||section.hidden)return
          const result=await ipcRenderer.invoke('google:status')
          if(result==='connected'){location.assign(base+'mail/INBOX');return}
          if(result!=='pending'){info.textContent=t('授权未完成，请重试。','Authorization incomplete. Try again.');return}
          info.textContent=t('请在浏览器中完成 Google 授权。','Finish Google sign-in in your browser.')
          setTimeout(()=>watch().catch(()=>{info.textContent=t('连接中断','Disconnected')}),2000)
        }
        if(state==='pending')void watch()
        else button(area,t('使用 Google 登录','Sign in with Google'),async()=>{
          const url=await ipcRenderer.invoke('google:start')
          if(new URL(url).origin!=='https://accounts.google.com')throw Error()
          const link=el(area,'a',t('打开 Google 授权页','Open Google authorization'))
          link.href=url
          link.target='_blank'
          link.rel='noopener noreferrer'
          link.click()
          await watch()
        })
      }
      if(await call('microsoft:status'))for(const mail of [true,false])button(area,mail?t('连接 Outlook 邮箱','Connect Outlook mailbox'):t('连接微软日历与联系人','Connect Microsoft calendars and contacts'),async()=>{
        const {code,url}=await call('microsoft:start',{mail})
        const note=el(area,'p',t('请在微软授权页面输入 ','Enter this code on the Microsoft sign-in page: ')+code)
        const link=el(note,'a',' · Microsoft')
        link.href=url;link.target='_blank';link.rel='noopener noreferrer'
        link.click()
        const check=async()=>{
          if(seq!==version||section.hidden)return
          const result=await call('microsoft:poll')
          if(result){sourceId=result.id;await show('sources');return}
          setTimeout(()=>check().catch(()=>{note.textContent=t('登录未完成，请重试。','Sign-in incomplete. Try again.')}),5000)
        }
        await check()
      })
      for(const s of sources){
        const row=el(area,'article')
        el(row,'div',s.type==='local'?t('本地数据','Local data'):s.label)
        if(s.type==='dav'||s.type==='graph')button(row,t('断开','Disconnect'),async()=>{
          if(!window.confirm(t('断开此来源？服务器上的内容会保留。','Disconnect this source? Remote data will be kept.')))return
          await call('sources:remove',{sourceId:s.id})
          await show(group)
        })
      }
      el(area,'h3',t('独立添加日历或通讯录','Connect a calendar or address book'))
      el(area,'p',t('仅填写同一服务商使用同一密码的 HTTPS 地址。其他账户请分别添加。','Use HTTPS URLs sharing one provider and password. Add other accounts separately.'))
      const form=el(area,'form')
      form.onsubmit=e=>e.preventDefault()
      const fields={label:field(form,t('名称','Name')),caldav:field(form,'CalDAV URL','','url'),carddav:field(form,'CardDAV URL','','url'),username:field(form,t('用户名','Username')),password:field(form,t('密码或应用专用密码','Password or app password'),'','password')}
      button(form,t('添加来源','Add source'),async()=>{
        const data=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))
        const s=await call('sources:add',data)
        fields.password.value=''
        sourceId=s.id
        await show(data.caldav?'events':'contacts')
      })
      return
    }
    const contacts=group==='contacts',events=group==='events'
    if(group!=='tasks'){
      const select=el(area,'select')
      for(const s of sources.filter(s=>s.type!=='dav'||(contacts?s.contacts:s.calendar))){
        el(select,'option',s.id==='local'?t('本地','Local'):s.label).value=s.id
      }
      if([...select.options].some(o=>o.value===sourceId))select.value=sourceId
      else sourceId='local'
      select.onchange=()=>{sourceId=select.value;buttonReload.click()}
      const buttonReload=button(area,t('刷新','Refresh'),()=>show(group))
    }
    const source=group==='tasks'?'local':sourceId
    const collections=group==='tasks'?[]:await call(contacts?'books:list':'calendars:list',{sourceId:source})
    if(seq!==version)return
    if(group!=='tasks'&&!collections.length){el(area,'p',t('此来源未返回可用集合。请检查服务授权。','No collections returned. Check provider authorization.'));return}
    button(area,t('新建','New'),()=>editor(group,source,collections))
    const query={}
    if(events){
      const date=new Date()
      const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)
      const day=field(area,t('起始日期（查看 30 天）','Start date (30 days)'),local(date),'date')
      day.onchange=()=>reload.click()
      const reload=button(area,t('查看','View'),load)
      async function load(){
        const from=new Date(day.value+'T00:00:00'),to=new Date(from)
        to.setDate(to.getDate()+30)
        query.start=local(from)+'T00:00:00'
        query.end=local(to)+'T00:00:00'
        await rows()
      }
      return load()
    }
    if(contacts){
      button(area,t('导出 vCard','Export vCard'),async()=>{
        const cards=await call('contacts:list',{sourceId:source})
        if(!cards.length||version!==seq)return
        const data=cards.map(c=>contactToVcard(c,crypto.randomUUID())).join('\r\n')
        const a=el(area,'a')
        a.download='contacts.vcf'
        a.href=URL.createObjectURL(new Blob([data],{type:'text/vcard;charset=utf-8'}))
        a.click()
        a.remove()
        setTimeout(()=>URL.revokeObjectURL(a.href),30000)
      })
      if(source==='local'){
        const file=field(area,t('选择 vCard 文件','Choose vCard file'),'','file')
        file.accept='.vcf,text/vcard'
        button(area,t('导入本地通讯录','Import into local contacts'),async()=>{
          const selected=file.files[0]
          if(!selected||selected.size>2097152)throw Error()
          const raw=(await selected.text()).match(/^BEGIN:VCARD\r?\n[\s\S]*?^END:VCARD\s*$/gim)||[]
          if(!raw.length||raw.length>500)throw Error()
          const cards=raw.map(v=>vcardToContact(v,'','local'))
          if(version!==seq||!window.confirm(t('添加到本地通讯录，条数为 ','Add to local contacts, count ')+cards.length+'?'))return
          await call('contacts:import',{cards})
          file.value=''
          await rows()
        })
      }
    }
    if(contacts&&source==='local')button(area,t('从已缓存邮件提取联系人','Suggest contacts from cached mail'),async()=>{
      const suggestions=await call('inbox:suggestions')
      if(seq!==version)return
      for(const s of suggestions)button(area,s.name+' · '+s.emails[0],()=>editor(group,source,collections,s))
    })
    return rows()
    async function rows(){
      const items=await call(group+':list',{sourceId:source,query,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone})
      if(seq!==version)return
      area.querySelectorAll('article').forEach(r=>r.remove())
      if(events)items.sort((a,b)=>a.start.localeCompare(b.start))
      let latestEnd=''
      for(const item of items){
        const row=el(area,'article'),text=el(row,'div')
        el(text,'strong',item.name||item.title)
        el(text,'small',events?item.start+' – '+item.end:contacts?item.emails.join(', '):item.due||'')
        if(events){
          if(item.start<latestEnd)el(text,'small',t('与之前的日程时间重叠','Overlaps an earlier event'))
          if(item.end>latestEnd)latestEnd=item.end
        }
        const input={sourceId:source,version:item.version,id:item.id}
        if(contacts&&source==='local'){
          const dup=items.find(other=>other.id!==item.id&&other.emails.some(a=>item.emails.some(b=>a.toLowerCase()===b.toLowerCase())))
          if(dup)button(row,t('合并重复联系人','Merge duplicate'),async()=>{
            if(window.confirm(item.name+' + '+dup.name+'?')){await call('contacts:merge',{...input,otherId:dup.id});await rows()}
          })
        }
        if(group==='tasks')button(row,item.done?t('重新打开','Reopen'):t('完成','Complete'),async()=>{
          await call('tasks:update',{...input,body:{...item,done:!item.done}});await rows()
        })
        button(row,t('编辑','Edit'),()=>editor(group,source,collections,item))
        button(row,t('删除','Delete'),async()=>{
          if(!window.confirm(t('确认删除 ','Delete ')+(item.name||item.title)+'?'))return
          await call(group+':delete',{...input,query:events?{calendarId:item.calendarId}:{},timezone:Intl.DateTimeFormat().resolvedOptions().timeZone})
          await rows()
        })
      }
    }
  }
  labels()
  window.addEventListener('vivi-language',labels)
}
mountWorkspace()
