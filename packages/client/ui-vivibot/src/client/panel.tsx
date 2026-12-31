/** A separate chat leaves the current workspace and composer untouched. */
import { useEffect, useRef, useState } from 'react'
import { IconNewChatOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from './locales.ts'
import css from './panel.module.css'

/**
 * Render the sidebar's standard chat glyph.
 * @param props - sidebar icon sizing.
 * @returns the sized glyph.
 */
export function ViviBotIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return <IconNewChatOutlineRegular size={size} />
}

let pending = ''

/** Save only the rendered conversation while navigation unmounts the chat. */
export function trackConversation() {
  const capture = (event: MouseEvent) => {
    if (!(event.target instanceof Element) || !event.target.closest('button[aria-label="ViviBot"]')) return
    const flows = Array.from(document.querySelectorAll<HTMLElement>('[data-chat-flow]')).filter(node => node.getClientRects().length)
    pending = ''
    if (flows.length !== 1) return
    const messages = flows[0]?.querySelectorAll<HTMLElement>('[data-message-bubble], [data-chat-turn] [data-text-interaction-source][class*="markdown"]')
    pending = Array.from(messages ?? [])
      .filter(node => node.getClientRects().length && !node.closest('[data-turn-process], [data-turn-process-member], [aria-hidden="true"]'))
      .slice(-10)
      .map(node => (node.hasAttribute('data-message-bubble') ? 'User' : 'Assistant') + ' — ' + node.innerText)
      .join('\n').slice(-8000)
  }
  document.addEventListener('click', capture, true)
  return () => {
    document.removeEventListener('click', capture, true)
    pending = ''
  }
}

/**
 * Embed the conversation inside the active main panel.
 * @param props - localized panel labels.
 * @returns the chat or a launch error.
 */
export function ViviBotPanel({ t }: PropsLocale<'vivibot'>) {
  const seat = useRef<HTMLElement>(null)
  const [excerpt] = useState(() => pending)
  useEffect(() => {
    pending = ''
    const element = seat.current
    if (!element) return
    Object.assign(element, { readViviConversation: () => excerpt })
    return () => { Reflect.deleteProperty(element, 'readViviConversation') }
  }, [excerpt])
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    const sidebar = (window as Window & {
      dshDesktop?: { desktopVos?: { sidebar?: (input: unknown) => Promise<unknown> } }
    }).dshDesktop?.desktopVos?.sidebar
    async function launch() {
      try {
        const result = await sidebar?.({ op: 'open-bot' })
        if (active) setFailed(!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true)
      } catch {
        if (active) setFailed(true)
      }
    }
    void launch()
    return () => { active = false }
  }, [attempt])
  return <section ref={seat} className={css.panel} data-vivibot-seat="">
    {failed && <div role="alert">
      <p>{t('failed')}</p>
      <button type="button" onClick={() => { setFailed(false); retry(n => n + 1) }}>{t('retry')}</button>
    </div>}
  </section>
}
