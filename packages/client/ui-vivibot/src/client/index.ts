/** Register ViviBot in the DSH sidebar without changing the active Session. */
import type { Context } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { trackConversation, ViviBotIcon, ViviBotPanel } from './panel.tsx'
import { en, zh } from './locales.ts'

/** The panel needs no Host capability or model access. */
export const inject = ['slots', 'locale']

/**
 * Mount both slots for the lifetime of the plugin.
 * @param ctx - DSH client context.
 */
export function apply(ctx: Context): void {
  if (globalThis.location?.protocol !== 'dsh-app:') return
  ctx.effect(trackConversation, 'ui-vivibot: conversation excerpt')
  const id = 'vivibot' as MainPanelId
  const t = ctx.locale.bind('vivibot')
  ctx.effect(() => ctx.locale.register('vivibot', { en, zh }), 'ui-vivibot: dictionaries')
  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: id, locale: 'vivibot',
  }, ViviBotPanel)), 'ui-vivibot: panel')
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id, order: 21, label: () => t('panel'), locale: 'vivibot',
  }, ViviBotIcon)), 'ui-vivibot: sidebar')
}
