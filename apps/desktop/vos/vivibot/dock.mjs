// Runs in the workspace. Return rendered messages only on explicit user request.
export function mountBot(locale, frame, dsh = false) {
  window.viviBotDock?.close()
  window.viviMailDock?.close()
  const seat = dsh ? document.querySelector('[data-vivibot-seat]') : null
  const side = document.querySelector('[data-vivi-sidebar]') || document.querySelector('[data-nav="vivibot"]')?.closest('aside')
  if (dsh ? !seat : !side) throw Error('ViviBot panel unavailable')
  const back = document.createElement('button')
  back.type = 'button'
  back.style.cssText='position:fixed;left:80px;top:8px;z-index:1002;background:Canvas;color:CanvasText;border:0;cursor:pointer;app-region:no-drag'
  back.textContent=locale.startsWith('zh')?'‹ 返回':'‹ Back'
  if (!seat) document.body.append(back)
  let next, resolve, closed=false
  function send(rect) {
    next=rect
    if (resolve) { resolve(next); resolve=next=undefined }
  }
  function measure() {
    if (closed) return
    if (!(seat || side).isConnected) return close()
    const bounds=(seat || side).getBoundingClientRect()
    const narrow=!seat && innerWidth-bounds.right<300
    const x=Math.max(0,Math.round(seat?bounds.left:narrow?0:bounds.right))
    const y=Math.max(0,Math.round(seat?bounds.top:narrow?44:bounds.top))
    back.hidden=!narrow
    const width=Math.max(0,Math.round(seat?bounds.width:innerWidth-x))
    const height=Math.max(0,Math.round(seat?bounds.height:innerHeight-y))
    if (frame) {
      Object.assign(frame.style,{left:x+'px',top:y+'px',width:width+'px',height:height+'px'})
      frame.hidden=false
    }
    send({x,y,width,height})
  }
  const resize=new ResizeObserver(measure)
  resize.observe(seat || side)
  const removed=new MutationObserver(()=>{if (!(seat || side).isConnected) close()})
  removed.observe(document.body,{childList:true,subtree:true})
  function navigate(e) {
    if (!seat && !frame?.contains(e.target) && e.target.closest('a,button,[role="button"],[role="menuitem"],[data-session-id],[data-task-id]')) close()
  }
  function select(active){
    document.documentElement.toggleAttribute('data-vivi-bot-open',active)
    window.dispatchEvent(new Event('vivi-mail-change'))
  }
  function close(){
    if(closed)return
    closed=true
    resize.disconnect()
    removed.disconnect()
    back.remove()
    window.removeEventListener('resize',measure)
    window.removeEventListener('vivi-mail-dismiss',close)
    document.removeEventListener('click',navigate,true)
    if(frame)frame.hidden=true
    select(false)
    send(null)
  }
  back.onclick=close
  window.addEventListener('resize',measure)
  window.addEventListener('vivi-mail-dismiss',close)
  document.addEventListener('click',navigate,true)
  window.viviBotDock={close,context(){
    if(closed || frame?.hidden)return ''
    if(seat)return seat.readViviConversation?.() || ''
    const visible=node=>node.getClientRects().length && !node.closest('[hidden],[aria-hidden="true"],[inert]') && getComputedStyle(node).visibility==='visible'
    const user='[data-user-message-bubble],.message-row.user .message-bubble,[data-v4-user-input-collapsible-content]'
    const assistant='[data-chat-quote-root],.assistant-turn-fragment,[data-vivi-assistant]'
    const panes=new Set()
    const rows=Array.from(document.querySelectorAll(user+','+assistant)).filter(visible).slice(-10)
    const lines=rows.map(node=>{
      panes.add(node.closest('[data-transcript],[data-v4-timeline-message-layer],[data-chat-scroll-container]'))
      const text=node.innerText.trim()
      return text ? (node.matches(user)?'User':'Assistant')+' — '+text : ''
    })
    return panes.size===1 ? lines.filter(Boolean).join('\n').slice(-8000) : ''
  },read(){
    if(closed)return null
    if(next){const r=next;next=undefined;return r}
    return new Promise(r=>{resolve=r})
  }}
  measure()
  select(true)
}
