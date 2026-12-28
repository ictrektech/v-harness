/** Pre-Host readers and writers for profile bundles and `cordis.patch.yml` edited by setup. */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readProfileManifest, writeProfileBundles } from '@deepseek-ai/dsh-app-boot'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { PROFILE_TEMPLATES } from '@deepseek-ai/dsh-official-bundles'
import { isMap, isSeq, parseDocument, Scalar, visit, type Document, type YAMLSeq } from 'yaml'
import { DESKTOP_HOST_PACKAGE } from './core-package-set.ts'
import { orderVosBundles, payloadSelectablePluginNames } from './vos-plugins.ts'
import type { SetupWizardSelection } from './setup-wizard-api.ts'

/** Official custom-index market bundle (a shipped optional bundle). */
export const OFFICIAL_MARKET_BUNDLE = '@deepseek-ai/dsh-experimental-plugin-market-bundle'
/** Community dsh-market bundle staged by the VOS payload. */
export const DSH_MARKET_BUNDLE = 'dshmarket'
const CUA_ENTRY_ID = 'ui-cua'
const CUA_PACKAGE = '@deepseek-ai/dsh-cua'
const REMOTE_CONNECTION_ENTRY_ID = 'remote-connection'
const REMOTE_CONNECTION_PACKAGE = '@deepseek-ai/dsh-client-remote-connection'
const PLUGIN_MARKET_ENTRY_ID = 'plugin-market'
const PLUGIN_MARKET_PACKAGE = '@deepseek-ai/dsh-plugin-market'
const CONNECTION_ENTRY_ID = 'connection'
const CONNECTION_PACKAGE = '@deepseek-ai/dsh-client-connection'
const WEB_BUNDLES: readonly string[] = PROFILE_TEMPLATES.web.bundles

const YAML_OPTIONS = { customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (value: string) => value }] }

/** Current profile values read into the setup wizard before the Host starts. */
export interface ProfileSetupSnapshot {
  readonly bundles: readonly string[]
  readonly marketEnabled: boolean
  readonly market: 'dsh-market' | 'official'
  readonly customIndexEnabled: boolean
  readonly customIndexUrl: string
  readonly computerUse: boolean
  readonly remoteControl: boolean
  readonly payloadPlugins: Readonly<Record<string, boolean>>
  readonly payloadPluginNames: readonly string[]
}

function patchDocument(text: string, path: string): { document: Document; rows: YAMLSeq } {
  const document = parseDocument(text, YAML_OPTIONS)
  if (document.errors[0]) throw document.errors[0]
  if (!isSeq(document.contents)) throw new Error(`Expected a patch sequence in ${path}`)
  return { document, rows: document.contents }
}

function restoreJsExpressions(document: Document): void {
  visit(document, { Map(_key, node) {
    if (node.items.length !== 1 || typeof node.get('__jsExpr') !== 'string') return
    const expression = new Scalar(node.get('__jsExpr'))
    expression.tag = 'tag:yaml.org,2002:js'
    return expression
  } })
}

function lastRowIndex(rows: YAMLSeq, id: string): number {
  return rows.items.findLastIndex(item => isMap(item) && !item.has('insert') && item.get('id') === id)
}

/** One override patch row to merge into the profile patch. */
export interface ProfilePatchOverride {
  readonly id: string
  readonly name: string
  readonly config?: Readonly<Record<string, unknown>>
  readonly disabled?: boolean
}

/**
 * Pure merge of override rows into a profile patch YAML string.
 * Preserves comments, unrelated rows, and `!!js` expressions; later rows override earlier ones.
 * @param text - current patch YAML (or empty).
 * @param overrides - rows to upsert in order.
 * @returns updated patch YAML text.
 */
export function mergeProfilePatchOverrides(text: string, overrides: readonly ProfilePatchOverride[]): string {
  const source = text.trim() === '' ? '[]\n' : text
  const { document, rows } = patchDocument(source, 'cordis.patch.yml')
  rows.flow = false
  for (const override of overrides) {
    let index = lastRowIndex(rows, override.id)
    if (index >= 0) {
      const existingName = rows.getIn([index, 'name'])
      if (existingName !== undefined && existingName !== override.name) index = -1
    }
    if (index < 0) {
      const base: Record<string, unknown> = { id: override.id, name: override.name }
      if (override.config !== undefined) base.config = { ...override.config }
      if (override.disabled !== undefined) base.disabled = override.disabled
      rows.add(document.createNode(base))
      continue
    }
    if (override.config !== undefined) {
      const existing = rows.getIn([index, 'config'])
      const merged = isMap(existing)
        ? { ...(existing.toJSON() as Record<string, unknown>), ...override.config }
        : { ...override.config }
      rows.setIn([index, 'config'], document.createNode(merged))
    }
    if (override.disabled !== undefined) rows.setIn([index, 'disabled'], override.disabled)
  }
  restoreJsExpressions(document)
  return String(document)
}

