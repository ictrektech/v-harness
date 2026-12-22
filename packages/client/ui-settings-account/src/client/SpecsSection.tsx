import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { deletePack, deleteUpload, loadSpecs, uploadSpec, type SpecsDocument } from './specs-api.ts'
import css from './SpecsSection.module.css'

type SpecsTab = 'uploads' | 'packs'

/**
 * Render the correctness-gate standard specs section: upload standard documents,
 * switch between the uploaded list and compiled spec packs, and remove entries.
 * @param props - localized copy for this section.
 * @returns the settings section.
 */
export function SpecsSection({ t }: PropsLocale<'settings.vh-specs'>) {
  const [document, setDocument] = useState<SpecsDocument>()
  const [tab, setTab] = useState<SpecsTab>('uploads')
  const [failed, setFailed] = useState(false)
  const [uploadFailed, setUploadFailed] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)
  const [busy, setBusy] = useState<string>()
  const inputRef = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setDocument(await loadSpecs())
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadSpecs(controller.signal)
      .then((next) => { if (!controller.signal.aborted) setDocument(next) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort() }
  }, [])

  if (failed) return <p role="alert">{t('failed')}</p>
  if (document === undefined) return <p role="status">{t('loading')}</p>

  const onFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? [])
    if (files.length === 0) return
    setUploadFailed(false)
    setDeleteFailed(false)
    setBusy('upload')
    void (async () => {
      let uploadFailed = false
      for (const file of files) {
        try {
          await uploadSpec(file)
        } catch (_error) {
          uploadFailed = true
        }
      }
      if (uploadFailed) setUploadFailed(true)
      await refresh()
    })()
      .catch(() => { setUploadFailed(true) })
      .finally(() => {
        setBusy(undefined)
        if (inputRef.current !== null) inputRef.current.value = ''
      })
  }

  const removeUpload = (name: string): void => {
    setUploadFailed(false)
    setDeleteFailed(false)
    setBusy(name)
    void deleteUpload(name)
      .then(refresh)
      .catch(() => { setDeleteFailed(true) })
      .finally(() => { setBusy(undefined) })
  }

  const removePack = (unit: string, scene: string): void => {
    setUploadFailed(false)
    setDeleteFailed(false)
    setBusy(`${unit}/${scene}`)
    void deletePack(unit, scene)
      .then(refresh)
      .catch(() => { setDeleteFailed(true) })
      .finally(() => { setBusy(undefined) })
  }

  return <div className={css.section}>
    <p className={css.description}>{t('description')}</p>
    {uploadFailed && <p role="alert">{t('uploadFailed')}</p>}
    {deleteFailed && <p role="alert">{t('deleteFailed')}</p>}
    <section className={css.group}>
      <label className={css.uploadLabel}>
        <span>{busy === 'upload' ? t('uploading') : t('uploadLabel')}</span>
        <input
          ref={inputRef}
          className={css.fileInput}
          type="file"
          accept=".docx,.md,.txt"
          multiple
          disabled={busy !== undefined}
          onChange={onFileChange}
        />
      </label>
      <p className={css.hint}>{t('uploadHint')}</p>
    </section>
    <div className={css.tabs} role="tablist">
      <button
        type="button"
        role="tab"
        className={css.tab}
        aria-selected={tab === 'uploads'}
        onClick={() => { setTab('uploads') }}
      >{t('uploads')} ({document.uploads.length})</button>
      <button
        type="button"
        role="tab"
        className={css.tab}
        aria-selected={tab === 'packs'}
        onClick={() => { setTab('packs') }}
      >{t('packs')} ({document.packs.length})</button>
    </div>
    {tab === 'uploads'
      ? (document.uploads.length === 0
        ? <p className={css.description}>{t('uploadsEmpty')}</p>
        : <ul className={css.list}>
          {document.uploads.map(entry => <li key={entry.name} className={css.row}>
            <span className={css.name}>{entry.name}</span>
            <button
              type="button"
              className={css.action}
              disabled={busy !== undefined}
              onClick={() => { removeUpload(entry.name) }}
            >{t('delete')}</button>
          </li>)}
        </ul>)
      : (document.packs.length === 0
        ? <p className={css.description}>{t('packsEmpty')}</p>
        : <ul className={css.list}>
          {document.packs.map(pack => <li key={`${pack.unit}/${pack.scene}`} className={css.row}>
            <span className={css.name}>{[pack.unit, pack.scene, `v${pack.version}`].join(' · ')}</span>
            <button
              type="button"
              className={css.action}
              disabled={busy !== undefined}
              onClick={() => { removePack(pack.unit, pack.scene) }}
            >{t('delete')}</button>
          </li>)}
        </ul>)}
  </div>
}
