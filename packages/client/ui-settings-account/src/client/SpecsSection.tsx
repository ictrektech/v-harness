import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './SpecsSection.module.css'

/** One uploaded standard document. */
interface UploadEntry {
  name: string
  size: number
  uploadedAt: number
}

/** One compiled spec pack: a unit's scene definition. */
interface PackEntry {
  unit: string
  scene: string
  version: string
}

/** The gateway's answer: the tenant's uploads and compiled packs. */
interface SpecsDocument {
  uploads: UploadEntry[]
  packs: PackEntry[]
}

async function loadSpecs(signal?: AbortSignal): Promise<SpecsDocument> {
  const response = await fetch('/__vh/specs', { cache: 'no-store', credentials: 'same-origin', ...(signal === undefined ? {} : { signal }) })
  if (!response.ok) throw new Error(`specs: ${String(response.status)}`)
  return await response.json() as SpecsDocument
}

async function uploadSpec(file: File): Promise<void> {
  const response = await fetch(`/__vh/specs/upload?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  })
  if (!response.ok) throw new Error(`specs/upload: ${String(response.status)}`)
}

async function deleteUpload(name: string): Promise<void> {
  const response = await fetch(`/__vh/specs/upload?name=${encodeURIComponent(name)}`, {
    method: 'DELETE',
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`specs/upload: ${String(response.status)}`)
}

async function deletePack(unit: string, scene: string): Promise<void> {
  const response = await fetch(`/__vh/specs/pack?unit=${encodeURIComponent(unit)}&scene=${encodeURIComponent(scene)}`, {
    method: 'DELETE',
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`specs/pack: ${String(response.status)}`)
}

/**
 * Render the correctness-gate standard specs section: upload standard documents,
 * list them, and list or remove compiled spec packs.
 * @param props - localized copy for this section.
 * @returns the settings section.
 */
export function SpecsSection({ t }: PropsLocale<'settings.vh-specs'>) {
  const [document, setDocument] = useState<SpecsDocument>()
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
    const file = event.target.files?.[0]
    if (file === undefined) return
    setUploadFailed(false)
    setDeleteFailed(false)
    setBusy('upload')
    void uploadSpec(file)
      .then(refresh)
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
      <h3 className={css.groupTitle}>{t('uploads')}</h3>
      <label className={css.uploadLabel}>
        <span>{busy === 'upload' ? t('uploading') : t('uploadLabel')}</span>
        <input
          ref={inputRef}
          className={css.fileInput}
          type="file"
          accept=".docx,.md,.txt"
          disabled={busy !== undefined}
          onChange={onFileChange}
        />
      </label>
      <p className={css.hint}>{t('uploadHint')}</p>
      {document.uploads.length === 0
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
        </ul>}
    </section>
    <section className={css.group}>
      <h3 className={css.groupTitle}>{t('packs')}</h3>
      {document.packs.length === 0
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
        </ul>}
    </section>
  </div>
}