function readPatchDocument(profileDir: string): { document: Document; rows: YAMLSeq } | undefined {
  const path = join(profileDir, 'cordis.patch.yml')
  if (!existsSync(path)) return undefined
  return patchDocument(readFileSync(path, 'utf8'), path)
}

function readRowConfigBool(doc: { rows: YAMLSeq } | undefined, id: string, key: string): boolean | undefined {
  if (doc === undefined) return undefined
  const index = lastRowIndex(doc.rows, id)
  if (index < 0) return undefined
  const value = doc.rows.getIn([index, 'config', key])
  return typeof value === 'boolean' ? value : undefined
}

function readRowDisabled(doc: { rows: YAMLSeq } | undefined, id: string): boolean | undefined {
  if (doc === undefined) return undefined
  const index = lastRowIndex(doc.rows, id)
  if (index < 0) return undefined
  const value = doc.rows.getIn([index, 'disabled'])
  return typeof value === 'boolean' ? value : undefined
}

function readMarketIndexes(doc: { rows: YAMLSeq } | undefined): string[] {
  if (doc === undefined) return []
  const index = lastRowIndex(doc.rows, PLUGIN_MARKET_ENTRY_ID)
  if (index < 0) return []
  const value = doc.rows.getIn([index, 'config', 'indexes'])
  if (isSeq(value)) return value.toJSON().filter((item): item is string => typeof item === 'string')
  return []
}

/**
 * Compute the next profile bundle list from setup choices.
 * @param current - current profile bundles.
 * @param selection - wizard selection.
 * @param payloadNames - selectable payload plugin names in preferred order.
 * @param dshMarketAvailable - whether dshmarket is staged.
 * @returns ordered bundle list with core bundles and disabled state preserved.
 */
export function setupBundleSelection(
  current: readonly string[],
  selection: Pick<SetupWizardSelection, 'marketEnabled' | 'market' | 'customIndexEnabled' | 'payloadPlugins'>,
  payloadNames: readonly string[],
  dshMarketAvailable: boolean,
): string[] {
  const managed = new Set<string>([OFFICIAL_MARKET_BUNDLE, DSH_MARKET_BUNDLE, ...payloadNames])
  const base = current.filter(name => !managed.has(name))
  const orderedPreferred = [
    OFFICIAL_MARKET_BUNDLE,
    ...payloadNames.filter(name => name === DSH_MARKET_BUNDLE),
    ...payloadNames.filter(name => name !== DSH_MARKET_BUNDLE),
  ]
  const desired = orderedPreferred.filter((name) => {
    if (name === DSH_MARKET_BUNDLE) return selection.marketEnabled && selection.market === 'dsh-market' && dshMarketAvailable
    if (name === OFFICIAL_MARKET_BUNDLE) {
      return (selection.marketEnabled && selection.market === 'official') || selection.customIndexEnabled
    }
    return selection.payloadPlugins[name] !== false
  })
  const next = orderVosBundles(base, desired, WEB_BUNDLES)
  if (!next.includes(DESKTOP_HOST_PACKAGE) && current.includes(DESKTOP_HOST_PACKAGE)) {
    const webIndex = next.findLastIndex(name => WEB_BUNDLES.includes(name))
    next.splice(webIndex + 1, 0, DESKTOP_HOST_PACKAGE)
  }
  return next
}

/**
 * Read current profile choices for setup initial values.
 * @param profileDir - desktop profile directory.
 * @param payloadDir - staged VOS payload directory when present.
 * @param defaultIndexUrl - preset URL shown in the custom index field.
 * @returns snapshot of current settings.
 */
