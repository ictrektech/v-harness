'use strict'
const ui=(()=>{
  const by=id=>document.getElementById(id)
  const desktop=!!by('route')
  const words={
    allApps:['All connectors','全部连接器','所有連接器','すべてのコネクタ','모든 커넥터','Все коннекторы','Tous les connecteurs'],
    moreApps:['Load more','加载更多','載入更多','さらに表示','더 보기','Показать ещё','Afficher plus'],
    addOrg:['Add to organization','添加到组织','加入組織','組織に追加','조직에 추가','Добавить в организацию','Ajouter à l’organisation'],
    directApps:['On this device','本机直连','本機直連','この端末','이 기기','На устройстве','Sur cet appareil'],
    accountName:['Account label','账号备注','帳號備註','アカウント名','계정 이름','Название аккаунта','Nom du compte'],
    authError:['Check sign-in and read permissions','请检查登录状态和读取权限','請檢查登入狀態和讀取權限','ログインと読み取り権限を確認','로그인 및 읽기 권한 확인','Проверьте вход и доступ','Vérifiez la connexion et les droits'],
    browser:['Finish sign-in in your browser','请在浏览器中完成登录','請在瀏覽器完成登入','ブラウザでログイン','브라우저에서 로그인','Войдите в браузере','Connectez-vous dans le navigateur'],
    preview:['Preview','预览','預覽','プレビュー','미리보기','Просмотр','Aperçu'],
    insert:['Insert into draft','插入草稿','插入草稿','下書きに挿入','초안에 삽입','В черновик','Insérer dans le brouillon'],
    shareApp:['Sync connection to Console','同步连接到 Console','同步連線至 Console','名前を Console に同期','Console에 이름 동기화','Синхронизировать имя с Console','Synchroniser le nom avec Console'],
    removeApp:['Disconnect','断开连接','中斷連線','接続解除','연결 해제','Отключить','Déconnecter'],
    consoleHint:['Sign in to Console or check sync access','请登录 Console 或检查同步权限','請登入 Console 或檢查同步權限','Console のログインと権限を確認','Console 로그인 및 권한 확인','Проверьте вход в Console','Vérifiez la connexion Console'],
    bots:['Bots','机器人','機器人','ボット','봇','Боты','Bots'],
    approvals:['Needs you','待审批','待審批','承認待ち','승인 대기','Согласования','À approuver'],
    artifacts:['Artifacts','成果','成果','成果物','결과물','Материалы','Livrables'],
    pin:['Pin','置顶','置頂','固定','고정','Закрепить','Épingler'],
    unpin:['Unpin','取消置顶','取消置頂','固定解除','고정 해제','Открепить','Détacher'],
    allow_conversation:['Allow for this conversation','允许本次对话内的同类操作','允許這次對話內的同類操作','この会話で許可','이 대화에서 허용','Разрешить в этом чате','Autoriser dans cette discussion'],
    allow_always:['Always allow · save rule','始终允许并保存规则','一律允許並儲存規則','常に許可して保存','항상 허용 및 저장','Всегда разрешать и сохранить правило','Toujours autoriser et enregistrer'],
    allow_once:['Allow once','仅允许这一次','僅允許這一次','今回のみ許可','한 번만 허용','Разрешить один раз','Autoriser une fois'],
    deny:['Deny','拒绝','拒絕','拒否','거부','Отклонить','Refuser'],
    handled:['I did this myself','我已自行处理','我已自行處理','自分で対応済み','직접 처리함','Уже сделано','Déjà fait'],
    open:['Preview','预览','預覽','プレビュー','미리 보기','Просмотр','Aperçu'],
    emptyList:['Nothing here yet','暂无内容','暫無內容','項目なし','항목 없음','Список пуст','Aucun élément'],
    filter:['Search','搜索','搜尋','検索','검색','Поиск','Rechercher'],
    shared:['Organization only','仅组织管理','僅組織管理','組織管理','조직 관리','Организация','Organisation'],
    source:['Run on','运行位置','執行位置','実行先','실행 위치','Запуск','Exécution'],
    service:['Service','服务','服務','サービス','서비스','Сервис','Service'],
    connectors:['Connectors','连接器','連接器','コネクタ','커넥터','Подключения','Connecteurs'],
    welcome:['What can I help with?','今天想做什么？','今天想做什麼？','何をお手伝いしましょうか？','무엇을 도와드릴까요?','Чем могу помочь?','Comment puis-je vous aider ?'],
    summary:['Summarize my notes','整理笔记','整理筆記','メモを要約','메모 요약','Сводка заметок','Résumer mes notes'],
    reply:['Draft a reply','起草回复','草擬回覆','返信を作成','답장 작성','Черновик ответа','Rédiger une réponse'],
    browse:['Browse OpenBot apps ↗','浏览 OpenBot 应用 ↗','瀏覽 OpenBot 應用 ↗','OpenBot アプリ ↗','OpenBot 앱 탐색 ↗','Приложения OpenBot ↗','Applications OpenBot ↗'],
    guide:['Connect an app, sign in, then verify. Access depends on the Bot’s permissions.','选择应用并登录，返回后点「验证」。可用操作取决于 Bot 权限。','選擇應用程式並登入，返回後驗證。可用操作依 Bot 權限而定。','ログイン後に確認してください。操作は Bot の権限によります。','로그인 후 확인하세요. 작업은 Bot 권한에 따라 달라집니다.','После входа проверьте связь. Действия зависят от прав бота.','Connectez-vous puis vérifiez. Les actions dépendent des droits du Bot.'],
    onboard:['Connect OpenBot to authorize this app','连接 OpenBot 后可授权此应用','連線 OpenBot 後可授權此應用','OpenBot 接続後に認証','OpenBot 연결 후 승인','Сначала подключите OpenBot','Connectez OpenBot pour autoriser cette application'],
    setup:['Configure OpenBot','配置 OpenBot','設定 OpenBot','OpenBot 設定','OpenBot 설정','Настроить OpenBot','Configurer OpenBot'],
    retry:['Retry','重试','重試','再試行','다시 시도','Повторить','Réessayer'],
    refresh:['Refresh','刷新','重新整理','更新','새로고침','Обновить','Actualiser'],
    connect:['Connect','连接','連接','接続','연결','Подключить','Connecter'],
    verify:['Verify','验证','驗證','確認','확인','Проверить','Vérifier'],
    manual:['Open Apps → Browse apps in OpenBot. Choose the service, then Connect.','在 OpenBot 中打开 Apps → Browse apps，选择服务并点 Connect。','在 OpenBot 開啟 Apps → Browse apps，選取服務後按 Connect。','OpenBot の Apps → Browse apps から接続します。','OpenBot의 Apps → Browse apps에서 연결하세요.','В OpenBot выберите Apps → Browse apps → Connect.','Dans OpenBot, choisissez Apps → Browse apps → Connect.'],
    unavailable:['Check your OpenBot connection and app permissions.','请检查 OpenBot 连接和应用权限。','請檢查 OpenBot 連線與應用程式權限。','OpenBot 接続と権限を確認してください。','OpenBot 연결과 권한을 확인하세요.','Проверьте подключение и права OpenBot.','Vérifiez la connexion et les droits OpenBot.']
  }
  const index=()=>{
    const tag=document.documentElement.lang.toLowerCase().replaceAll('_','-')
    return tag.startsWith('zh')?(/tw|hk|hant|mo/.test(tag)?2:1):({ja:3,ko:4,ru:5,fr:6})[tag.split('-')[0]]||0
  }
  const say=k=>words[k][index()]
  const make=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
  const button=(text,run)=>Object.assign(make('button',text),{type:'button',onclick:run})
  function welcome(){
    const node=make('div')
    node.id='welcome'
    node.append(make('strong',say('welcome')))
    for(const k of ['summary','reply'])node.append(button(say(k),()=>{
      const input=by('message')
      input.setRangeText(say(k)+' ',input.selectionStart,input.selectionEnd,'end')
      input.dispatchEvent(new Event('input'))
      input.focus()
    }))
    return node
  }
  const catalog=by('catalog'),area=by('apps')
  const run=data=>desktop?window.viviBot('connectors',data):api('connectors','POST',data)
  const browse=()=>desktop?window.viviBot('browseApps',{}):window.open('https://my.open.bot/connections','_blank','noopener,noreferrer')
  const sections=['list','bots','approvals','artifacts']
  function mount(root,setup){
    let generation=0,section='list',cleanup
    const tabs=make('div'),filter=make('input'),list=make('div'),status=make('p')
    root.classList.add('bot-directory')
    tabs.className='bot-tabs'
    filter.type='search'
    filter.placeholder=filter.ariaLabel=say('filter')
    status.setAttribute('role','status')
    const search=()=>{
      const value=filter.value.trim().toLowerCase()
      for(const row of list.children){
        row.hidden=!row.textContent.toLowerCase().includes(value)
        for(const entry of row.querySelectorAll('section:not(.add-app)'))entry.hidden=!entry.textContent.toLowerCase().includes(value)
      }
    }
    filter.oninput=search
    function showSources(){
      const source=by(desktop?'route':'engine')
      list.append(make('small',say(desktop?'source':'service')))
      for(const option of source.options){
        if(option.hidden||option.disabled||['direct','OpenBot'].includes(option.value))continue
        const row=make('section')
        const open=button(option.text,async()=>{
          if(source.disabled)return
          if(catalog.open)catalog.close()
          if(desktop)await window.viviWorkspace.choose(option.value,false)
          else if(source.value!==option.value){source.value=option.value;await source.onchange()}
          if(source.value===option.value&&['Mesh','Zen'].includes(option.value)&&!by('panel').open)by('settings').click()
        })
        open.setAttribute('aria-current',String(source.value===option.value))
        row.append(open)
        list.append(row)
      }
    }
    function marketplace(ticket,binding){
      const panel=make('details'),body=make('div'),results=make('div'),count=make('small')
      results.className='directory-grid'
      const query=make('input'),source=make('select')
      query.type='search';query.placeholder=query.ariaLabel=say('filter')+' OpenBot'
      source.add(new Option(say('allApps'),'directory'))
      source.add(new Option(t('Catalogue','内置目录'),'catalogue'))
      let version=0
      const load=async(cursor='')=>{
        const request=++version
        if(!cursor)results.replaceChildren()
        count.textContent='…'
        try{
          const page=await run({action:'directory',cursor,source:source.value,search:query.value})
          if(request!==version||ticket!==generation||page.binding!==binding)return
          for(const entry of page.items){
            const row=make('section'),title=make('strong',entry.title)
            row.append(title,make('small',entry.detail))
            if(entry.reason)row.append(make('small',entry.reason))
            else for(const key of entry.key?[false,true]:[false]){
              const item=key?entry.key:entry
              const mode=key?'key':entry.mode
              const label=[mode==='key'?'API Key':mode==='sign-in'?'OAuth':mode,Number.isInteger(item.count)?item.count+' '+t('actions','个操作'):''].filter(Boolean).join(' · ')
              const control=button((item.appId?say('connect'):say('addOrg'))+' · '+label,async()=>{
                if(ticket!==generation||request!==version)return
                control.disabled=true
                try{
                  if(!item.appId){
                    if(!confirm(say('addOrg')+' · '+entry.title+' · '+label+'?'))return
                    item.appId=(await run({action:'install',id:entry.id,key,binding})).appId
                    if(ticket===generation)await show()
                    return
                  }
                  const result=await run({action:'connect',binding,appId:item.appId})
                  if(result.next==='consent'){
                    if(result.url)row.append(Object.assign(make('a',say('connect')+' ↗'),{href:result.url,target:'_blank',rel:'noopener noreferrer'}))
                    count.textContent=say('browser')+' · '+say('refresh')
                  }else if(result.next==='form')row.append(button(say('browse'),browse))
                  else if(ticket===generation)await show()
                }catch{count.textContent=say('unavailable')}
                finally{control.disabled=false}
              })
              row.append(control)
            }
            results.append(row)
          }
          count.textContent=results.childElementCount+(Number.isInteger(page.total)?' / '+page.total:'')
          more.hidden=!page.cursor
          more.onclick=()=>load(page.cursor)
        }catch{count.textContent=say('unavailable')}
        finally{if(request===version)more.disabled=false}
      }
      const more=button(say('moreApps'),()=>{})
      more.hidden=true
      query.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();load()}}
      source.onchange=()=>load()
      body.append(source,query,button(say('filter'),()=>load()),count,results,more)
      panel.append(make('summary',say('allApps')+' · OpenBot'),body)
      panel.ontoggle=()=>{if(panel.open&&!version)load()}
      list.append(panel)
    }
    function applications(ticket){
      const starter=!desktop&&window.vosDiscovery
      const providers={mcp:'MCP · HTTPS',gmail:'Gmail',outlook:'Outlook',calendar:'Google Calendar',drive:'Google Drive',github:'GitHub',slack:'Slack',teams:'Microsoft Teams',notion:'Notion',linear:'Linear',hubspot:'HubSpot'}
      const call=(source,data)=>desktop?window.viviBot(source,data):api(source,'POST',data)
      const local=make('div'),cloud=make('div'),feedback=make('p'),controls=make('div')
      const enabled=()=>ticket===generation
      const heading=make('strong',say('directApps'))
      feedback.setAttribute('role','status')
      const execute=(title,fn)=>button(title,async e=>{
        const b=e.currentTarget
        b.disabled=true
        feedback.textContent='…'
        try{await fn();if(enabled()&&feedback.textContent==='…')feedback.textContent=''}
        catch{if(enabled())feedback.textContent=say('authError')}
        finally{b.disabled=false}
      })
      function add(provider,suggestion){
        const box=make('section'),title=providers[provider]
        const alias=make('input'),key=make('input'),opt=make('label'),syncAfter=make('input')
        const address=make('input')
        address.type='url'
        address.oninput=()=>{key.value=''}
        address.placeholder='https://…/mcp'
        address.ariaLabel='MCP URL'
        if(suggestion){alias.value=suggestion.title.slice(0,80);address.value=suggestion.url}
        syncAfter.type='checkbox'
        opt.append(syncAfter,say('shareApp'))
        alias.placeholder=alias.ariaLabel=say('accountName')
        alias.maxLength=80
        key.type='password'
        key.autocomplete='off'
        key.placeholder=key.ariaLabel='Access token · '+title
        if(suggestion?.public){
          address.readOnly=true
          key.hidden=true
          box.append(make('small',desktop?suggestion.title:starter.tr(starter.open)),address)
        }else if(provider==='mcp'){
          box.append(make('small',t('Only use a server you trust. A bearer token is optional.','仅连接信任的服务器。可选填 Bearer 令牌。')),address)
        }
        const submit=execute(say('verify'),async()=>{
          const label=alias.value.trim(),token=key.value.trim()
          key.value=''
          if((!token&&provider!=='mcp')||!label)throw Error()
          const url=provider==='mcp'?address.value.trim():undefined
          if(url&&!confirm((syncAfter.checked?say('shareApp'):say('connect'))+' · '+url+'?'))return
          const account=await call('directApps',{action:'add',provider,label,token,url})
          if(enabled()&&syncAfter.checked){
            try{await call('accountApps',{action:'share',id:account.id,provider,label,url})}
            catch{box.remove();feedback.textContent=say('consoleHint');await refresh('directApps',local);return}
          }
          if(enabled())await show()
        })
        box.append(make('strong',title),alias,key,opt,submit,button(t('Cancel','取消'),()=>box.remove()))
        controls.querySelector('.add-app')?.remove()
        box.className='add-app'
        controls.prepend(box)
        filter.value='';search();alias.focus()
      }
      const picker=make('select')
      picker.ariaLabel=say('directApps')
      for(const [id,title] of Object.entries(providers)){
        if(desktop&&['gmail','outlook'].includes(id))continue
        picker.add(new Option(title,id))
      }
      controls.append(picker,button(say('connect'),()=>add(picker.value)))
      const discovery=make('details'),term=make('input'),found=make('div')
      found.className='directory-grid'
      term.placeholder=term.ariaLabel='MCP Registry'
      const find=async(cursor='')=>{
        if(!cursor)found.replaceChildren()
        const page=await call('directApps',{action:'registry',search:term.value.trim(),cursor})
        if(!enabled())return
        for(const item of page.items){
          const row=make('section')
          row.append(make('strong',item.title),make('small',item.detail),make('code',item.url),
            button(say('connect'),()=>{discovery.open=false;add('mcp',item)}))
          found.append(row)
        }
        if(!page.items.length)found.append(make('small',say('emptyList')))
        if(page.cursor){
          const more=execute(say('moreApps'),async()=>{await find(page.cursor);more.remove()})
          found.append(more)
        }
      }
      const go=execute(say('filter'),()=>find())
      term.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go.click()}}
      term.oninput=()=>found.replaceChildren()
      discovery.append(make('summary','MCP Registry'),term,go,found)
      controls.append(discovery)
      if(desktop){
        const quick=make('div')
        quick.className='public-tools'
        const caption=['Public tools · No account','免登录工具','免登入工具','ログイン不要','로그인 없이 사용','Без входа','Sans connexion'][index()]
        quick.append(make('strong',caption))
        call('directApps',{action:'publicTools'}).then(tools=>{
          if(!enabled())return
          for(const [title,url] of Object.entries(tools))quick.append(button(title,()=>add('mcp',{title,url,public:true})))
          controls.prepend(quick)
        }).catch(()=>{})
        const mail=make('section'),accounts=make('small')
        mail.append(make('strong','Mail'),accounts)
        const authButtons=[]
        const capabilities=call('mailApps',{action:'capabilities'}).catch(()=>({google:false}))
        for(const [action,label] of [['google','Gmail'],['outlook','Outlook']]){
          const start=execute('+ '+label,async()=>{
            if(action==='google'&&!(await capabilities).google){
              feedback.textContent=t('Use Mail with an app password, or configure Google desktop OAuth in ','可在 Mail 中使用应用专用密码，或配置 Google 桌面 OAuth 文件 ' )+'~/.config/viviagent/google-desktop.json'
              return
            }
            for(const b of authButtons)b.disabled=true
            try{
            const result=await call('mailApps',{action})
            if(!enabled())return
            accounts.textContent=say('browser')+' '+(result.code||'')
            while(enabled()){
              await new Promise(resolve=>setTimeout(resolve,3000))
              if(!enabled())return
              const state=await call('mailApps',{action:'status',attempt:result.attempt})
              if(state==='pending')continue
              accounts.textContent=''
              if(state!=='connected')throw Error()
              if(enabled())await show()
              return
            }
            }finally{for(const b of authButtons)b.disabled=false}
          })
          authButtons.push(start)
          mail.append(start)
        }
        mail.append(execute('Mail ↗',async()=>{await call('mailApps',{action:'manage'});if(catalog.open)catalog.close()}))
        controls.prepend(mail)
        call('mailApps',{action:'list'}).then(rows=>{
          if(!enabled())return
          for(const {id,label,provider} of rows){
            const line=make('div')
            line.append(make('small',label))
            if(provider)line.append(execute(say('shareApp'),async()=>{
              if(!confirm(say('shareApp')+' · '+label+'?'))return
              await call('accountApps',{action:'share',id,label,provider})
              await refresh('accountApps',cloud)
            }))
            mail.append(line)
          }
        }).catch(()=>{accounts.textContent=say('authError')})
      }
      if(starter){
        starter.cards(controls,providers,add,say)
        list.append(heading,feedback,local,controls)
      }else list.append(heading,controls,feedback,local)
      list.append(make('strong','Console'),cloud,make('strong','OpenBot'))
      let cloudVersion=0
      async function refresh(source,target){
        const synced=source==='accountApps'
        const version=synced?++cloudVersion:0
        let rows
        try{rows=await call(source,{action:'list'})}
        catch(e){if(enabled()&&(!synced||version===cloudVersion))throw e;return}
        if(!enabled()||(synced&&version!==cloudVersion))return
        target.replaceChildren()
        if(!rows.length&&(!starter||synced))target.append(make('small',say('emptyList')))
        for(const {id,label,provider,state,revision,source:origin,organizationId,url} of rows){
          const row=make('section'),info=make('span'),actions=make('div')
          info.append(make('strong',(providers[provider]||provider)+' · '+label),make('small',[synced?'Console':say('directApps'),origin,organizationId,state].filter(Boolean).join(' · ')))
          if(url)info.append(make('small',url))
          row.append(info,actions)
          if(state!=='offline'&&Object.hasOwn(providers,provider))actions.append(execute(say(state==='reauthorize'?'connect':'preview'),async()=>{
            const {items,authorizationUrl,authorizing,tools}=await call(source,{action:'read',id,provider,url})
            if(!enabled())return
            if(authorizing||authorizationUrl){
              feedback.textContent=say('browser')+' · '+say('refresh')
              if(authorizationUrl)feedback.append(Object.assign(make('a',say('connect')+' ↗'),{href:authorizationUrl,target:'_blank',rel:'noreferrer noopener'}))
              return
            }
            if(!enabled())return
            const result=make('div'),text=items.join('\n')
            result.className='app-preview'
            if(tools?.length){
              const select=make('select'),description=make('pre'),args=make('textarea'),output=make('pre')
              const spec=make('details'),form=make('div')
              form.className='tool-fields'
              spec.append(make('summary',t('Tool description and input schema','工具说明和输入格式')),description)
              select.ariaLabel='MCP'
              args.ariaLabel='JSON'
              tools.forEach((tool,i)=>select.add(new Option(tool.name,String(i))))
              select.onchange=()=>{
                const tool=tools[Number(select.value)]
                description.textContent=tool.description+'\n'+tool.schema
                args.value='{}';output.textContent='';output.removeAttribute('role')
                if(starter)starter.fields(tool,args,form)
              }
              select.onchange()
              result.append(select,spec,form,make('small',t('Arguments · JSON','参数 · JSON')),args,execute(t('Run tool','运行工具'),async()=>{
                const tool=tools[Number(select.value)].name,params=JSON.parse(args.value)
                if(!confirm([url,tool,JSON.stringify(params,null,2)].join('\n')))return
                const reply=await call(source,{action:'invoke',id,provider,url,tool,args:params})
                if(reply.authorizing||reply.authorizationUrl){
                  feedback.textContent=say('browser')+' · '+say('refresh')
                  if(reply.authorizationUrl)feedback.append(Object.assign(make('a',say('connect')+' ↗'),{href:reply.authorizationUrl,target:'_blank',rel:'noreferrer noopener'}))
                  return
                }
                output.textContent=reply.items?.map(value=>{
                  try{const json=JSON.parse(value);return json && typeof json==='object'?JSON.stringify(json,null,2):value}catch{return value}
                }).join('\n')||say('emptyList')
                if(reply.failed)output.setAttribute('role','alert')
              }),output)
            }else result.append(make('pre',text||say('emptyList')))
            if(text)result.append(button(say('insert'),()=>{
              const input=by('message')
              input.setRangeText(tools?result.querySelector(':scope > pre')?.textContent||text:text,input.selectionStart,input.selectionEnd,'end')
              input.dispatchEvent(new Event('input'))
              if(catalog.open)catalog.close()
              input.focus()
            }))
            row.querySelector('.app-preview')?.remove()
            row.append(result)
          }))
          if(!synced)actions.append(execute(say('shareApp'),async()=>{
            if(!confirm(say('shareApp')+' · '+label+(url?'\n'+url:'')+'?'))return
            await call('accountApps',{action:'share',id,provider,label,url})
            await refresh('accountApps',cloud)
          }))
          actions.append(execute(say('removeApp'),async()=>{
            if(!confirm(say('removeApp')+' · '+(synced?'Console':say('directApps'))+' · '+label+'?'))return
            await call(source,{action:'remove',id,revision})
            await refresh(source,target)
          }))
          target.append(row)
        }
        search()
      }
      refresh('directApps',local).catch(()=>{local.textContent=say('authError')})
      const sync=()=>refresh('accountApps',cloud).catch(()=>{
        cloud.replaceChildren(make('small',say('consoleHint')))
        if(desktop)cloud.append(execute('Console ↗',async()=>{await window.viviBot('directory','connect');await refresh('accountApps',cloud)}))
      })
      sync()
      const resync=()=>{if(enabled()&&document.visibilityState==='visible')sync()}
      window.addEventListener('focus',resync)
      window.addEventListener('online',resync)
      const interval=setInterval(resync,60000)
      cleanup=()=>{clearInterval(interval);window.removeEventListener('online',resync);window.removeEventListener('focus',resync)}
    }
    async function show(next=section){
      cleanup?.();cleanup=null
      const ticket=++generation
      if(next!==section)filter.value=''
      section=next
      for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.section===section))
      list.replaceChildren()
      if(section==='list'){if(desktop)showSources();applications(ticket)}
      status.textContent='…'
      try{
        const {items,binding}=await run({action:section})
        if(ticket!==generation)return
        if(section==='list')marketplace(ticket,binding)
        status.textContent=items.length||section==='list'?'':say('emptyList')
        for(const item of items){
          const row=make('section'),info=make('span'),actions=make('div')
          row.append(info,actions)
          info.append(make('strong',item.title),make('small',item.detail||''))
          const add=(key,fn)=>{
            const control=button(say(key),async()=>{
              if(ticket!==generation)return
              for(const el of actions.children)el.disabled=true
              try{await fn(control)}
              catch{if(ticket===generation)status.textContent=say('unavailable')}
              finally{for(const el of actions.children)el.disabled=false}
            })
            actions.append(control)
          }
          const update=async data=>{
            await run({...data,binding})
            if(ticket===generation)await show()
          }
          if(section==='list'){
            info.append(item.revoked===false?t('Connected','已连接'):item.revoked?t('Revoked','已撤销'):'')
            if(item.shared)info.append(make('small',say('shared')))
            else{
              let verify=item.revoked===false
              add(verify?'verify':'connect',async control=>{
                const result=await run({binding,action:verify?'confirm':'connect',appId:item.appId})
                if(ticket!==generation)return
                if(result.next==='consent'){
                  if(result.url)info.append(Object.assign(make('a',say('connect')+' ↗'),{href:result.url,target:'_blank',rel:'noreferrer noopener'}))
                  verify=true
                  control.textContent=say('verify')
                }else if(result.next==='form')info.append(make('p',say('manual')),button(say('browse'),browse))
                else await show()
              })
            }
          }else if(section==='bots'){
            const action=item.pinned?'unpin':'pin'
            add(action,()=>update({action,id:item.id}))
          }else if(section==='approvals'){
            info.append(make('pre',item.context))
            for(const decision of item.choices)add(decision,()=>{
              if(confirm([say(decision)+'?',item.title,item.detail,item.context].join('\n')))return update({action:'decide',decision,id:item.id})
            })
          }else{
            add('open',async()=>{
              const preview=info.querySelector('pre')
              if(preview){preview.remove();return}
              const result=await run({binding,action:'content',id:item.id})
              if(ticket===generation)info.append(make('pre',result.text))
            })
          }
          list.append(row)
        }
        search()
      }catch(e){
        if(ticket!==generation)return
        status.textContent=say('unavailable')
        const missing=e.message==='404'||e.message?.endsWith('Error: setup')||e.message==='setup'
        if(missing)status.textContent=section==='list'?'':say('onboard')
        if(section==='list'&&!desktop){if(status.textContent)list.append(make('small',status.textContent));status.textContent=''}
        if(missing&&section==='list')list.append(button(say('setup'),setup),button(say('browse'),browse))
        else list.append(missing?button(say('setup'),setup):button(say('retry'),()=>show()))
      }
    }
    for(const key of sections){
      const tab=button(say(key==='list'?'connectors':key),()=>show(key))
      tab.dataset.section=key
      tabs.append(tab)
    }
    root.replaceChildren(tabs,filter,status,list)
    show()
    return {refresh:()=>show(),close:()=>{generation++;cleanup?.()}}
  }
  let panel
  function show(){
    panel?.close()
    catalog.querySelector('h2').textContent=say('connectors')
    catalog.querySelector('p').textContent=say('guide')
    if(!catalog.open)catalog.showModal()
    panel=mount(area,async()=>{
      catalog.close()
      if(desktop){route.value='direct';await switchBot();settings()}
      else{by('engine').value='OpenBot';await by('engine').onchange();if(current)by('settings').click()}
    })
  }
  catalog.onclose=()=>{panel?.close();panel=null;area.replaceChildren()}
  by('connectors').onclick=show
  by('syncApps').onclick=()=>panel?.refresh()
  by('closeApps').onclick=()=>catalog.close()
  function labels(){
    by('sourceLabel').textContent=say(desktop?'source':'service')
    by('connectorLabel').textContent=say('connectors')
    by('syncApps').textContent=say('refresh')
    by('closeApps').textContent=t('Done','完成')
    by('modelLabel').textContent=t('Model','模型')
    if(by('projectLabel'))by('projectLabel').textContent=t('Project','项目')
    if(by('welcome'))by('welcome').replaceWith(welcome())
    if(catalog.open)void show()
  }
  return {say,labels,welcome,index,mount}
})()

