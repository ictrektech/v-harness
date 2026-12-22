/** Desktop brand flavor shared by packaging and development launchers. */

export const DESKTOP_FLAVOR_ENV = 'DSH_DESKTOP_FLAVOR'
export const VOS_DESKTOP_APP_ID = 'com.ictrek.viviharness'
export const VOS_PRODUCT_NAME = 'ViviHarness'
export const VOS_ARTIFACT_PREFIX = 'ViviHarness'
export const VOS_PROTOCOL = 'viviharness'

/**
 * Whether the packaging environment selects the v-harness Desktop brand.
 * @param {NodeJS.ProcessEnv} env packaging environment.
 * @returns {boolean} true for the v-harness flavor.
 */
export function isVosDesktopFlavor(env = process.env) {
  return env[DESKTOP_FLAVOR_ENV] === 'vos' || env[DESKTOP_FLAVOR_ENV] === 'v-harness'
    || env.DSH_DESKTOP_APP_ID === VOS_DESKTOP_APP_ID
}
