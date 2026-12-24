import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  Button,
  FileTypeIcon,
  fileExtension,
  fileSizeText,
  IconDeliverDocRegular,
  IconLayersOutlineRegular,
  IconTrashOutlineRegular,
  IconUploadOutlineRegular,
  SegmentedTabs,
  Tag,
  Tooltip,
  type SegmentedTab,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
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
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setDocument(await loadSpecs())
  }, [])

  const openPicker = useCallback((): void => {
    inputRef.current?.click()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadSpecs(controller.signal)
      .then((next) => { if (!controller.signal.aborted) setDocument(next) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort() }
  }, [])

  const uploadFiles = useCallback((files: readonly File[]): void => {
    if (files.length === 0 || busy !== undefined) return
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
      .finally(() => { setBusy(undefined) })
  }, [busy, refresh])

  if (failed) return <p role="alert">{t('failed')}</p>
  if (document === undefined) return <p role="status">{t('loading')}</p>

  const onFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    uploadFiles(files)
  }

  const onDragOver = (event: DragEvent<HTMLElement>): void => {
    if (busy !== undefined) return
    event.preventDefault()
    setDragOver(true)
  }

  const onDragLeave = (event: DragEvent<HTMLElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false)
  }

  const onDrop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault()
    setDragOver(false)
    uploadFiles(Array.from(event.dataTransfer.files))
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

  const tabs: [SegmentedTab<SpecsTab>, SegmentedTab<SpecsTab>] = [
    {
      value: 'uploads',
      label: `${t('uploads')} (${document.uploads.length})`,
      id: 'specs-tab-uploads',
      panelId: 'specs-panel-uploads',
    },
    {
      value: 'packs',
      label: `${t('packs')} (${document.packs.length})`,
      id: 'specs-tab-packs',
      panelId: 'specs-panel-packs',
    },
  ]
  const activeTab = tabs.find(item => item.value === tab) ?? tabs[0]

  return <div className={css.section}>
    <p className={css.description}>{t('description')}</p>
    {uploadFailed && <p className={css.alert} role="alert">{t('uploadFailed')}</p>}
    {deleteFailed && <p className={css.alert} role="alert">{t('deleteFailed')}</p>}
    <section
      className={css.uploadCard}
      data-drag-over={dragOver || undefined}
      aria-busy={busy === 'upload' || undefined}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <span className={css.uploadIcon} aria-hidden="true"><IconUploadOutlineRegular size={18} /></span>
      <div className={css.uploadCopy}>
        <span className={css.uploadTitle}>{t('uploadLabel')}</span>
        <span className={css.hint}>{t('uploadHint')}</span>
      </div>
      <Button
        className={css.chooseButton}
        variant="outline"
        icon={<IconUploadOutlineRegular size={14} />}
        disabled={busy !== undefined}
        onClick={openPicker}
      >{busy === 'upload' ? t('uploading') : t('chooseFiles')}</Button>
      <input
        ref={inputRef}
        className={css.fileInput}
        type="file"
        accept=".docx,.md,.txt"
        multiple
        tabIndex={-1}
        disabled={busy !== undefined}
        onChange={onFileChange}
      />
    </section>
    <div className={css.library}>
      <SegmentedTabs items={tabs} value={tab} onChange={setTab} label={t('title')} size="sm" />
      <div className={css.panel} id={activeTab.panelId} role="tabpanel" aria-labelledby={activeTab.id}>
        {tab === 'uploads'
          ? (document.uploads.length === 0
            ? <div className={css.empty}>
              <span className={css.emptyIcon} aria-hidden="true"><IconDeliverDocRegular size={20} /></span>
              <p className={css.emptyText}>{t('uploadsEmpty')}</p>
            </div>
            : <ul className={css.list}>
              {document.uploads.map((entry) => {
                const extension = fileExtension(entry.name).toUpperCase()
                return <li key={entry.name} className={css.row}>
                  <span className={css.fileIcon} aria-hidden="true"><FileTypeIcon path={entry.name} size={22} /></span>
                  <div className={css.rowCopy}>
                    <span className={css.name}>{entry.name}</span>
                    <span className={css.meta}>{fileSizeText(entry.size)}</span>
                  </div>
                  {extension === '' ? null : <Tag tone="neutral">{extension}</Tag>}
                  <Tooltip label={t('delete')} side="top" portal>
                    <button
                      type="button"
                      className={`${css.iconButton} ${css.iconButtonDanger}`}
                      aria-label={t('delete')}
                      disabled={busy !== undefined}
                      onClick={() => { removeUpload(entry.name) }}
                    >
                      <IconTrashOutlineRegular size={14} />
                    </button>
                  </Tooltip>
                </li>
              })}
            </ul>)
          : (document.packs.length === 0
            ? <div className={css.empty}>
              <span className={css.emptyIcon} aria-hidden="true"><IconLayersOutlineRegular size={20} /></span>
              <p className={css.emptyText}>{t('packsEmpty')}</p>
            </div>
            : <ul className={css.list}>
              {document.packs.map(pack => <li key={`${pack.unit}/${pack.scene}`} className={css.row}>
                <span className={css.packIcon} aria-hidden="true"><IconLayersOutlineRegular size={20} /></span>
                <div className={css.rowCopy}>
                  <span className={css.name}>{[pack.unit, pack.scene].join(' · ')}</span>
                </div>
                <Tag tone="success">{pack.version}</Tag>
                <Tooltip label={t('delete')} side="top" portal>
                  <button
                    type="button"
                    className={`${css.iconButton} ${css.iconButtonDanger}`}
                    aria-label={t('delete')}
                    disabled={busy !== undefined}
                    onClick={() => { removePack(pack.unit, pack.scene) }}
                  >
                    <IconTrashOutlineRegular size={14} />
                  </button>
                </Tooltip>
              </li>)}
            </ul>)}
      </div>
    </div>
  </div>
}
