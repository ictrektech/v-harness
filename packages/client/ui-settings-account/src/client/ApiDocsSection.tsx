import { useEffect, useState } from 'react'
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'

export type ApiDocsKey = 'title' | 'language' | 'loading' | 'failed' | 'copy' | 'copied' | 'footnotes'

export const apiDocsEn = {
  title: 'API documentation', language: 'en', loading: 'Loading API documentation…',
  failed: 'Could not load API documentation. Reopen this section to retry.',
  copy: 'Copy', copied: 'Copied', footnotes: 'Footnotes',
} satisfies Record<ApiDocsKey, string>

export const apiDocsZh = {
  title: 'API 文档', language: 'zh', loading: '正在加载 API 文档…',
  failed: '无法加载 API 文档，请重新打开此页面重试。',
  copy: '复制', copied: '已复制', footnotes: '脚注',
} satisfies Record<ApiDocsKey, string>

export const apiDocsJa = {
  title: 'API ドキュメント', language: 'ja', loading: 'API ドキュメントを読み込み中…',
  failed: 'API ドキュメントを読み込めませんでした。このセクションを再度開いて再試行してください。',
  copy: 'コピー', copied: 'コピーしました', footnotes: '注釈',
} satisfies Record<ApiDocsKey, string>

export const apiDocsEs = {
  title: 'Documentación de API', language: 'es', loading: 'Cargando documentación de API…',
  failed: 'No se pudo cargar la documentación de API. Vuelve a abrir esta sección para intentarlo de nuevo.',
  copy: 'Copiar', copied: 'Copiado', footnotes: 'Notas al pie',
} satisfies Record<ApiDocsKey, string>

export const apiDocsFr = {
  title: 'Documentation de l\'API', language: 'fr', loading: 'Chargement de la documentation de l\'API…',
  failed: 'Impossible de charger la documentation de l\'API. Rouvrez cette section pour réessayer.',
  copy: 'Copier', copied: 'Copié', footnotes: 'Notes de bas de page',
} satisfies Record<ApiDocsKey, string>

export const apiDocsDe = {
  title: 'API-Dokumentation', language: 'de', loading: 'API-Dokumentation wird geladen…',
  failed: 'Die API-Dokumentation konnte nicht geladen werden. Öffnen Sie diesen Abschnitt erneut, um es zu versuchen.',
  copy: 'Kopieren', copied: 'Kopiert', footnotes: 'Fußnoten',
} satisfies Record<ApiDocsKey, string>

export const apiDocsRu = {
  title: 'Документация API', language: 'ru', loading: 'Загрузка документации API…',
  failed: 'Не удалось загрузить документацию API. Откройте этот раздел снова, чтобы повторить попытку.',
  copy: 'Копировать', copied: 'Скопировано', footnotes: 'Примечания',
} satisfies Record<ApiDocsKey, string>

export const apiDocsPt = {
  title: 'Documentação da API', language: 'pt', loading: 'Carregando documentação da API…',
  failed: 'Não foi possível carregar a documentação da API. Reabra esta seção para tentar novamente.',
  copy: 'Copiar', copied: 'Copiado', footnotes: 'Notas de rodapé',
} satisfies Record<ApiDocsKey, string>

export function ApiDocsSection({ t }: PropsLocale<'settings.vh-api'>) {
  const language = t('language')
  const [document, setDocument] = useState<{ language: string; text: string | null }>()
  useEffect(() => {
    const controller = new AbortController()
    void fetch(`/__vh/api-docs/${language}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status))
        return response.text()
      })
      .then((text) => { if (!controller.signal.aborted) setDocument({ language, text }) })
      .catch(() => { if (!controller.signal.aborted) setDocument({ language, text: null }) })
    return () => { controller.abort() }
  }, [language])
  if (document?.language !== language) return <p role="status">{t('loading')}</p>
  if (document.text === null) return <p role="alert">{t('failed')}</p>
  return <MarkdownText text={document.text} labels={{
    code: { copyLabel: t('copy'), copiedLabel: t('copied') }, footnotes: t('footnotes'),
  }} />
}
