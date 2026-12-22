/** Desktop brand flavor shared by packaging and development launchers. */

/** Environment variable selecting the Desktop brand flavor. */
export const DESKTOP_FLAVOR_ENV: 'DSH_DESKTOP_FLAVOR'

/** Application identifier of the ViviHarness Desktop flavor. */
export const VOS_DESKTOP_APP_ID: 'com.ictrek.viviharness'

/** Product name of the ViviHarness Desktop flavor. */
export const VOS_PRODUCT_NAME: 'ViviHarness'

/** Installer filename prefix of the ViviHarness Desktop flavor. */
export const VOS_ARTIFACT_PREFIX: 'ViviHarness'

/** URL protocol scheme registered by the ViviHarness Desktop flavor. */
export const VOS_PROTOCOL: 'viviharness'

/**
 * Whether the packaging environment selects the ViviHarness Desktop brand.
 * @param env - Packaging environment.
 * @returns True for the ViviHarness flavor.
 */
export function isVosDesktopFlavor(env?: NodeJS.ProcessEnv): boolean
