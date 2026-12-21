/**
 * Resolve the version one build publishes, which is not always the version the
 * repository declares.
 *
 * Desktop CI version mode `build-number` uses UTC date, workflow run number and attempt as
 * `.YYYYMMDD.run.attempt`; these identify unpublished builds, not release sequences.
 *
 * A production release publishes the version in the manifests, aligned with the
 * `dsh` npm package. A test build publishes a version that appends a date and a
 * sequence number, so one test feed can carry several builds of a single
 * product version: `0.1.6-alpha.1.20260916.1` from a prerelease base and
 * `0.1.6-test.20260916.1` from a stable one, as the release versions table in
 * `apps/desktop/packaging/README.md#release-versions` gives them. Passing that version here keeps it out
 * of the manifests, so the tracked version stays the product's while the build
 * version reaches electron-builder, the update feed, and the upload validation
 * as one input.
 *
 * `electron-updater` compares feed versions with `semver.gt` against the
 * installed `app.getVersion()`, so validation uses the same library. Sequence
 * numbers order builds within a feed under either form. The forms differ only
 * against the base itself: builds extending a prerelease outrank it, while
 * `0.1.6-test.1` ranks below `0.1.6`, which is why the stable form belongs to a
 * test feed that never serves the production release.
 */

import { parse } from 'semver'

/** Environment variable that carries the build version through one packaging and upload run. */
export const DESKTOP_BUILD_VERSION_ENV = 'DSH_DESKTOP_BUILD_VERSION'

/** Environment variable carrying the display label printed into installer filenames. */
export const DESKTOP_ARTIFACT_VERSION_ENV = 'DSH_DESKTOP_ARTIFACT_VERSION'

/** Prerelease field that opens a test build's suffix on a stable product version. */
const STABLE_TEST_FIELD = 'test'

/** VOS revision suffix appended after a product prerelease: `.vos.NN`, or its normalized `.vos.N` form. */
const VOS_VERSION_PATTERN = /^v?([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)\.vos\.([0-9]+)$/u
const VOS_REVISION_PATTERN = /^(?:0[1-9]|[1-9][0-9]*)$/u

/**
 * Split a `-vos.NN` product revision into its semver base and display revision.
 * @param {string} version - Candidate build version.
 * @returns {{ prefix: string, revision: string, display: string, normalized: string } | undefined} Parts, or undefined when not a VOS form.
 */
function vosVersionParts(version) {
  const match = VOS_VERSION_PATTERN.exec(version)
  if (match === null) return undefined
  const [, prefix, revision] = match
  if (prefix === undefined || revision === undefined || !VOS_REVISION_PATTERN.test(revision)) return undefined
  return { prefix, revision, display: `${prefix}.vos.${revision}`, normalized: `${prefix}.vos.${String(Number(revision))}` }
}

/**
 * Parse a version the updater would accept.
 * @param {string} version - Version to read.
 * @param {string} label - Description used in failures.
 * @returns {import('semver').SemVer} The parsed version.
 */
function parseVersion(version, label) {
  const parsed = parse(version, { loose: false })
  if (parsed === null) throw new Error(`desktop build version: ${label} ${version} is not a version`)
  if (parsed.build.length > 0) {
    // Build metadata does not participate in precedence, so two builds would compare equal to the updater.
    throw new Error(`desktop build version: ${label} ${version} cannot carry build metadata`)
  }
  return parsed
}

/**
 * The prerelease fields every build version for one product version starts with.
 * @param {import('semver').SemVer} product - Parsed product version.
 * @returns {readonly (string | number)[]} Fields a build version must repeat before its date.
 */
function requiredFields(product) {
  return product.prerelease.length === 0 ? [STABLE_TEST_FIELD] : product.prerelease
}

/**
 * Validate a build version against the product version it extends.
 * @param {string} buildVersion - Version this build publishes.
 * @param {string} productVersion - Version the manifests declare.
 * @returns {string} The version as semver normalizes it, which is what the artifacts will carry.
 */
export function validateDesktopBuildVersion(buildVersion, productVersion) {
  const product = parseVersion(productVersion, 'product version')
  const vos = vosVersionParts(buildVersion)
  if (vos !== undefined) {
    if (vos.prefix !== productVersion) {
      throw new Error(`desktop build version: ${buildVersion} must extend product version ${productVersion}`)
    }
    return vos.normalized
  }
  if (buildVersion.includes('.vos.')) {
    throw new Error(`desktop build version: ${buildVersion} is not a version with a .vos.NN revision`)
  }
  const build = parseVersion(buildVersion, 'build version')
  if (build.version === product.version) return build.version
  if (build.compareMain(product) !== 0) {
    throw new Error(`desktop build version: ${buildVersion} must extend product version ${productVersion}`)
  }
  const required = requiredFields(product)
  const extendsProduct = build.prerelease.length > required.length
    && required.every((field, index) => build.prerelease[index] === field)
  if (!extendsProduct) {
    throw new Error(`desktop build version: ${buildVersion} must extend ${productVersion} as ${
      desktopBuildVersionPrefix(productVersion)}<date>.<sequence> or ${
      desktopBuildVersionPrefix(productVersion)}<date>.<run>.<attempt>`)
  }
  return build.version
}

/**
 * Resolve the version a build publishes.
 * @param {NodeJS.ProcessEnv} env - Packaging or upload environment.
 * @param {string} productVersion - Version the manifests declare.
 * @returns {string} The build version when one is present, otherwise the product version.
 */
export function resolveDesktopBuildVersion(env, productVersion) {
  const buildVersion = env[DESKTOP_BUILD_VERSION_ENV]?.trim()
  if (buildVersion === undefined || buildVersion === '') return productVersion
  return validateDesktopBuildVersion(buildVersion, productVersion)
}

/**
 * Resolve the version printed into installer filenames.
 *
 * A `-vos.NN` release keeps its leading-zero revision in artifact names (for
 * example `0.3.0-rc.1.vos.03`) while the packaged application manifest carries
 * the semver-normalized `0.3.0-rc.1.vos.3`.
 * @param {NodeJS.ProcessEnv} env - Packaging or upload environment.
 * @param {string} productVersion - Version the manifests declare.
 * @returns {string} Artifact version label.
 */
export function resolveDesktopArtifactVersion(env, productVersion) {
  const configured = env[DESKTOP_ARTIFACT_VERSION_ENV]?.trim()
  const requested = configured !== undefined && configured !== '' ? configured : env[DESKTOP_BUILD_VERSION_ENV]?.trim()
  if (requested === undefined || requested === '') return productVersion
  const normalized = validateDesktopBuildVersion(requested, productVersion)
  const vos = vosVersionParts(requested)
  return vos === undefined ? normalized : vos.display
}

/**
 * Everything a build version carries before its date, including the trailing separator.
 * @param {string} productVersion - Version the manifests declare.
 * @returns {string} The prefix shared by every build version of that product version.
 */
export function desktopBuildVersionPrefix(productVersion) {
  const product = parseVersion(productVersion, 'product version')
  const [release] = product.version.split('-')
  return `${release}-${requiredFields(product).join('.')}.`
}
