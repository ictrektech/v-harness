import { useCallback, useEffect, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { en } from './locales.ts'
import css from './OcrModelsCard.module.css'
import styles from './ModelsSection.module.css'

/** One local OCR engine offered for invoice recognition. */
interface OcrModel {
  id: string
  name: string
  role: string
  ready?: boolean
}

/** The gateway's recognition settings and the engines it can offer. */
interface OcrConfig {
  enabled: boolean
  model: string
  models: OcrModel[]
  available: boolean
}

async function load(signal: AbortSignal): Promise<OcrConfig> {
  const response = await fetch('/__vh/reimbursement/ocr', {
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) throw new Error(`reimbursement/ocr: ${String(response.status)}`)
  return await response.json() as OcrConfig
}

async function save(enabled: boolean, model: string): Promise<void> {
  const response = await fetch('/__vh/reimbursement/ocr', {
    method: 'PUT',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled, model }),
  })
  if (!response.ok) throw new Error(`reimbursement/ocr: ${String(response.status)}`)
}

/**
 * Pick the local OCR engine used for invoice recognition.
 *
 * This choice is stored beside the Session model, never as it: changing the
 * OCR engine leaves the conversation model and any running step untouched.
 * @param props - localized copy of the Models section.
 * @returns the recognition card.
 */
export function OcrModelsCard({ t }: { t: (key: keyof typeof en) => string }) {
  const [config, setConfig] = useState<OcrConfig>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
      .then((next) => { if (!controller.signal.aborted) setConfig(next) })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
    return () => { controller.abort() }
  }, [])

  const update = useCallback((enabled: boolean, model: string): void => {
    if (saving || config === undefined) return
    const previous = config
    setConfig({ ...config, enabled, model })
    setSaveFailed(false)
    setSaving(true)
    void save(enabled, model)
      .catch(() => {
        setConfig(previous)
        setSaveFailed(true)
      })
      .finally(() => { setSaving(false) })
  }, [saving, config])
  const changeEnabled = useCallback((enabled: boolean): void => {
    if (config !== undefined) update(enabled, config.model)
  }, [update, config])
  const changeModel = useCallback((event: { readonly currentTarget: { readonly value: string } }): void => {
    if (config !== undefined) update(config.enabled, event.currentTarget.value)
  }, [update, config])

  if (loadFailed) return <section className={css.card}><p role="alert">{t('ocrUnavailable')}</p></section>
  if (config === undefined) return <section className={css.card}><p>{t('ocrLoading')}</p></section>

  return <section className={css.card} aria-labelledby="models-ocr-title">
    <h3 id="models-ocr-title" className={css.title}>{t('ocrTitle')}</h3>
    <p className={css.intro}>{t('ocrIntro')}</p>
    <div className={css.row}>
      <span className={css.label}>{t('ocrEnabled')}</span>
      <Switch
        checked={config.enabled}
        disabled={saving}
        label={t('ocrEnabled')}
        onChange={changeEnabled}
      />
    </div>
    <div className={css.row}>
      <label className={css.label} htmlFor="models-ocr-select">{t('ocrModel')}</label>
      <select
        id="models-ocr-select"
        className={`${css.select} ${styles['selectInput']}`}
        value={config.model}
        disabled={saving || !config.available || !config.enabled}
        onChange={changeModel}
      >
        {config.models.map(model => <option key={model.id} value={model.id}>
          {model.id === 'auto' ? `${model.name} (auto)` : model.name}
        </option>)}
      </select>
    </div>
    {!config.enabled && <p className={css.hint}>{t('ocrDisabledHint')}</p>}
    {!config.available && <p className={css.hint}>{t('ocrUnavailable')}</p>}
    {saveFailed && <p role="alert">{t('ocrSaveFailed')}</p>}
  </section>
}
