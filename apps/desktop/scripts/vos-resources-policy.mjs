/** Shared rules for the v-harness Desktop VOS plugin payload. */

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

/** Registry plugins whose npm package the registry does not carry; the image stages them itself. */
export const PAYLOAD_ONLY_PLUGINS = new Set(['openmotion-dsh'])

/** Client packages this repository builds but does not publish; the Desktop payload carries them. */
export const UNPUBLISHED_CLIENT_PACKAGES = [
  'ui-voffice',
  'ui-vos-container',
  'ui-services',
  'ui-mcphub', 'ui-vivibot',
]

/** npm package names of the unpublished client panels staged into the payload. */
export const UNPUBLISHED_CLIENT_PACKAGE_NAMES = UNPUBLISHED_CLIENT_PACKAGES.map(name => `@deepseek-ai/dsh-client-${name}`)

/** Carrier bundle name mounted from the payload. */
const CARRIER_PACKAGE_NAME = 'vh-agent-plugins'

/** Read one JSON manifest while recording why it was unusable. @param {string} path - manifest path. @param {string[]} issues - issue sink. @returns {unknown} parsed JSON, or undefined. */
function readJsonManifest(path, issues) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    issues.push(`unreadable ${path}: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
}

/**
 * Verify one staged plugin payload carries every package its manifests name.
 * @param {string} payload - staged `agent-plugins` directory.
 * @returns {string[]} human-readable issues; empty when complete.
 */
export function verifyVosPayload(payload) {
  const issues = []
  const manifest = readJsonManifest(join(payload, 'manifest.json'), issues)
  const registry = readJsonManifest(join(payload, 'registry-plugins.json'), issues)
  const modules = join(payload, 'node_modules')
  if (!existsSync(modules)) {
    issues.push(`missing payload packages: ${modules}`)
    return issues
  }
  const required = new Set([CARRIER_PACKAGE_NAME, ...UNPUBLISHED_CLIENT_PACKAGE_NAMES])
  if (manifest !== null && typeof manifest === 'object' && Array.isArray(manifest.plugins)) {
    for (const name of manifest.plugins) if (typeof name === 'string' && name !== '') required.add(name)
  }
  if (registry !== null && typeof registry === 'object' && !Array.isArray(registry)) {
    for (const name of Object.keys(registry)) required.add(name)
  }
  for (const name of [...required].sort()) {
    if (!existsSync(join(modules, ...name.split('/'), 'package.json'))) issues.push(`missing payload package: ${name}`)
  }
  return issues
}

const NON_RUNTIME_FILE_SUFFIXES = ['.d.ts', '.d.mts', '.d.cts', '.map', '.log']
const NON_RUNTIME_DIRECTORIES = new Set([
  'test',
  'tests',
  '__tests__',
  '__snapshots__',
  '__image_snapshots__',
  '.turbo',
  '.tshy',
])

/** Remove files and directories that no Desktop runtime reads. @param {string} directory - module tree root. */
function removeNonRuntimeFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (NON_RUNTIME_DIRECTORIES.has(entry.name)) {
        rmSync(path, { recursive: true, force: true })
        continue
      }
      removeNonRuntimeFiles(path)
      continue
    }
    if (!entry.isFile()) continue
    const lower = entry.name.toLowerCase()
    const documentation = lower.endsWith('.md') && !/^(?:license|copying|notice)/u.test(lower)
    if (documentation || NON_RUNTIME_FILE_SUFFIXES.some(suffix => lower.endsWith(suffix))) rmSync(path, { force: true })
  }
}

/** Collect package roots nested below a top-level package. @param {string} modules - top-level node_modules directory. @returns {Array<{ path: string, name: string, version: string, host: string }>} nested packages. */
function collectNestedPackages(modules) {
  const found = []
  const visit = (directory, parts) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const nextParts = [...parts, entry.name]
      const path = join(directory, entry.name)
      if (entry.name === 'node_modules') {
        visit(path, nextParts)
        continue
      }
      const manifestPath = join(path, 'package.json')
      if (existsSync(manifestPath)) {
        let manifest
        try {
          manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
        } catch (_error) {
          // A malformed nested manifest cannot name a hoistable package.
          manifest = undefined
        }
        const name = typeof manifest?.name === 'string' ? manifest.name : undefined
        const version = typeof manifest?.version === 'string' ? manifest.version : undefined
        if (name !== undefined && version !== undefined) {
          const nameParts = name.split('/')
          const start = nextParts.length - nameParts.length - 1
          if (start >= 0 && nextParts[start] === 'node_modules'
            && nextParts.slice(start + 1).join('/') === name) {
            found.push({ path, name, version, host: join(modules, ...nextParts.slice(0, start)) })
          }
        }
      }
      visit(path, nextParts)
    }
  }
  visit(modules, [])
  return found
}

/** Common path prefix of module-relative directories. @param {readonly string[]} paths - relative directory paths. @returns {string} relative common prefix. */
function commonDirectory(paths) {
  let common = paths[0] === undefined ? [] : paths[0].split(sep)
  for (const path of paths.slice(1)) {
    const parts = path.split(sep)
    let index = 0
    while (index < common.length && index < parts.length && common[index] === parts[index]) index += 1
    common = common.slice(0, index)
  }
  return common.join(sep)
}

/** Hoist identical nested packages to their hosts' common ancestor. @param {string} modules - top-level node_modules directory. */
function deduplicateNestedPackages(modules) {
  for (let pass = 0; pass < 256; pass += 1) {
    const groups = new Map()
    for (const pkg of collectNestedPackages(modules)) {
      const key = `${pkg.name}\u0000${pkg.version}`
      const group = groups.get(key) ?? []
      group.push(pkg)
      groups.set(key, group)
    }
    let moved = false
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const common = commonDirectory(group.map(pkg => relative(modules, pkg.host)))
      const nameParts = group[0].name.split('/')
      const target = common === '' ? join(modules, ...nameParts) : join(modules, common, 'node_modules', ...nameParts)
      if (existsSync(target)) continue
      const groupPaths = new Set(group.map(pkg => pkg.path))
      const stop = common === '' ? modules : join(modules, common)
      let shadowed = false
      for (const pkg of group) {
        let current = pkg.host
        while (current !== stop) {
          const candidate = join(current, 'node_modules', ...nameParts)
          if (existsSync(candidate) && !groupPaths.has(candidate)) {
            shadowed = true
            break
          }
          const parent = dirname(current)
          if (parent === current) break
          current = parent
        }
        if (shadowed) break
      }
      if (shadowed) continue
      mkdirSync(dirname(target), { recursive: true })
      cpSync(group[0].path, target, { recursive: true, dereference: true })
      for (const pkg of group) rmSync(pkg.path, { recursive: true, force: true })
      moved = true
      break
    }
    if (!moved) return
  }
  throw new Error('vos resources: nested package deduplication did not converge')
}

/**
 * Remove non-runtime files and collapse duplicate nested packages so the
 * installer extracts far fewer files on Windows.
 * @param {string} payload - staged `agent-plugins` directory.
 * @returns {void}
 */
export function pruneVosPayload(payload) {
  const modules = join(payload, 'node_modules')
  if (!existsSync(modules)) return
  deduplicateNestedPackages(modules)
  removeNonRuntimeFiles(modules)
}

/**
 * Verify the resources copied into a packaged Desktop application carry the VOS payload.
 * @param {string} resourcesDir - Packaged application resources directory.
 * @returns {string[]} human-readable issues; empty when complete.
 */
export function verifyVosInstalledResources(resourcesDir) {
  const issues = verifyVosPayload(join(resourcesDir, 'vos', 'agent-plugins'))
  const skills = join(resourcesDir, 'vos', 'skills')
  if (!existsSync(skills)) issues.push(`missing VOS skills: ${skills}`)
  // Dotfiles a `**/*` copy filter silently drops; every shipped skill imports
  // the guard at startup and the capability skills import the socket helper.
  for (const name of ['.skill-guard.mjs', '.capability-socket.mjs']) {
    if (!existsSync(join(skills, name))) issues.push(`missing VOS skill helper: ${join(skills, name)}`)
  }
  for (const language of ['zh', 'en']) {
    const file = join(resourcesDir, 'vos', 'api-docs', `api-${language}.md`)
    if (!existsSync(file)) issues.push(`missing API documentation: ${file}`)
  }
  return issues
}

/**
 * Bundles the v-harness profile selects between the Web app template and the
 * Desktop Host bundle. Mirrors gateway/plugins.mjs PROFILE_BUNDLES: the carrier
 * mounts its agent rows, then the registry bundles (each mounts its own rows
 * through its bundle patch), then the registry plugins themselves.
 * @returns {readonly string[]} bundle names after `@deepseek-ai/dsh-web-app`.
 */
export const VOS_EXTRA_HEAD = [
  'vh-agent-plugins',
  '@deepseek-ai/dsh-experimental-voice-input-bundle',
  '@deepseek-ai/dsh-experimental-plugin-market-bundle',
  '@deepseek-ai/dsh-experimental-auto-review',
  '@deepseek-ai/dsh-experimental-forge-bundle',
]

/**
 * Split the registry plugin list into install specs and declared profile
 * dependency versions, mirroring gateway/plugins.mjs for the Desktop profile.
 * @param {Record<string, string>} registry - plugin name to exact version.
 * @returns {{ install: [string, string][], declared: [string, string][], versions(modules: string): Record<string, string> }} staging plan.
 */
export function registryStaging(registry) {
  const install = Object.entries(registry).filter(([name]) => !PAYLOAD_ONLY_PLUGINS.has(name))
  return {
    install,
    declared: install,
    versions(modules) {
      /** @type {Record<string, string>} */
      const versions = {}
      for (const [name] of install) {
        let manifest
        try {
          manifest = JSON.parse(readFileSync(join(modules, ...name.split('/'), 'package.json'), 'utf8'))
        } catch (_error) {
          // A payload without that plugin declares nothing; the bundle list still names the intent.
          continue
        }
        if (typeof manifest.version === 'string') versions[name] = manifest.version
      }
      return versions
    },
  }
}

/**
 * Bundles the Desktop VOS profile selects in addition to the Web profile template,
 * in web profile order: carrier, voice input, the registry bundles, then the
 * registry plugins that are not optional.
 * @param {Record<string, string>} registry - plugin name to exact version.
 * @param {readonly string[]} optional - registry plugins left to the user.
 * @returns {readonly string[]} bundle names in profile order.
 */
export function vosExtraBundles(registry, optional) {
  const staging = registryStaging(registry)
  return [
    ...VOS_EXTRA_HEAD,
    ...staging.declared.map(([name]) => name).filter(name => !optional.includes(name)),
  ]
}
