/**
 * Stages the v-harness Desktop flavor's VOS plugin payload into the desktop
 * profile, mirroring gateway/plugins.mjs for the Web tenant profile.
 *
 * Payload packages the npm registry carries (the registry plugin list minus
 * payload-only names) are declared in the profile's `dependencies` and copied
 * into the profile's `node_modules`, where pnpm owns them from then on.
 * Everything else (the carrier bundle, the unpublished client panels, Mnemon
 * extensions, the payload-only `openmotion-dsh`) is copied into the shared
 * `<dshHome>/profiles/node_modules` layer, which the resolver reads below the
 * profile's own packages and above the installation, so a package the user
 * installed always wins.
 */

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readProfileManifest, writeProfileManifest } from '@deepseek-ai/dsh-app-boot'

/** Registry plugins whose npm package the registry does not carry; they ride the shared layer only. */
const PAYLOAD_ONLY_PLUGINS = new Set(['openmotion-dsh'])

/** Bundles the VOS profile selects between the Web app template and the registry plugins. */
export const VOS_BUNDLES_BEFORE_REGISTRY = [
  'vh-agent-plugins',
  '@deepseek-ai/dsh-experimental-voice-input-bundle',
  '@deepseek-ai/dsh-experimental-plugin-market-bundle',
  '@deepseek-ai/dsh-experimental-auto-review',
  '@deepseek-ai/dsh-experimental-forge-bundle',
] as const

/** Manifest of the staged payload; `packages` holds the declared dependency versions. */
interface VosPayloadManifest {
  readonly plugins?: readonly string[]
  readonly packages?: Readonly<Record<string, string>>
}

/** Writes a directory tree from source to destination; tests substitute a plain copy. */
export type DirectoryCopy = (source: string, target: string) => void

function defaultCopy(source: string, target: string): void {
  cpSync(source, target, { recursive: true, dereference: true })
}

/**
 * Resolve the staged payload directory for the running Desktop application.
 * @param options - packaged flag, Electron resources root, and development application root.
 * @returns the payload directory, or undefined when the application carries no VOS payload.
 */
export function resolveVosAgentPluginsDir(options: {
  readonly packaged: boolean
  readonly resourcesPath: string
  readonly appPath: string
}): string | undefined {
  const directory = options.packaged
    ? join(options.resourcesPath, 'vos', 'agent-plugins')
    : join(options.appPath, '.desktop-build', 'development', 'vos-resources', 'agent-plugins')
  return existsSync(join(directory, 'manifest.json')) ? directory : undefined
}

/** Payload package paths relative to `node_modules`, with scopes expanded. */
function stagedPackagePaths(modules: string): string[] {
  const paths: string[] = []
  let entries
  try {
    entries = readdirSync(modules, { withFileTypes: true })
  } catch (_error) {
    // A payload without node_modules stages nothing.
    return paths
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    if (entry.name.startsWith('@')) {
      for (const child of readdirSync(join(modules, entry.name), { withFileTypes: true })) {
        if (child.isDirectory() && !child.name.startsWith('.')) paths.push(`${entry.name}/${child.name}`)
      }
    } else {
      paths.push(entry.name)
    }
  }
  return paths.sort()
}

/** Comparable stamp of one package tree: file count, total bytes, and package version. */
function treeStamp(root: string): string {
  let count = 0
  let bytes = 0
  const walk = (directory: string): void => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (_error) {
      return
    }
    for (const entry of entries) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      count += 1
      try {
        bytes += statSync(path).size
      } catch (_error) {
        // A file removed during the walk only changes the stamp.
      }
    }
  }
  walk(root)
  let version = ''
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    if (typeof parsed === 'object' && parsed !== null && 'version' in parsed && typeof parsed.version === 'string') version = parsed.version
  } catch (_error) {
    // A package without a readable manifest has no version part in its stamp.
  }
  return `${String(count)}:${String(bytes)}:${version}`
}

/** Blocking delay between rename retries. */
function sleepSync(milliseconds: number): void {
  const end = Date.now() + milliseconds
  while (Date.now() < end) { /* wait for the filesystem to release the target path */ }
}

