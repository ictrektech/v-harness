/** Copy for the VOS container `@` source. */

import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** Locale namespace owning this plugin's copy. */
export const NS = 'ui-vos-container'

/** Chinese dictionary; its key set is the source of truth. */
export const zh = {
  'source.section': 'VOS 容器',
  // No space in the folder token: the reference trigger ends at whitespace, so
  // a spaced name would break the descended `@…/` draft it writes.
  'source.root': '容器',
  'source.rootHint': '查看 VOS 应用容器',
  'source.back': '返回',
  'source.empty': '没有可用的 VOS 应用容器',
} as const

/** Keys this plugin translates. */
export type VosContainerKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** The VOS container `@` source. */
    'ui-vos-container': VosContainerKey
  }
}

/** English dictionary, checked complete against {@link zh}. */
export const en = {
  'source.section': 'VOS containers',
  'source.root': 'containers',
  'source.rootHint': 'Show VOS application containers',
  'source.back': 'Back',
  'source.empty': 'No VOS application containers',
} satisfies Record<VosContainerKey, string>

/** Japanese dictionary. */
export const ja = {
  'source.section': 'VOS コンテナ',
  'source.root': 'コンテナ',
  'source.rootHint': 'VOS アプリコンテナを表示',
  'source.back': '戻る',
  'source.empty': '利用可能な VOS アプリコンテナがありません',
} satisfies Record<VosContainerKey, string>

/** Spanish dictionary. */
export const es = {
  'source.section': 'Contenedores VOS',
  'source.root': 'contenedores',
  'source.rootHint': 'Mostrar contenedores de aplicaciones VOS',
  'source.back': 'Atrás',
  'source.empty': 'No hay contenedores de aplicaciones VOS',
} satisfies Record<VosContainerKey, string>

/** French dictionary. */
export const fr = {
  'source.section': 'Conteneurs VOS',
  'source.root': 'conteneurs',
  'source.rootHint': 'Afficher les conteneurs d\'applications VOS',
  'source.back': 'Retour',
  'source.empty': "Aucun conteneur d'application VOS",
} satisfies Record<VosContainerKey, string>

/** German dictionary. */
export const de = {
  'source.section': 'VOS-Container',
  'source.root': 'Container',
  'source.rootHint': 'VOS-Anwendungscontainer anzeigen',
  'source.back': 'Zurück',
  'source.empty': 'Keine VOS-Anwendungscontainer',
} satisfies Record<VosContainerKey, string>

/** Russian dictionary. */
export const ru = {
  'source.section': 'Контейнеры VOS',
  'source.root': 'контейнеры',
  'source.rootHint': 'Показать контейнеры приложений VOS',
  'source.back': 'Назад',
  'source.empty': 'Нет доступных контейнеров приложений VOS',
} satisfies Record<VosContainerKey, string>

/** Portuguese dictionary. */
export const pt = {
  'source.section': 'Contêineres VOS',
  'source.root': 'contêineres',
  'source.rootHint': 'Mostrar contêineres de aplicativos VOS',
  'source.back': 'Voltar',
  'source.empty': 'Nenhum contêiner de aplicativo VOS',
} satisfies Record<VosContainerKey, string>
