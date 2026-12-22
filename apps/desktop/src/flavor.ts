/** Desktop product identity selected by the packaged build flavor. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Supported Desktop brand families. */
export type DesktopFlavor = 'deepseek' | 'v-harness'

/** Application identifier of the v-harness Desktop build. */
export const VOS_DESKTOP_APP_ID = 'com.ictrek.viviharness'

/** Human-readable product name for each flavor. */
export const DESKTOP_PRODUCT_NAMES: Readonly<Record<DesktopFlavor, string>> = {
  deepseek: 'DeepSeek Harness',
  'v-harness': 'ViviHarness',
}

/**
 * Resolve the Desktop brand from the build environment or packaged manifest.
 * @param env - process environment carrying an optional flavor override.
 * @param appPath - packaged application directory whose manifest records the flavor.
 * @returns the selected Desktop brand family.
 */
export function resolveDesktopFlavor(env: NodeJS.ProcessEnv = process.env, appPath?: string): DesktopFlavor {
  const configured = env.DSH_DESKTOP_FLAVOR
  if (configured === 'vos' || configured === 'v-harness') return 'v-harness'
  if (configured === 'deepseek') return 'deepseek'
  if (env.DSH_DESKTOP_APP_ID === VOS_DESKTOP_APP_ID) return 'v-harness'
  if (env.DSH_DESKTOP_APP_ID === 'com.deepseek.harness') return 'deepseek'
  if (appPath !== undefined) {
    try {
      const manifest = JSON.parse(readFileSync(join(appPath, 'package.json'), 'utf8')) as {
        dshDesktopFlavor?: unknown
        dshDesktopAppId?: unknown
      }
      if (manifest.dshDesktopFlavor === 'vos' || manifest.dshDesktopFlavor === 'v-harness'
        || manifest.dshDesktopAppId === VOS_DESKTOP_APP_ID) return 'v-harness'
    } catch (_error: unknown) {
      // Unreadable packaging metadata keeps the upstream Desktop identity.
    }
  }
  return 'deepseek'
}