/** Replace one directory with a staged copy beside the target, then rename it into place. */
function replaceDirectory(source: string, target: string, copy: DirectoryCopy): void {
  mkdirSync(dirname(target), { recursive: true })
  const staged = `${target}.vos-${String(process.pid)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  rmSync(staged, { recursive: true, force: true })
  try {
    copy(source, staged)
    for (let attempt = 0; ; attempt += 1) {
      try {
        rmSync(target, { recursive: true, force: true })
        renameSync(staged, target)
        return
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (!['EEXIST', 'ENOTEMPTY', 'EBUSY', 'EPERM', 'EACCES'].includes(code ?? '') || attempt >= 2) throw error
        sleepSync(50 * (attempt + 1))
      }
    }
  } catch (error) {
    rmSync(staged, { recursive: true, force: true })
    throw error
  }
}

function parseStringMap(text: string): Record<string, string> {
  const parsed: unknown = JSON.parse(text)
  if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  }
  return {}
}

function readStringMap(path: string): Record<string, string> {
  try {
    return parseStringMap(readFileSync(path, 'utf8'))
  } catch (_error) {
    // A missing or unreadable map contributes no entries.
    return {}
  }
}

/** Registry plugin names that are not left to the user to install, in registry order. */
function nonOptionalRegistry(payload: string): string[] {
  let optional: unknown = []
  try {
    optional = JSON.parse(readFileSync(join(payload, 'optional-bundles.json'), 'utf8'))
  } catch (_error) {
    // Without the optional list every registry plugin is part of the profile.
  }
  const skipped = new Set(Array.isArray(optional) ? optional.filter((name): name is string => typeof name === 'string') : [])
  return Object.keys(readStringMap(join(payload, 'registry-plugins.json')))
    .filter(name => !PAYLOAD_ONLY_PLUGINS.has(name) && !skipped.has(name))
}

/**
 * Bundles the VOS profile lists beyond the Web template: the carrier, voice
 * input, the registry bundles, then the registry plugins that are not optional.
 * @param payload - staged payload directory holding `manifest.json`, or undefined when absent.
 * @returns bundle names in profile order; empty without a payload.
 */
export function vosPayloadBundles(payload: string | undefined): readonly string[] {
  if (payload === undefined || !existsSync(join(payload, 'manifest.json'))) return []
  return [...VOS_BUNDLES_BEFORE_REGISTRY, ...nonOptionalRegistry(payload)]
}

const PAYLOAD_DEFAULTS_FILENAME = '.vh-payload-defaults.json'

function payloadDefaultsPath(profile: string): string {
  return join(profile, PAYLOAD_DEFAULTS_FILENAME)
}

function readPayloadDefaults(profile: string): string[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(payloadDefaultsPath(profile), 'utf8'))
    return Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === 'string') : []
  } catch (_error) {
    // An absent or unreadable marker means defaults have not been offered yet.
    return []
  }
}

/**
 * Consume default-enable candidates once per bundle name. A payload bundle is offered by default only on
 * the first launch that knows about it; afterwards the profile's `dsh.profile.bundles` (the plugin manager's
 * own selection list) stays authoritative, so disabling a preinstalled plugin in setup or in Plugins is not
 * undone on the next launch. Packages remain installed in the profile either way.
 * @param profile - desktop profile directory.
 * @param candidateBundles - payload bundles that would be enabled by default on a fresh profile.
 * @returns subset of candidates not previously offered.
 */
export function consumePayloadDefaultBundles(
  profile: string,
  candidateBundles: readonly string[],
): string[] {
  const recorded = new Set(readPayloadDefaults(profile))
  const fresh = [...new Set(candidateBundles.filter(name => !recorded.has(name)))]
  if (fresh.length === 0) return []
  const next = [...new Set([...recorded, ...fresh])]
  mkdirSync(profile, { recursive: true })
  const target = payloadDefaultsPath(profile)
  const temporary = `${target}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(next, undefined, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, target)
  return fresh
}

/**
 * Insert the payload bundles after the Web app bundles, before the Desktop
 * Host bundle. Bundles the profile already lists keep their positions.
 * @param bundles - the profile's current bundle list.
 * @param payloadBundles - bundle names the payload requires.
 * @param webBundles - bundles of the Web profile template.
 * @returns the merged bundle list.
 */
export function orderVosBundles(
  bundles: readonly string[],
  payloadBundles: readonly string[],
  webBundles: readonly string[],
): string[] {
  const next = [...bundles]
  let anchor = next.findLastIndex(name => webBundles.includes(name))
  for (const name of payloadBundles) {
    if (next.includes(name)) continue
    anchor = Math.max(anchor, -1) + 1
    next.splice(anchor, 0, name)
  }
  return next
}

/**
 * Stage the payload packages into the profile, merge declared dependencies and
 * bundles into the profile manifest, and record per-package stamps so an
 * unchanged payload costs a stat walk instead of a copy.
 * @param profile - the desktop profile directory.
 * @param payload - staged payload directory (`manifest.json` + `node_modules`).
 * @param copy - directory copy implementation.
 * @returns whether any package tree or manifest field changed.
 */
