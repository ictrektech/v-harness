/** Shared rules for the v-harness Desktop VOS plugin payload. */

import { readFileSync } from 'node:fs'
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
