/**
 * The `@` standard-spec document source.
 *
 * One menu, two levels, the shape the V-Office and knowledge sources use:
 * typing after `@` offers one `规范` section holding one row that names the
 * user's uploaded standard documents, and opening that row descends into the
 * documents. The level lives in the text the user can see and undo
 * (`@规范文档/`), so backing out is ordinary editing rather than a hidden mode,
 * and the listing is fetched only once the menu descends. A descended menu
 * carries `返回 › 规范文档` above the list.
 *
 * A settling pick inserts an atomic reference, so the turn carries the document
 * as a fact rather than a name the run hopes to remember.
 */
import type {
  InputTriggerCandidate, InputTriggerCrumb, InputTriggerSource,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { SpecsKey } from './locales/specs.ts'
import { loadSpecs, type UploadEntry } from './specs-api.ts'
import { markerOf } from './specs-markers.ts'

/** Rows one menu may render. */
const ROW_LIMIT = 100

/** Menu value that descends from the header row into the document level. */
const ROOT = 'specs-root'

/** Menu value that walks a descended menu back to the `@` level. */
const BACK = 'specs-back'

/** Dictionary-bound translate. */
export type Translate = (key: SpecsKey) => string

/** Extension to the copy naming what that kind of document is. */
const KIND_KEYS: Readonly<Record<string, SpecsKey>> = {
  docx: 'source.kindWord',
  md: 'source.kindMarkdown',
  txt: 'source.kindText',
}

/**
 * @param query - text between `@` and the caret.
 * @returns that text without a leading trigger character the pipeline kept.
 */
function pathOf(query: string): string {
  return query.startsWith('@') ? query.slice(1) : query
}

/**
 * @param name - the document's upload filename.
 * @param t - the specs dictionary.
 * @returns what kind of document it is, or an empty string when unknown.
 */
function describeOf(name: string, t: Translate): string {
  const dot = name.lastIndexOf('.')
  if (dot === -1 || dot === name.length - 1) return ''
  const key = KIND_KEYS[name.slice(dot + 1).toLowerCase()]
  return key === undefined ? '' : t(key)
}

/**
 * The row a menu shows instead of documents, never selectable.
 * @param name - already-translated row text.
 * @param description - cause line, empty when there is nothing to explain.
 * @returns one inert candidate.
 */
function noticeRow(name: string, description: string): InputTriggerCandidate {
  return { name, description, icon: 'file', value: '' }
}

/**
 * The only row the menu opens on: the user's uploaded documents.
 * @param t - the specs dictionary.
 * @returns the descendable root row.
 */
function rootRow(t: Translate): InputTriggerCandidate {
  return {
    name: t('source.root'),
    label: t('source.root'),
    description: t('source.rootHint'),
    section: t('source.section'),
    icon: 'folder',
    value: ROOT,
    drill: true,
  }
}

/**
 * Rows inside the uploads list, filtered by what the user typed after the slash.
 * @param keyword - text typed after the root token.
 * @param signal - aborted when the user keeps typing or closes the menu.
 * @param t - the specs dictionary.
 * @returns the document rows, or one inert notice row.
 */
async function documentRows(
  keyword: string,
  signal: AbortSignal,
  t: Translate,
): Promise<readonly InputTriggerCandidate[]> {
  let uploads: UploadEntry[]
  try {
    uploads = (await loadSpecs(signal)).uploads
  } catch (_error) {
    // An aborted request is a superseded one, not a failure to report.
    if (signal.aborted) return []
    return [noticeRow(t('source.failed'), '')]
  }
  if (uploads.length === 0) return [noticeRow(t('source.empty'), '')]
  const needle = keyword.trim().toLowerCase()
  const matched = needle === '' ? uploads : uploads.filter(file => file.name.toLowerCase().includes(needle))
  if (matched.length === 0) return [noticeRow(t('source.empty'), '')]
  return matched.slice(0, ROW_LIMIT).map(file => ({
    name: file.name,
    label: file.name,
    description: describeOf(file.name, t),
    icon: 'file' as const,
    value: file.name,
  }))
}

/**
 * Build the `@` source for this plugin.
 * @param t - the specs dictionary.
 * @returns the trigger source to register.
 */
export function specsSource(t: Translate): InputTriggerSource {
  return {
    trigger: '@',
    name: 'specs',
    // Beside the V-Office and knowledge sources, ahead of the local workspace
    // file and session sources.
    order: -8,
    showGroupTitle: false,

    async candidates(_session, { query, signal }) {
      const path = pathOf(query)
      const slash = path.indexOf('/')
      // The root level costs no request: it is one row the user descends.
      if (slash === -1) return [rootRow(t)]
      // Only the root token this source writes descends into its documents; a
      // slash under any other first segment belongs to another `@` source.
      if (path.slice(0, slash) !== t('source.root')) return []
      return documentRows(path.slice(slash + 1), signal, t)
    },

    header(_session, { query }): readonly InputTriggerCrumb[] | undefined {
      const path = pathOf(query)
      const slash = path.indexOf('/')
      // Only a descent owes a way back; text the user typed carries its own
      // context in the draft.
      if (slash === -1) return undefined
      // A foreign descent names no trail of this source's.
      if (path.slice(0, slash) !== t('source.root')) return undefined
      return [
        { label: t('source.back'), value: BACK },
        { label: t('source.root'), value: ROOT, current: true },
      ]
    },

    onPick({ candidate }) {
      const name = candidate.value
      // Notice rows carry no value: claiming one would insert an empty ref.
      if (name === undefined || name === '') return undefined
      if (name === BACK) return { text: '@', continue: true }
      if (name === ROOT) return { text: `@${t('source.root')}/`, continue: true }
      return {
        insert: {
          source: 'specs',
          ref: name,
          label: name,
          appearance: 'file',
          clipboardText: name,
        },
      }
    },

    codec: {
      clipboardText: ref => ref,
      serialize: ref => Promise.resolve(markerOf(ref)),
    },
  }
}
