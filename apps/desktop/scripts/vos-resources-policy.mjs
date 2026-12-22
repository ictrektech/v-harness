/** Shared rules for the v-harness Desktop VOS plugin payload. */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Registry plugins whose npm package the registry does not carry; the image stages them itself. */
export const PAYLOAD_ONLY_PLUGINS = new Set(['openmotion-dsh'])

/** Client packages this repository builds but does not publish; the Desktop payload carries them. */
export const UNPUBLISHED_CLIENT_PACKAGES = [
  'ui-voffice',
  'ui-vos-container',
  'ui-services',
  'ui-mcphub',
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

/**
 * Verify the resources copied into a packaged Desktop application carry the VOS payload.
 * @param {string} resourcesDir - Packaged application resources directory.
 * @returns {string[]} human-readable issues; empty when complete.
 */
export function verifyVosInstalledResources(resourcesDir) {
  const issues = verifyVosPayload(join(resourcesDir, 'vos', 'agent-plugins'))
  const skills = join(resourcesDir, 'vos', 'skills')
  if (!existsSync(skills)) issues.push(`missing VOS skills: ${skills}`)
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
