import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ComposerAttachment, ComposerAttachmentsProps, ComposerImageAttachment,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  IconCloseFillRegular, IconRefreshOutlineRegular, IconWarningOutlineRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { AttachmentRail } from '../AttachmentRail.tsx'
import type { AttachmentRailItem } from '../AttachmentRail.tsx'
import { DropOverlay } from '../DropOverlay.tsx'
import { FileCard } from '../FileCard.tsx'
import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { RegionPicker } from './RegionPicker.tsx'
import { formatRegionToken, formatStrokeToken, regionSummary, type Region, type RegionRole, type Stroke } from './region-format.ts'
import {
  attachmentRailLabels, dropOverlayLabels, fileCardLabels, lightboxLabels, regionPickerLabels,
} from './labels.ts'
import { installDocumentDropEvents } from './drop-events.ts'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './ComposerAttachments.module.css'

/** Rail item retaining its browser-owned attachment for callbacks. */
interface ComposerRailItem extends AttachmentRailItem {
  attachment: ComposerAttachment
}

/** File transfer lookup injected by this attachment implementation. */
export interface ComposerAttachmentsInjected {
  readonly readFileDrag: (transfer: DataTransfer) => File | undefined
}

/** The owner share and locale seat the attachment rail reads from its slot props. */
type ComposerAttachmentsInput = Pick<ComposerAttachmentsProps,
  | 'attachments' | 'canAcceptDrop' | 'onAddFiles' | 'onRemoveAttachment' | 'uploads' | 'onRetryFile'
  | 'uploadFailureText' | 'dropLimits' | 'onInsertRegion' | 't' | 'useDocumentPortal'>

/** One rail item: the pending-file card, or the image thumbnail with its progress and removal. */
function ComposerRailCard({
  attachment, uploads, t, uploadFailureText, onRemove, onRetry, onOpenPreview, markBadge, marked, onToggleMark,
}: {
  readonly attachment: ComposerAttachment
  readonly uploads: ComposerAttachmentsInput['uploads']
  readonly t: ComposerAttachmentsInput['t']
  readonly uploadFailureText: ComposerAttachmentsInput['uploadFailureText']
  readonly onRemove: ComposerAttachmentsInput['onRemoveAttachment']
  readonly onRetry: ComposerAttachmentsInput['onRetryFile']
  readonly onOpenPreview: (attachment: ComposerImageAttachment) => void
  /** Badge text of the region picker toggle; absent when the picker is unavailable or the upload failed. */
  readonly markBadge?: string | undefined
  readonly marked: boolean
  readonly onToggleMark?: (attachment: ComposerImageAttachment) => void
}) {
  const remove = useCallback((): void => { onRemove(attachment.id) }, [attachment.id, onRemove])
  const retry = useCallback((): void => { onRetry(attachment.id) }, [attachment.id, onRetry])
  const upload = uploads[attachment.id]
  if (attachment.kind === 'file') {
    return (
      <FileCard
        name={attachment.file.name || t('file.label')}
        bytes={attachment.file.size}
        state={upload === undefined || upload.status === 'uploading'
          ? 'uploading'
          : upload.status === 'ready' ? 'ready' : 'error'}
        {...upload?.status === 'uploading' && upload.total !== undefined && upload.total > 0
          ? { progress: upload.loaded / upload.total }
          : {}}
        labels={fileCardLabels(t, attachment.file.name)}
        onRemove={remove}
        onRetry={retry}
      />
    )
  }
  // An uploading image shows its progress; a failed upload turns the thumbnail into its retry
  // control, except one the Host refused, which explains why and leaves removal as the way out.
  // The refusal is the only explanation of its warning, so a tap or click also pins it.
  const name = attachment.file.name || t('image.pending')
  const refusal = upload?.status === 'error' && upload.reason !== undefined
    ? uploadFailureText(upload.reason)
    : undefined
  return (
    <div className={css.imageItem}>
      {refusal !== undefined
        ? (
          <Tooltip label={refusal} side="top" delayMs={300} portal openOnClick>
            <button
              type="button"
              className={`${css.thumbnail} ${css.thumbnailFailed} ${css.thumbnailRefused}`}
              aria-label={refusal}
            >
              <img src={attachment.previewUrl} alt="" />
              <span className={css.failureGlyph} aria-hidden><IconWarningOutlineRegular size={16} /></span>
            </button>
          </Tooltip>
        )
        : upload?.status === 'error'
          ? (
            <Tooltip label={t('file.uploadFailed')} side="top" delayMs={300} portal>
              <button
                type="button"
                className={`${css.thumbnail} ${css.thumbnailFailed}`}
                aria-label={t('file.retry', { name })}
                onClick={() => { onRetry(attachment.id) }}
              >
                <img src={attachment.previewUrl} alt="" />
                <span className={css.failureGlyph} aria-hidden><IconRefreshOutlineRegular size={16} /></span>
              </button>
            </Tooltip>
          )
          : (
            <button
              type="button"
              className={css.thumbnail}
              title={t('image.openOriginal')}
              aria-busy={upload?.status === 'uploading'}
              onClick={() => { onOpenPreview(attachment) }}
            >
              <img src={attachment.previewUrl} alt={name} />
            </button>
          )}
      {upload?.status === 'uploading' && (
        <span className={css.progressTrack} aria-hidden>
          <span
            className={css.progressBar}
            style={upload.total === undefined || upload.total <= 0
              ? undefined
              : { width: `${String(Math.min(1, upload.loaded / upload.total) * 100)}%` }}
          />
        </span>
      )}
      {markBadge !== undefined && attachment.kind === 'image' && (
        <button
          type="button"
          className={marked ? `${css.regionBadge} ${css.regionBadgeOn}` : css.regionBadge}
          title={t('image.region.title')}
          aria-label={t('image.region.open')}
          onClick={() => { onToggleMark?.(attachment) }}
        >
          {markBadge}
        </button>
      )}
      <button
        type="button"
        className={css.remove}
        aria-label={t('image.remove', { name })}
        onClick={() => { onRemove(attachment.id) }}
      >
        <IconCloseFillRegular size={12} />
      </button>
    </div>
  )
}