export function stageVosPlugins(profile: string, payload: string, copy: DirectoryCopy = defaultCopy): boolean {
  let manifest: VosPayloadManifest
  try {
    manifest = JSON.parse(readFileSync(join(payload, 'manifest.json'), 'utf8')) as VosPayloadManifest
  } catch (_error) {
    return false
  }
  const registryNames = Object.keys(readStringMap(join(payload, 'registry-plugins.json')))
  const declaredNames = new Set(registryNames.filter(name => !PAYLOAD_ONLY_PLUGINS.has(name)))
  const payloadModules = join(payload, 'node_modules')
  const expectsPayload = (manifest.plugins?.length ?? 0) > 0 || registryNames.length > 0
  if (expectsPayload && !existsSync(payloadModules)) {
    throw new Error(`VOS plugin payload is missing its packages: ${payloadModules}`)
  }
  const profileModules = join(profile, 'node_modules')
  const sharedLayer = join(dirname(profile), 'node_modules')
  mkdirSync(profileModules, { recursive: true })
  mkdirSync(sharedLayer, { recursive: true })
  const stampPath = join(profile, '.vh-agent-sync.json')
  const stamps = readStringMap(stampPath)
  let changed = false
  let stampDirty = false
  for (const relative of stagedPackagePaths(payloadModules)) {
    const parts = relative.split('/')
    const name = relative.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? '')
    const declared = declaredNames.has(name)
    const target = join(declared ? profileModules : sharedLayer, relative)
    const stamp = treeStamp(join(payloadModules, relative))
    if (stamps[relative] !== stamp || !existsSync(join(target, 'package.json'))) {
      replaceDirectory(join(payloadModules, relative), target, copy)
      stamps[relative] = stamp
      stampDirty = true
      changed = true
    }
    if (!declared) {
      // A copy an earlier revision staged inside the profile answers first and
      // then disappears on the next pnpm install; the layer copy replaces it.
      const legacy = join(profileModules, relative)
      if (existsSync(legacy)) {
        rmSync(legacy, { recursive: true, force: true })
        changed = true
      }
    }
  }
  if (stampDirty) writeFileSync(stampPath, JSON.stringify(stamps), { mode: 0o600 })
  try {
    if (applyProfileManifest(profile, manifest, declaredNames, payload)) changed = true
  } catch (_error) {
    // No profile manifest yet: the manifest merge runs once the profile exists.
  }
  return changed
}

/**
 * Selectable registry plugin package names in payload order (payload-only carriers excluded).
 * @param payload - staged payload directory.
 * @returns package names users may toggle in setup or Plugins.
 */
export function payloadSelectablePluginNames(payload: string): string[] {
  return Object.keys(readStringMap(join(payload, 'registry-plugins.json')))
    .filter(name => !PAYLOAD_ONLY_PLUGINS.has(name))
}

/** Merge the payload into an existing profile manifest; false when absent or unchanged. */
function applyProfileManifest(
  profile: string,
  manifest: VosPayloadManifest,
  declaredNames: ReadonlySet<string>,
  payload: string,
): boolean {
  const current = readProfileManifest('dsh', profile)
  const freshDefaults = consumePayloadDefaultBundles(profile, vosPayloadBundles(payload))
  const next = mergeProfileManifest(current, manifest, declaredNames, freshDefaults)
  if (next === undefined) return false
  writeProfileManifest(profile, next)
  return true
}

/** Merge declared dependency versions and newly offered payload bundles into a profile manifest; undefined when unchanged. */
function mergeProfileManifest(
  manifest: ReturnType<typeof readProfileManifest>,
  payload: VosPayloadManifest,
  declaredNames: ReadonlySet<string>,
  freshBundles: readonly string[],
): ReturnType<typeof readProfileManifest> | undefined {
  const dependencies = { ...(manifest.dependencies ?? {}) }
  let dependenciesDirty = false
  for (const name of declaredNames) {
    const version = payload.packages?.[name]
    if (typeof version !== 'string' || dependencies[name] === version) continue
    dependencies[name] = version
    dependenciesDirty = true
  }
  for (const name of Object.keys(dependencies)) {
    if (!PAYLOAD_ONLY_PLUGINS.has(name)) continue
    Reflect.deleteProperty(dependencies, name)
    dependenciesDirty = true
  }
  const currentBundles = manifest.dsh?.profile?.bundles ?? []
  const nextBundles = [...currentBundles]
  for (const name of freshBundles) {
    if (!nextBundles.includes(name)) nextBundles.push(name)
  }
  const bundlesDirty = nextBundles.length !== currentBundles.length
  if (!dependenciesDirty && !bundlesDirty) return undefined
  return {
    ...manifest,
    ...(dependenciesDirty ? { dependencies } : {}),
    ...(bundlesDirty ? { dsh: { ...manifest.dsh, profile: { ...manifest.dsh?.profile, bundles: nextBundles } } } : {}),
  }
}
