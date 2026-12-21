/** Desktop brand flavor shared by packaging and development launchers. */

/** Environment variable selecting the Desktop brand flavor. */
export const DESKTOP_FLAVOR_ENV: 'DSH_DESKTOP_FLAVOR'

/** Application identifier of the v-harness Desktop flavor. */
export const VOS_DESKTOP_APP_ID: 'com.ictrek.viviharness'

/** Product name of the v-harness Desktop flavor. */
export const VOS_PRODUCT_NAME: 'v-harness'

/** Installer filename prefix of the v-harness Desktop flavor. */
export const VOS_ARTIFACT_PREFIX: 'v-harness'

/** URL protocol scheme registered by the v-harness Desktop flavor. */
export const VOS_PROTOCOL: 'viviharness'

/**
 * Whether the packaging environment selects the v-harness Desktop brand.
 * @param env - Packaging environment.
 * @returns True for the v-harness flavor.
 */
export function isVosDesktopFlavor(env?: NodeJS.ProcessEnv): boolean