/** Draft image previews, pending-file cards, drop target, and original-image preview. */
export function ComposerAttachments({
  attachments, canAcceptDrop, onAddFiles, onRemoveAttachment, uploads, onRetryFile, uploadFailureText,
  dropLimits, t, readFileDrag, onInsertRegion, useDocumentPortal,
}: ComposerAttachmentsInput & InjectFace<ComposerAttachmentsInjected>) {
  const Portal = useDocumentPortal()
  const [preview, setPreview] = useState<ComposerImageAttachment | null>(null)
  const [measuring, setMeasuring] = useState<ComposerImageAttachment | null>(null)
  // Boxes and strokes per draft image; strokes only exist on the subject.
  const [marks, setMarks] = useState<ReadonlyMap<string, { regions: readonly Region[]; strokes: readonly Stroke[] }>>(new Map())
  const [dragActive, setDragActive] = useState(false)
  const dragDepth = useRef(0)
  const closePreview = useCallback(() => { setPreview(null) }, [])
  useEffect(() => {
    if (preview !== null && !attachments.some(attachment => attachment.id === preview.id)) setPreview(null)
  }, [attachments, preview])

  useEffect(() => {
    if (measuring !== null && !attachments.some(attachment => attachment.id === measuring.id)) setMeasuring(null)
  }, [attachments, measuring])

  useEffect(() => {
    return installDocumentDropEvents(canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag)
  }, [canAcceptDrop, onAddFiles, readFileDrag])

  // The first image is the subject, every later one is material — that order is
  // the role, so the picker needs no colour switch.
  const images = useMemo(
    () => attachments.filter((attachment): attachment is ComposerImageAttachment => attachment.kind === 'image'),
    [attachments],
  )
  const roleOf = useCallback(
    (id: string): RegionRole => (images[0]?.id === id ? 'cut' : 'place'),
    [images],
  )
  // The picker opens only on request: uploading a picture drops a thumbnail and
  // nothing else. The ①② badge on that thumbnail opens and closes it, so an
  // upload never covers the conversation with a panel the user did not ask for.

  const remember = useCallback((id: string, regions: readonly Region[], strokes: readonly Stroke[]) => {
    setMarks((current) => {
      const next = new Map(current)
      if (regions.length === 0 && strokes.length === 0) next.delete(id)
      else next.set(id, { regions, strokes })
      return next
    })
  }, [])

  const railItems = useMemo<ComposerRailItem[]>(() => attachments.map(attachment => ({
    id: attachment.id,
    attachment,
  })), [attachments])
  const renderRailItem = useCallback((item: ComposerRailItem) => {
    const attachment = item.attachment
    const mark = attachment.kind === 'image' ? marks.get(attachment.id) : undefined
    const marked = ((mark?.regions.length ?? 0) + (mark?.strokes.length ?? 0)) > 0
    return (
      <ComposerRailCard
        attachment={item.attachment}
        uploads={uploads}
        t={t}
        uploadFailureText={uploadFailureText}
        onRemove={onRemoveAttachment}
        onRetry={onRetryFile}
        onOpenPreview={setPreview}
        markBadge={onInsertRegion !== undefined && attachment.kind === 'image' && uploads[attachment.id]?.status !== 'error'
          ? roleOf(attachment.id) === 'cut' ? '①' : '②'
          : undefined}
        marked={marked}
        onToggleMark={toggleMark}
      />
    )
  }, [marks, onInsertRegion, onRemoveAttachment, onRetryFile, roleOf, setPreview, t, uploadFailureText, uploads])

  const measuringMark = measuring === null ? undefined : marks.get(measuring.id)
  const measuringRegions = measuringMark?.regions ?? []
  const measuringStrokes = measuringMark?.strokes ?? []
  const toggleMark = useCallback((target: ComposerImageAttachment): void => {
    setMeasuring(current => current?.id === target.id ? null : target)
  }, [])
  const changeRegions = useCallback((regions: readonly Region[]): void => {
    if (measuring === null) return
    remember(measuring.id, regions, measuringStrokes)
  }, [measuring, measuringStrokes, remember])
  const changeStrokes = useCallback((strokes: readonly Stroke[]): void => {
    if (measuring === null) return
    remember(measuring.id, measuringRegions, strokes)
  }, [measuring, measuringRegions, remember])
  const confirmPicker = useCallback((regions: readonly Region[], strokes: readonly Stroke[]): void => {
    if (measuring === null) return
    const role = roleOf(measuring.id)
    // The model receives the pictures in this order and can see no draft
    // id, so the position is the one handle both sides share.
    const picture = images.findIndex(image => image.id === measuring.id) + 1
    const tokens = [
      ...regions.map((region, index) => formatRegionToken(measuring.id, region, role, index + 1, picture)),
      ...strokes.map((stroke, index) => formatStrokeToken(measuring.id, stroke, index + 1, picture)),
    ]
    const inserted = onInsertRegion?.(tokens.join('\n')) ?? false
    setMeasuring(null)
    // Only a tag that actually reached the draft may be shown as queued:
    // a refused insertion leaves no chip claiming the box is in the message.
    remember(measuring.id, inserted ? regions : [], inserted ? strokes : [])
  }, [images, measuring, onInsertRegion, remember, roleOf])
  const closePicker = useCallback((): void => {
    if (measuring === null) return
    // A box the user drew is already an instruction: closing the panel
    // must not drop it. Confirming still wins (it clears the marks
    // first), so this only rescues boxes that would otherwise vanish.
    const drawn = marks.get(measuring.id)
    if (onInsertRegion !== undefined && drawn !== undefined) {
      const role = roleOf(measuring.id)
      const picture = images.findIndex(image => image.id === measuring.id) + 1
      const tokens = [
        ...drawn.regions.map((region, index) => formatRegionToken(measuring.id, region, role, index + 1, picture)),
        ...drawn.strokes.map((stroke, index) => formatStrokeToken(measuring.id, stroke, index + 1, picture)),
      ]
      if (tokens.length > 0) onInsertRegion(tokens.join('\n'))
    }
    setMeasuring(null)
  }, [images, marks, measuring, onInsertRegion, roleOf])


  return (
    <>
      {dragActive && (
        <DropOverlay
          Portal={Portal}
          disabled={!canAcceptDrop}
          labels={dropOverlayLabels(t, canAcceptDrop, dropLimits)}
        />
      )}
      {railItems.length > 0 && (
        <div className={css.rail}>
          <AttachmentRail
            items={railItems}
            labels={attachmentRailLabels(t)}
            renderItem={renderRailItem}
          />
        </div>
      )}
      {onInsertRegion !== undefined && images.length > 0 && (
        <p className={css.tip}>{t('image.region.tip')}</p>
      )}
      {measuring !== null && (
        <RegionPicker
          src={measuring.previewUrl}
          alt={measuring.file.name || t('image.original')}
          values={measuringRegions}
          strokes={measuringStrokes}
          role={roleOf(measuring.id)}
          labels={regionPickerLabels(t)}
          onChange={changeRegions}
          onStrokesChange={changeStrokes}
          onConfirm={confirmPicker}
          onClose={closePicker}
        />
      )}
      {marks.size > 0 && measuring === null && (
        <div className={css.regionChips}>
          {[...marks.entries()].flatMap(([id, mark]) => [
            ...mark.regions.map((region, index) => (
              <span
                key={`${id}-r-${String(index)}`}
                className={roleOf(id) === 'cut' ? `${css.regionChip} ${css.regionChipCut}` : `${css.regionChip} ${css.regionChipPlace}`}
              >
                {String(index + 1)} · {regionSummary(region)}
                <button
                  type="button"
                  aria-label={t('image.region.clear')}
                  onClick={() => { remember(id, mark.regions.filter((_value, at) => at !== index), mark.strokes) }}
                >
                  <IconCloseFillRegular size={10} />
                </button>
              </span>
            )),
            ...mark.strokes.map((stroke, index) => (
              <span
                key={`${id}-s-${String(index)}`}
                className={`${css.regionChip} ${css.regionChipCut}`}
              >
                {t('image.brush.chip', { count: stroke.points.length })}
                <button
                  type="button"
                  aria-label={t('image.region.clear')}
                  onClick={() => { remember(id, mark.regions, mark.strokes.filter((_value, at) => at !== index)) }}
                >
                  <IconCloseFillRegular size={10} />
                </button>
              </span>
            )),
          ])}
        </div>
      )}
      {preview !== null && (
        <ImageLightbox
          src={preview.previewUrl}
          alt={preview.file.name || t('image.original')}
          labels={lightboxLabels(t)}
          onClose={closePreview}
        />
      )}
    </>
  )
}