export function readProfileSetupSnapshot(
  profileDir: string,
  payloadDir: string | undefined,
  defaultIndexUrl: string,
): ProfileSetupSnapshot {
  const manifest = existsSync(join(profileDir, 'package.json'))
    ? readProfileManifest('dsh', profileDir)
    : {}
  const bundles = manifest.dsh?.profile?.bundles ?? []
  const patch = readPatchDocument(profileDir)
  const payloadPluginNames = payloadDir === undefined ? [] : payloadSelectablePluginNames(payloadDir)
  const indexes = readMarketIndexes(patch)
  const hasDsh = bundles.includes(DSH_MARKET_BUNDLE)
  const hasOfficial = bundles.includes(OFFICIAL_MARKET_BUNDLE)
  const marketEnabled = hasDsh || hasOfficial
  const payloadPlugins: Record<string, boolean> = {}
  for (const name of payloadPluginNames) payloadPlugins[name] = bundles.includes(name)
  const cuaEnabled = readRowConfigBool(patch, CUA_ENTRY_ID, 'enabled') ?? true
  const remoteDisabled = readRowDisabled(patch, REMOTE_CONNECTION_ENTRY_ID) ?? false
  return Object.freeze({
    bundles: Object.freeze([...bundles]),
    marketEnabled,
    market: hasDsh ? 'dsh-market' : 'official',
    customIndexEnabled: indexes.some(url => url !== defaultIndexUrl),
    customIndexUrl: indexes.find(url => url !== defaultIndexUrl) ?? defaultIndexUrl,
    computerUse: cuaEnabled,
    remoteControl: !remoteDisabled,
    payloadPlugins: Object.freeze(payloadPlugins),
    payloadPluginNames: Object.freeze(payloadPluginNames),
  })
}

/**
 * Persist wizard choices into the profile manifest and patch before Host start.
 * @param profileDir - desktop profile directory.
 * @param selection - validated wizard selection.
 * @param options - payload directory and market index preset.
 */
export async function applySetupToProfile(
  profileDir: string,
  selection: SetupWizardSelection,
  options: { readonly payloadDir?: string | undefined; readonly defaultIndexUrl: string; readonly lanAddresses?: readonly string[] },
): Promise<void> {
  const manifest = readProfileManifest('dsh', profileDir)
  const payloadNames = options.payloadDir === undefined ? [] : payloadSelectablePluginNames(options.payloadDir)
  const dshMarketAvailable = (manifest.dsh?.profile?.bundles ?? []).includes(DSH_MARKET_BUNDLE)
    || (manifest.dependencies ?? {})[DSH_MARKET_BUNDLE] !== undefined
    || payloadNames.includes(DSH_MARKET_BUNDLE)
  const bundles = setupBundleSelection(
    manifest.dsh?.profile?.bundles ?? [],
    selection,
    payloadNames,
    dshMarketAvailable,
  )
  writeProfileBundles(profileDir, manifest, bundles)

  const existingMarketIndexes = readMarketIndexes(readPatchDocument(profileDir))
  const desiredIndexes = [
    ...(selection.customIndexEnabled ? [selection.customIndexUrl] : []),
    ...(selection.marketEnabled && selection.market === 'official' && !selection.customIndexEnabled
      ? [options.defaultIndexUrl] : []),
    ...existingMarketIndexes,
  ].filter((url, position, all) => all.indexOf(url) === position)

  const overrides: ProfilePatchOverride[] = [
    { id: CUA_ENTRY_ID, name: CUA_PACKAGE, config: { enabled: selection.computerUse } },
    { id: REMOTE_CONNECTION_ENTRY_ID, name: REMOTE_CONNECTION_PACKAGE, disabled: !selection.remoteControl },
  ]
  if (selection.marketEnabled || selection.customIndexEnabled) {
    overrides.push({ id: PLUGIN_MARKET_ENTRY_ID, name: PLUGIN_MARKET_PACKAGE, config: { indexes: desiredIndexes } })
  }
  if (selection.browserAccess && selection.networkExposure === 'lan') {
    const patch = readPatchDocument(profileDir)
    const existingIndex = patch === undefined ? -1 : lastRowIndex(patch.rows, CONNECTION_ENTRY_ID)
    const existingTrusted = patch === undefined || existingIndex < 0
      ? undefined : patch.rows.getIn([existingIndex, 'config', 'trustedHosts'])
    const previous = isSeq(existingTrusted)
      ? existingTrusted.toJSON().filter((item): item is string => typeof item === 'string') : []
    const trustedHosts = [...new Set([...previous, ...(options.lanAddresses ?? [])])]
    overrides.push({ id: CONNECTION_ENTRY_ID, name: CONNECTION_PACKAGE, config: { trustedHosts } })
  }

  const patchPath = join(profileDir, 'cordis.patch.yml')
  const currentText = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : '[]\n'
  const nextText = mergeProfilePatchOverrides(currentText, overrides)
  await writeFileAtomic(patchPath, nextText, { mode: 0o600, dirMode: 0o700 })
}
