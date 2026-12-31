/** User-visible labels for the OpenBot launcher. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Labels for the ViviBot panel and its launch states. */
    vivibot: keyof typeof en
  }
}

export const en = {
  panel: 'ViviBot',
  failed: 'Could not open the ViviBot panel.',
  retry: 'Retry',
}

export const zh = {
  panel: 'ViviBot',
  failed: 'ViviBot 面板未能打开。',
  retry: '重试',
} satisfies Record<keyof typeof en, string>
