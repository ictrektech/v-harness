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
  failed: 'Could not open ViviBot. Try again or restart ViviHarness.',
  language: 'en',
}

export const zh = {
  panel: 'ViviBot',
  failed: '无法打开 ViviBot，请重试或重启 ViviHarness。',
  language: 'zh',
} satisfies Record<keyof typeof en, string>
