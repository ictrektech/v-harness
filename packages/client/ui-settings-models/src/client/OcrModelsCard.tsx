import { useCallback, useEffect, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { en } from './locales.ts'
import css from './OcrModelsCard.module.css'
import styles from './ModelsSection.module.css'

/** One local OCR engine offered for local recognition. */
interface OcrModel {
  id: string
  name: string
  role: string
  ready?: boolean
}

/** The gateway's local OCR switches and the engines it can offer. */
interface OcrConfig {
  localCompute: boolean
  invoiceOcr: boolean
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

async function save(localCompute: boolean, invoiceOcr: boolean, model: string): Promise<void> {
  const response = await fetch('/__vh/reimbursement/ocr', {
    method: 'PUT',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ localCompute, invoiceOcr, model }),
  })
  if (!response.ok) throw new Error(`reimbursement/ocr: ${String(response.status)}`)
}

/**
 * Pick the local OCR engine and the two local-compute switches.
 *
 * Local compute gates every V-Lens call; the invoice switch chooses whether
 * invoice recognition uses local OCR or the conversation model. Neither choice
 * changes the conversation model above.
 * @param props - localized copy of the Models section.
 * @returns the local OCR card.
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

  const update = useCallback((changes: Partial<Pick<OcrConfig, 'localCompute' | 'invoiceOcr' | 'model'>>): void => {
    if (saving || config === undefined) return
    const previous = config
    const next = { ...config, ...changes }
    setConfig(next)
    setSaveFailed(false)
    setSaving(true)
    void save(next.localCompute, next.invoiceOcr, next.model)
      .catch(() => {
        setConfig(previous)
        setSaveFailed(true)
      })
      .finally(() => { setSaving(false) })
  }, [saving, config])
  const changeLocalCompute = useCallback((localCompute: boolean): void => {
    if (config === undefined) return
    update({ localCompute, invoiceOcr: localCompute && config.invoiceOcr })
  }, [update, config])
  const changeInvoice = useCallback((invoiceOcr: boolean): void => {
    if (config === undefined || !config.localCompute) return
    update({ invoiceOcr })
  }, [update, config])
  const changeModel = useCallback((event: { readonly currentTarget: { readonly value: string } }): void => {
    update({ model: event.currentTarget.value })
  }, [update])

  if (loadFailed) return <section className={css.card}><p role="alert">{t('ocrUnavailable')}</p></section>
  if (config === undefined) return <section className={css.card}><p>{t('ocrLoading')}</p></section>

  return <section className={css.card} aria-labelledby="models-ocr-title">
    <h3 id="models-ocr-title" className={css.title}>{t('ocrTitle')}</h3>
    <p className={css.intro}>{t('ocrIntro')}</p>
    <div className={css.row}>
      <span className={css.label}>{t('ocrEnabled')}</span>
      <Switch
        checked={config.localCompute}
        disabled={saving}
        label={t('ocrEnabled')}
        onChange={changeLocalCompute}
      />
    </div>
    <div className={css.row}>
      <span className={css.label}>{t('ocrInvoice')}</span>
      <Switch
        checked={config.invoiceOcr}
        disabled={saving || !config.localCompute}
        label={t('ocrInvoice')}
        onChange={changeInvoice}
      />
    </div>
    <div className={css.row}>
      <label className={css.label} htmlFor="models-ocr-select">{t('ocrModel')}</label>
      <select
        id="models-ocr-select"
        className={`${css.select} ${styles['selectInput']}`}
        value={config.model}
        disabled={saving || !config.available || !config.localCompute}
        onChange={changeModel}
      >
        {config.models.map(model => <option key={model.id} value={model.id}>
          {model.id === 'auto' ? `${model.name} (auto)` : model.name}
        </option>)}
      </select>
    </div>
    {!config.localCompute && <p className={css.hint}>{t('ocrDisabledHint')}</p>}
    {config.localCompute && !config.invoiceOcr && <p className={css.hint}>{t('ocrInvoiceOffHint')}</p>}
    {!config.available && <p className={css.hint}>{t('ocrUnavailable')}</p>}
    {saveFailed && <p role="alert">{t('ocrSaveFailed')}</p>}
  </section>
}
