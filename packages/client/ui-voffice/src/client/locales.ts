/** Copy for the V-Office `@` source. */

import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** Locale namespace owning this plugin's copy. */
export const NS = 'ui-voffice'

/** Chinese dictionary; its key set is the source of truth. */
export const zh = {
  'source.section': 'V-Office',
  'source.root': '我的文档',
  'source.rootHint': '查看全部文档',
  'source.back': '返回',
  'source.empty': '还没有文档，可以在 V-Office 里新建',
  'source.failed': '无法读取文档列表',
  'source.kindWord': 'Word 文档',
  'source.kindSheet': '表格',
  'source.kindSlides': '演示文稿',
  'source.kindPdf': 'PDF',
} as const

/** Keys this plugin translates. */
export type VofficeKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** The V-Office `@` document source. */
    'ui-voffice': VofficeKey
  }
}

/** English dictionary, checked complete against {@link zh}. */
export const en = {
  'source.section': 'V-Office',
  // No space in the folder token: the reference trigger ends at whitespace,
  // so a spaced name would break the descended `@…/` draft it writes.
  'source.root': 'Documents',
  'source.rootHint': 'Show every document',
  'source.back': 'Back',
  'source.empty': 'No documents yet — create one in V-Office',
  'source.failed': 'Could not read the document list',
  'source.kindWord': 'Word document',
  'source.kindSheet': 'Spreadsheet',
  'source.kindSlides': 'Presentation',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>

/** Japanese dictionary. */
export const ja = {
  'source.section': 'V-Office',
  'source.root': 'ドキュメント',
  'source.rootHint': 'すべてのドキュメントを表示',
  'source.back': '戻る',
  'source.empty': 'ドキュメントはまだありません。V-Office で作成できます',
  'source.failed': 'ドキュメント一覧を読み込めませんでした',
  'source.kindWord': 'Word 文書',
  'source.kindSheet': 'スプレッドシート',
  'source.kindSlides': 'プレゼンテーション',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>

/** Spanish dictionary. */
export const es = {
  'source.section': 'V-Office',
  'source.root': 'Documentos',
  'source.rootHint': 'Mostrar todos los documentos',
  'source.back': 'Atrás',
  'source.empty': 'Aún no hay documentos: cree uno en V-Office',
  'source.failed': 'No se pudo leer la lista de documentos',
  'source.kindWord': 'Documento Word',
  'source.kindSheet': 'Hoja de cálculo',
  'source.kindSlides': 'Presentación',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>

/** French dictionary. */
export const fr = {
  'source.section': 'V-Office',
  'source.root': 'Documents',
  'source.rootHint': 'Afficher tous les documents',
  'source.back': 'Retour',
  'source.empty': 'Aucun document pour le moment — créez-en un dans V-Office',
  'source.failed': 'Impossible de lire la liste des documents',
  'source.kindWord': 'Document Word',
  'source.kindSheet': 'Classeur',
  'source.kindSlides': 'Présentation',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>

/** German dictionary. */
export const de = {
  'source.section': 'V-Office',
  'source.root': 'Dokumente',
  'source.rootHint': 'Alle Dokumente anzeigen',
  'source.back': 'Zurück',
  'source.empty': 'Noch keine Dokumente — legen Sie eines in V-Office an',
  'source.failed': 'Die Dokumentliste konnte nicht gelesen werden',
  'source.kindWord': 'Word-Dokument',
  'source.kindSheet': 'Tabelle',
  'source.kindSlides': 'Präsentation',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>

/** Russian dictionary. */
export const ru = {
  'source.section': 'V-Office',
  'source.root': 'Документы',
  'source.rootHint': 'Показать все документы',
  'source.back': 'Назад',
  'source.empty': 'Документов пока нет — создайте их в V-Office',
  'source.failed': 'Не удалось прочитать список документов',
  'source.kindWord': 'Документ Word',
  'source.kindSheet': 'Таблица',
  'source.kindSlides': 'Презентация',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>

/** Portuguese dictionary. */
export const pt = {
  'source.section': 'V-Office',
  'source.root': 'Documentos',
  'source.rootHint': 'Mostrar todos os documentos',
  'source.back': 'Voltar',
  'source.empty': 'Ainda não há documentos — crie um no V-Office',
  'source.failed': 'Não foi possível ler a lista de documentos',
  'source.kindWord': 'Documento Word',
  'source.kindSheet': 'Planilha',
  'source.kindSlides': 'Apresentação',
  'source.kindPdf': 'PDF',
} satisfies Record<VofficeKey, string>