// Use the platform locale, including traditional Chinese on a simplified browser.
const terms={
  'Sign in and register this computer':'登入並登記此電腦|ログインしてこの端末を登録|로그인 후 이 컴퓨터 등록|Войти и зарегистрировать компьютер|Se connecter et enregistrer cet ordinateur',
  'Sign out and unregister':'登出並取消登記|ログアウトして登録解除|로그아웃 및 등록 취소|Выйти и отменить регистрацию|Se déconnecter et désinscrire',

  ' Check the main app for approval requests. ':'請在主程式確認授權|アプリで承認を確認|앱에서 승인 요청 확인|Проверьте запросы в приложении|Vérifiez les demandes dans l’application',
  'Advanced pairing only. Never enter your VOS password here.':'僅供配對，請勿輸入 VOS 密碼|ペアリング専用。VOS パスワードは入力しないでください|페어링 전용입니다. VOS 암호를 입력하지 마세요|Только для сопряжения. Не вводите пароль VOS|Appairage uniquement. Ne saisissez pas le mot de passe VOS',
  'Advanced · Pair with device token':'進階 · 裝置權杖配對|詳細 · 端末トークンでペアリング|고급 · 기기 토큰으로 연결|Дополнительно · Токен устройства|Avancé · Jeton d’appareil',
  'Changing the connection deletes its history. Model calls may incur charges.':'變更連線會清除記錄。模型可能收費。|接続変更で履歴が消えます。利用料が発生する場合があります|연결 변경 시 기록이 삭제됩니다. 요금이 부과될 수 있습니다|Смена подключения удалит историю. Возможна плата|Changer de connexion efface l’historique. Des frais sont possibles',
  'Chat models: ':'對話模型數：|モデル数：|모델 수: |Моделей: |Modèles : ',
  'Check VOS sign-in and V-Scheduler availability, then refresh.':'檢查 VOS 登入和 V-Scheduler，然後重新整理|VOS のログインと V-Scheduler を確認し更新|VOS 로그인 및 V-Scheduler 확인 후 새로 고침|Проверьте вход в VOS и V-Scheduler, затем обновите|Vérifiez la connexion VOS et V-Scheduler puis actualisez',
  'Check removal in Console':'請在 Console 確認移除|Console で解除を確認|Console에서 해제 확인|Проверьте удаление в Console|Vérifiez la suppression dans Console',
  'Check reply':'查看回覆|返信を確認|답변 확인|Проверить ответ|Voir la réponse',
  'Check the Console binding and VOS proxy availability.':'檢查 Console 綁定及 VOS 代理|Console 連携と VOS プロキシを確認|Console 연결 및 VOS 프록시 확인|Проверьте привязку Console и прокси VOS|Vérifiez le compte Console et le proxy VOS',
  'Check the OpenBot connection':'檢查 OpenBot 連線|OpenBot 接続を確認|OpenBot 연결 확인|Проверьте подключение OpenBot|Vérifiez la connexion OpenBot',
  'Check the address, ID, token and system keychain.':'檢查位址、ID、權杖和鑰匙圈|アドレス、ID、トークンとキーチェーンを確認|주소, ID, 토큰 및 키체인 확인|Проверьте адрес, ID, токен и связку ключей|Vérifiez adresse, ID, jeton et trousseau',
  'Check the connection details':'檢查連線資料|接続情報を確認|연결 정보 확인|Проверьте подключение|Vérifiez les paramètres',
  'Check the original service before retrying':'重試前先檢查原服務|再試行前に元のサービスを確認|재시도 전 기존 서비스 확인|Перед повтором проверьте исходный сервис|Vérifiez le service avant de réessayer',
  'Check the selected model and permissions.':'檢查模型和權限|モデルと権限を確認|모델 및 권한 확인|Проверьте модель и права|Vérifiez le modèle et les droits',
  'Check the service or connection settings':'檢查服務或連線設定|サービスと接続設定を確認|서비스 및 연결 설정 확인|Проверьте сервис и подключение|Vérifiez le service et la connexion',
  'Check the task in OpenChamber before reconnecting.':'重連前在 OpenChamber 查看任務|再接続前に OpenChamber でタスクを確認|다시 연결하기 전 OpenChamber 작업 확인|До подключения проверьте задачу в OpenChamber|Vérifiez la tâche dans OpenChamber avant de vous reconnecter',
  'Check your API key and connection':'檢查 API 金鑰與網路|API キーと接続を確認|API 키 및 연결 확인|Проверьте ключ API и сеть|Vérifiez la clé API et le réseau',
  'Check your OpenBot address, organization ID and API key.':'檢查 OpenBot 位址、組織 ID 及金鑰|OpenBot の URL、組織 ID とキーを確認|OpenBot 주소, 조직 ID 및 키 확인|Проверьте адрес OpenBot, ID организации и ключ|Vérifiez l’URL OpenBot, l’ID de l’organisation et la clé',
  'Choose a conversation':'選擇對話|会話を選択|대화 선택|Выбрать чат|Choisir une discussion',
  'Choose a saved host or sign in with your VOS username and password.':'選擇已儲存的主機，或以 VOS 帳號密碼登入。|保存済みホストを選ぶか VOS アカウントでログイン|저장된 호스트를 선택하거나 VOS 계정으로 로그인|Выберите сохранённый сервер или войдите с логином и паролем VOS|Choisissez un hôte enregistré ou utilisez vos identifiants VOS',
  'Clear this local conversation?':'清除此本機對話？|ローカルの会話を消去しますか？|로컬 대화를 지울까요?|Очистить локальную историю?|Effacer cette discussion locale ?',
  'Connect ':'連接 |接続先 · |연결 · |Подключить |Connecter ',
  'Connection':'連線|接続|연결|Подключение|Connexion',
  'Connection settings':'連線設定|接続設定|연결 설정|Параметры подключения|Paramètres de connexion',
  'Console unavailable. Check sign-in or use OpenBot.':'Console 無法使用，請檢查登入或使用 OpenBot|Console が利用できません。ログインを確認するか OpenBot を使用|Console 사용 불가. 로그인 확인 또는 OpenBot 사용|Console недоступна. Проверьте вход или используйте OpenBot|Console indisponible. Vérifiez la connexion ou utilisez OpenBot',
  'Conversation excerpt (reference only)':'對話摘錄（僅供參考）|会話の抜粋（参考）|대화 발췌 (참고용)|Фрагмент чата для справки|Extrait de conversation pour référence',
  'Conversations loaded':'已載入對話|会話を取得しました|대화 로드 완료|Чаты загружены|Discussions chargées',
  'Could not confirm delivery. Check the service before sending again.':'發送狀態未知，重送前請先檢查|送信未確認。再送前に確認してください|전송 확인 불가. 재전송 전 확인하세요|Доставка не подтверждена. Проверьте перед повтором|Envoi non confirmé. Vérifiez avant de renvoyer',
  'Create a ViviBot workspace in OpenChamber?':'在 OpenChamber 建立 ViviBot 工作區？|OpenChamber に ViviBot ワークスペースを作成しますか？|OpenChamber에 ViviBot 작업 공간을 만들까요?|Создать пространство ViviBot в OpenChamber?|Créer un espace ViviBot dans OpenChamber ?',
  'Create a project in OpenChamber, then reconnect.':'在 OpenChamber 建立專案後重連|OpenChamber でプロジェクトを作成し再接続|OpenChamber 프로젝트 생성 후 다시 연결|Создайте проект в OpenChamber и подключитесь заново|Créez un projet dans OpenChamber puis reconnectez-vous',
  'Device token':'裝置權杖|端末トークン|기기 토큰|Токен устройства|Jeton d’appareil',
  'Failed':'失敗|失敗|실패|Ошибка|Échec',
  'Import your key and load models. Direct chat sends messages to the selected provider.':'匯入金鑰並載入模型，訊息將傳送至所選服務。|キーでモデルを取得。メッセージは選択したサービスに送信されます|키로 모델을 불러오세요. 선택한 서비스로 메시지가 전송됩니다|Загрузите модели по ключу. Сообщения получит выбранный сервис|Importez la clé et chargez les modèles. Les messages iront au service choisi',
  'In OpenBot → Settings → API keys, create a key for this organization. Load and choose a conversation. Saving clears local history.':'在 OpenBot 設定 → API keys 建立組織金鑰並選取對話。儲存會清除本機記錄。|OpenBot 設定 → API keys で組織キーを作り会話を選択。保存で履歴を消去|OpenBot 설정 → API keys에서 조직 키 생성 후 대화 선택. 저장 시 로컬 기록 삭제|Создайте ключ организации в OpenBot → API keys и выберите чат. Сохранение удалит локальную историю|Créez une clé dans OpenBot → API keys et choisissez une discussion. L’enregistrement efface l’historique local',
  'Leave blank to reuse saved key':'留空以沿用金鑰|空欄で保存済みキーを使用|비워 두면 저장된 키 사용|Пусто — использовать сохранённый ключ|Laissez vide pour réutiliser la clé',
  'Load OpenBot conversations':'載入 OpenBot 對話|OpenBot の会話を取得|OpenBot 대화 불러오기|Загрузить чаты OpenBot|Charger les discussions OpenBot',
  'Load more':'載入更多|さらに表示|더 보기|Загрузить ещё|Afficher plus',
  'Messages go to this service. Saving replaces the connection and clears local history.':'訊息將傳送給此服務。儲存會取代連線並清除本機記錄。|このサービスに送信します。保存で接続を変更し履歴を消去|이 서비스로 전송합니다. 저장 시 연결을 교체하고 로컬 기록을 삭제합니다|Сервис получит сообщения. Сохранение заменит подключение и удалит локальную историю|Ce service recevra les messages. Enregistrer remplace la connexion et efface l’historique local',
  'My devices':'我的裝置|マイデバイス|내 기기|Мои устройства|Mes appareils',
  'New chat':'新對話|新しい会話|새 대화|Новый чат|Nouvelle discussion',
  'New chat clears the local view only.':'僅清除本機畫面記錄|端末の表示だけを消去します|로컬 화면 기록만 삭제합니다|Очищается только локальная история|Seul l’affichage local est effacé',
  'No active conversations found':'沒有進行中的對話|会話なし|활성 대화 없음|Нет активных чатов|Aucune discussion active',
  'No chat models':'無對話模型|モデルなし|대화 모델 없음|Нет моделей|Aucun modèle',
  'No devices':'無裝置|端末なし|기기 없음|Нет устройств|Aucun appareil',
  'No personal connections':'無個人連線|個人接続なし|개인 연결 없음|Нет личных подключений|Aucune connexion personnelle',
  'No single visible conversation found.':'找不到單一可見對話|対象の会話を特定できません|단일 대화를 찾을 수 없음|Не удалось определить чат|Impossible d’identifier une seule discussion',
  'OpenBot Cloud / self-hosted':'OpenBot 雲端或自架|OpenBot クラウド / 自前|OpenBot 클라우드 / 자체 호스팅|OpenBot · облако / свой сервер|OpenBot · cloud / privé',
  'OpenBot conversation':'OpenBot 對話|OpenBot の会話|OpenBot 대화|Чат OpenBot|Discussion OpenBot',
  'Optional for groups':'群組可留空|グループでは任意|그룹은 선택 사항|Необязательно для групп|Facultatif pour les groupes',
  'Pause checking':'暫停查詢|確認を一時停止|확인 일시 중지|Приостановить проверку|Suspendre la vérification',
  'Reconnect and start a new chat':'重連並開始新對話|再接続して新しい会話を開始|다시 연결하고 새 대화 시작|Переподключиться и начать чат|Se reconnecter et démarrer une discussion',
  'Refresh models and hosts':'重新整理模型與主機|モデルとホストを更新|모델 및 호스트 새로 고침|Обновить модели и серверы|Actualiser les modèles et les hôtes',
  'Refresh my OpenBot services':'重新整理我的 OpenBot 服務|OpenBot サービスを更新|OpenBot 서비스 새로 고침|Обновить сервисы OpenBot|Actualiser mes services OpenBot',
  'Registered':'已登記|登録済み|등록됨|Зарегистрировано|Enregistré',
  'Remove connection and its task history?':'移除連線與任務記錄？|接続とタスク履歴を削除しますか？|연결 및 작업 기록을 삭제할까요?|Удалить подключение и историю задач?|Supprimer la connexion et l’historique ?',
  'Removed':'已移除|解除済み|삭제됨|Удалено|Supprimé',
  'Reopen from VOS to sign in':'請從 VOS 重新開啟並登入|VOS から開き直してログイン|VOS에서 다시 열고 로그인|Откройте заново из VOS и войдите|Rouvrez depuis VOS pour vous connecter',
  'Review and edit before sending to ':'發送前請核對內容，目標為 |送信先を確認：|전송 대상 확인: |Проверьте перед отправкой в |Vérifiez avant l’envoi vers ',
  'Service URL':'服務位址|サービス URL|서비스 URL|Адрес сервиса|URL du service',
  'Set up the selected connection.':'請設定所選連線。|接続を設定してください|선택한 연결을 설정하세요|Настройте подключение|Configurez cette connexion',
  'Shorten the draft first.':'請先縮短草稿。|下書きを短くしてください|초안을 줄이세요|Сократите черновик|Raccourcissez le brouillon',
  'Sign in with Console and create a Token Mesh key':'登入 Console 建立 Token Mesh 金鑰|Console で Token Mesh キーを作成|Console에서 Token Mesh 키 생성|Создать ключ Token Mesh в Console|Créer une clé Token Mesh via Console',
  'Signed out':'已登出|ログアウト済み|로그아웃됨|Вы вышли|Déconnecté',
  'Task failed or returned no text':'任務失敗或未傳回文字|タスク失敗または返信なし|작업 실패 또는 응답 없음|Ошибка задачи или пустой ответ|Échec de la tâche ou réponse vide',
  'Use only services approved by your administrator. Messages are sent to the selected service.':'僅使用管理員批准的服務。訊息將傳送至所選服務。|管理者承認済みのサービスのみ使用。選択先に送信します|관리자가 승인한 서비스만 사용하세요. 선택한 서비스로 전송됩니다|Используйте разрешённые сервисы. Сообщения получит выбранный сервис|Utilisez un service approuvé. Il recevra vos messages',
  'VOS device directory unavailable. Check Console binding or sign in separately.':'VOS 裝置清單無法使用，請檢查 Console 綁定或另行登入|VOS 一覧を取得できません。Console 連携を確認するか別途ログイン|VOS 목록 사용 불가. Console 연결 확인 또는 별도 로그인|Список VOS недоступен. Проверьте привязку Console или войдите отдельно|Liste VOS indisponible. Vérifiez le compte Console ou connectez-vous séparément',
  'View linked devices in Console ↗':'在 Console 查看綁定裝置 ↗|Console で端末を表示 ↗|Console에서 기기 보기 ↗|Устройства в Console ↗|Appareils dans Console ↗',
  'What can I help with?':'今天想做什麼？|何をお手伝いしましょうか？|무엇을 도와드릴까요?|Чем могу помочь?|Comment puis-je vous aider ?',
  'Working… Review any tool requests in OpenChamber.':'處理中，請在 OpenChamber 確認授權。|処理中。OpenChamber で承認を確認|작업 중. OpenChamber에서 요청 확인|В процессе. Проверьте запросы OpenChamber|En cours. Vérifiez les demandes dans OpenChamber',

  'Model':'模型|モデル|모델|Модель|Modèle',
  'Project':'專案|プロジェクト|프로젝트|Проект|Projet',
  'Choose model':'選擇模型|モデルを選択|모델 선택|Выбрать модель|Choisir un modèle',
  'Loading…':'載入中…|読み込み中…|불러오는 중…|Загрузка…|Chargement…',
  'App default':'跟隨主應用|アプリの既定値|앱 기본값|По умолчанию|Par défaut',
  'No chat models available':'沒有可用的對話模型|利用可能なモデルなし|대화 모델 없음|Нет доступных моделей|Aucun modèle disponible',
  'Connection failed':'連線失敗|接続失敗|연결 실패|Сбой подключения|Connexion impossible',
  'Message':'輸入訊息|メッセージ|메시지|Сообщение|Message',
  'Send':'傳送|送信|보내기|Отправить|Envoyer',
  'Save':'儲存|保存|저장|Сохранить|Enregistrer',
  'Cancel':'取消|キャンセル|취소|Отмена|Annuler',
  'Done':'完成|完了|완료|Готово|Terminé',
  'Devices':'裝置|デバイス|기기|Устройства|Appareils',
  'Device name':'裝置名稱|デバイス名|기기 이름|Имя устройства|Nom de l’appareil',
  'Settings':'設定|設定|설정|Настройки|Réglages',
  'Refresh Console devices':'重新整理 Console 裝置|Console デバイスを更新|Console 기기 새로고침|Обновить устройства Console|Actualiser les appareils Console',
  'Share this service with my account':'將服務連結至我的帳號|アカウントに登録|계정에 등록|Привязать к аккаунту|Associer à mon compte',
  'Stop sharing':'停止共享|共有を停止|공유 중지|Остановить доступ|Arrêter le partage',
  'Authorize device for 90 days':'授權裝置 90 天|90 日間許可|90일 동안 승인|Разрешить на 90 дней|Autoriser pour 90 jours',
  'The device can read tasks and send messages to all connected bots. Copy its token now and keep it private.':'裝置可讀取任務並傳送訊息給所有已連接的 Bot。請立即安全儲存權杖。|デバイスはタスクを読み、全 Bot に送信できます。トークンを今すぐ安全に保存してください。|기기가 작업을 읽고 모든 봇에 메시지를 보낼 수 있습니다. 토큰을 지금 안전하게 저장하세요.|Устройство сможет читать задачи и писать всем ботам. Сохраните токен сейчас в безопасном месте.|L’appareil pourra lire les tâches et écrire à tous les bots. Conservez le jeton en lieu sûr dès maintenant.',
  'Connect':'連接|接続|연결|Подключить|Connecter',
  'Connected':'已連接|接続済み|연결됨|Подключено|Connecté',
  'Disconnect':'中斷連線|切断|연결 해제|Отключить|Déconnecter',
  'Service':'服務|サービス|서비스|Сервис|Service',
  'Revoke':'撤銷|取り消す|취소|Отозвать|Révoquer',
  'Revoked':'已撤銷|取消済み|취소됨|Отозвано|Révoqué',
  'Online':'線上|オンライン|온라인|В сети|En ligne',
  'Offline':'離線|オフライン|오프라인|Не в сети|Hors ligne',
  'Thinking…':'思考中…|考え中…|생각 중…|Обдумываю…|Réflexion en cours…',
  'Working…':'處理中…|処理中…|처리 중…|Обработка…|En cours…',
  'Connecting… Check VOS authorization.':'連線中，請檢查 VOS 授權。|接続中。VOS の認証をご確認ください。|연결 중입니다. VOS 인증을 확인하세요.|Подключение. Проверьте разрешения VOS.|Connexion en cours. Vérifiez les droits VOS.',
  'OpenChamber tools and permissions apply.':'使用 OpenChamber 的工具與權限。|OpenChamber のツールと権限を使用します。|OpenChamber 도구와 권한을 사용합니다.|Используются инструменты и права OpenChamber.|Les outils et droits OpenChamber s’appliquent.',
  'Chat only · V-Scheduler':'僅對話 · V-Scheduler|チャットのみ · V-Scheduler|대화 전용 · V-Scheduler|Только чат · V-Scheduler|Discussion seule · V-Scheduler',
  ' unavailable. Check installation and VOS permissions, then reconnect.':' 無法使用，請檢查安裝與 VOS 權限後重試。| を利用できません。インストールと権限を確認してください。| 사용 불가. 설치 및 권한을 확인하세요.| недоступен. Проверьте установку и права VOS.| indisponible. Vérifiez l’installation et les droits VOS.',
  'Load models':'載入模型|モデルを取得|모델 불러오기|Загрузить модели|Charger les modèles',
  'Import API key':'匯入 API 金鑰|API キーを入力|API 키 가져오기|Ввести ключ API|Importer la clé API',
  'Chat model ID':'對話模型 ID|モデル ID|모델 ID|ID модели|ID du modèle',
  'Guide and API':'說明與 API|ガイドと API|안내 및 API|Справка и API|Guide et API',
  'Quote current conversation':'引用目前對話|現在の会話を引用|현재 대화 인용|Цитировать беседу|Citer la conversation',
  'Use settings to connect this bot':'請在設定中連接 Bot|設定で接続してください|설정에서 봇을 연결하세요|Подключите бота в настройках|Connectez le bot dans les réglages',
  'Manage hosts':'管理主機|ホスト管理|호스트 관리|Управление хостами|Gérer les hôtes',
  'Back to chat':'返回對話|チャットに戻る|대화로 돌아가기|К чату|Retour au chat',
  'VOS hosts':'VOS 主機|VOS ホスト|VOS 호스트|Хосты VOS|Hôtes VOS',
  'Refresh devices':'重新整理裝置|デバイス更新|기기 새로고침|Обновить устройства|Actualiser les appareils',
  'Set up connection':'設定連線|接続設定|연결 설정|Настроить подключение|Configurer la connexion'
}
function translate(en,zh){
  const index=ui.index()
  if(index===0)return en
  if(index===1)return zh
  return terms[en]?.split('|')[index-2]??(index===2?zh:en)
}
