/** Desktop profile initialization and native recovery. */

import {
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  realpathSync,
  closeSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DESKTOP_HOST_PACKAGE,
  desktopCorePackageOverrides,
  verifyDesktopCorePackageSet,
} from './core-package-set.ts'
import type { DesktopPaths } from './paths.ts'
import type { DesktopRelease } from './release.ts'
import { resolveDesktopFlavor } from './flavor.ts'
import { readDesktopRuntime } from './runtime-tree.ts'
import {
  initProfile,
  readProfileManifest,
  removeLinkProjections,
  sanitizeProfile,
  writeProfileBundles,
} from '@deepseek-ai/dsh-app-boot'
import { PROFILE_TEMPLATES, type ProfileTemplate } from '@deepseek-ai/dsh-official-bundles'
import { consumePayloadDefaultBundles, orderVosBundles, stageVosPlugins, vosPayloadBundles } from './vos-plugins.ts'

const PROJECT_NAME = '@deepseek-ai/dsh-desktop-runtime'
const DSH_PACKAGE = '@deepseek-ai/dsh'
const CORE_BUILD_PACKAGE = '@deepseek-ai/dsh-subprocess-local'
const WEB_PROFILE = PROFILE_TEMPLATES.web as ProfileTemplate
/**
 * Profile bundles for one flavor. A VOS profile lists the payload bundles from
 * the staged payload when one is present; the build-time metadata and recovery
 * keep the Web template plus the Desktop Host so a profile created before the
 * payload exists still boots.
 * @param vosFlavor - whether the VOS flavor is selected.
 * @param vosAgentPluginsDir - staged VOS payload directory, when the build carries one.
 * @returns the bundle list in profile order.
 */
function desktopBundles(vosFlavor: boolean, vosAgentPluginsDir?: string): readonly string[] {
  const payloadBundles = vosFlavor ? vosPayloadBundles(vosAgentPluginsDir) : []
  return [...orderVosBundles([...WEB_PROFILE.bundles, DESKTOP_HOST_PACKAGE], payloadBundles, WEB_PROFILE.bundles)]
}
function defaultVosFlavor(): boolean {
  return resolveDesktopFlavor(process.env) === 'v-harness'
}
const WORKSPACE_SETTINGS = 'nodeLinker: hoisted\nautoInstallPeers: false\n'
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, undefined, 2)}\n`, { mode: 0o600 })
}

/**
 * Copy a directory that may live inside the sealed application ASAR.
 * Electron's ASAR layer serves stat, directory listings and file reads but not
 * `cpSync`, which throws ENOENT for every archive-internal directory.
 * @param source - Existing directory or file on disk or inside an ASAR archive.
 * @param target - Destination path; parent directories are created as needed.
 */
function copyInstalledTree(source: string, target: string): void {
  const stats = statSync(source)
  if (stats.isDirectory()) {
    mkdirSync(target, { recursive: true })
    for (const name of readdirSync(source)) copyInstalledTree(join(source, name), join(target, name))
    return
  }
  writeFileSync(target, readFileSync(source), { mode: (stats.mode & 0o777) || 0o644 })
}

function workspaceFile(overrides: Readonly<Record<string, string>> = {}): string {
  const entries = Object.entries(overrides).sort(([left], [right]) => left.localeCompare(right))
  const overrideSection = entries.length === 0
    ? ''
    : `overrides:\n${entries.map(([name, spec]) => `  ${JSON.stringify(name)}: ${JSON.stringify(spec)}`).join('\n')}\n`
  if (entries.length === 0) return `packages:\n  - .\n\n${WORKSPACE_SETTINGS}`
  const coreBuildSpec = overrides[CORE_BUILD_PACKAGE]
  const coreBuildKey = coreBuildSpec === undefined
    ? CORE_BUILD_PACKAGE
    : `${CORE_BUILD_PACKAGE}@${coreBuildSpec.replace('file:./', 'file:')}`
  return `packages:\n  - .\n\n${overrideSection}${WORKSPACE_SETTINGS}allowBuilds:\n  node-pty: true\n  koffi: false\n  fs-ext: true\n  ${JSON.stringify(coreBuildKey)}: true\n  '@google/genai': false\n  protobufjs: false\n  node-addon-require-builtin: false\n`
}

function migrateProfileSettings(projectDir: string): void {
  const path = join(projectDir, 'pnpm-workspace.yaml')
  if (!existsSync(path)) return
  const legacy = `packages:\n  - .\n\n${WORKSPACE_SETTINGS}strictDepBuilds: true\nallowBuilds:\n  node-pty: true\n  koffi: true\n  fs-ext: true\n  "${CORE_BUILD_PACKAGE}": true\n  '@google/genai': false\n  protobufjs: false\n  node-addon-require-builtin: false\n`
  if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === legacy) {
    writeFileSync(path, workspaceFile())
  }
}

/** Initializes the Desktop profile and disables third-party bundles during recovery. */
export class DesktopProjectManager {
  /**
   * @param paths - Electron-owned package state and reserved desktop profile paths.
   * @param runtime - location of the bundled application runtime.
   * @param vosFlavor - whether the VOS flavor is selected.
   * @param vosAgentPluginsDir - staged VOS plugin payload directory; absent when the build carries none.
   */
  constructor(
    readonly paths: DesktopPaths,
    readonly runtime: { readonly dsh: string },
    readonly vosFlavor = defaultVosFlavor(),
    readonly vosAgentPluginsDir?: string,
  ) {}

  /**
   * Back up the profile patch and disable third-party bundles without loading application resources.
   * The caller must stop the Host first.
   * @returns Backup path after the locked profile write, or undefined if the patch was absent.
   */
  async disableAllPlugins(): Promise<string | undefined> {
    const payloadBundles = this.vosFlavor ? vosPayloadBundles(this.vosAgentPluginsDir) : []
    return this.withLock(() => sanitizeProfile('dsh', this.paths.profile, [
      ...orderVosBundles([...WEB_PROFILE.bundles, DESKTOP_HOST_PACKAGE], payloadBundles, WEB_PROFILE.bundles),
    ]))
  }

  /**
   * Load application metadata and prepare the external plugin profile without installing packages.
   */
  async applyRelease(): Promise<void> {
    await this.withLock(() => {
      // Validation only: an unreadable or mismatched runtime descriptor stops preparation before the Host starts.
      readDesktopRuntime(this.runtime.dsh)
      migrateProfileSettings(this.paths.profile)
      createPluginProfile(this.paths.profile, this.vosFlavor, this.vosFlavor ? vosPayloadBundles(this.vosAgentPluginsDir) : [])
      if (this.vosFlavor && this.vosAgentPluginsDir !== undefined) {
        stageVosPlugins(this.paths.profile, this.vosAgentPluginsDir)
      }
      this.stageDesktopHostPackage()
      removeLinkProjections(this.paths.profile)
    })
  }

  /**
   * Copy the bundled private Host package into the shared profiles layer.
   *
   * The plugin loader resolves bundle entries from the profile's own
   * `node_modules`, which a packaged application keeps without this package:
   * the installation copy lives inside the sealed ASAR, unreachable from the
   * profile-anchored import. Without the copy, every bundle row the private
   * Host declares (the VOS settings routes and V-Voice dictation) fails to
   * import and its routes answer 404. The shared `profiles/node_modules` layer
   * sits outside the profile directory, so a plugin install running pnpm in
   * the profile cannot prune it as an extraneous package.
   */
  private stageDesktopHostPackage(): void {
    const source = join(this.runtime.dsh, 'node_modules', DESKTOP_HOST_PACKAGE)
    if (!existsSync(join(source, 'package.json'))) return
    const profileModules = join(this.paths.profile, 'node_modules')
    const target = join(dirname(this.paths.profile), 'node_modules', DESKTOP_HOST_PACKAGE)
    rmSync(target, { recursive: true, force: true })
    copyInstalledTree(source, target)
    // A copy an earlier revision staged inside the profile shadows the shared
    // layer and disappears on the next pnpm install; remove it.
    rmSync(join(profileModules, DESKTOP_HOST_PACKAGE), { recursive: true, force: true })
  }

  private async withLock<T>(operation: () => T | Promise<T>): Promise<T> {
    mkdirSync(this.paths.profile, { recursive: true, mode: 0o700 })
    const lockPath = join(realpathSync(this.paths.profile), 'lock')
    let descriptor: number
    try {
      descriptor = openSync(lockPath, 'wx', 0o600)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        const lock = lstatSync(lockPath)
        if (lock.isSymbolicLink() || !lock.isFile()) {
          throw new Error('desktop project: profile lock is not a regular file')
        }
        const owner = Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10)
        let active = !Number.isSafeInteger(owner) || owner <= 0
        if (!active) {
          try {
            process.kill(owner, 0)
            active = true
          } catch (signalError) {
            active = (signalError as NodeJS.ErrnoException).code !== 'ESRCH'
          }
        }
        if (active) throw new Error('desktop project: another profile operation is active')
        unlinkSync(lockPath)
        descriptor = openSync(lockPath, 'wx', 0o600)
      } else {
        throw error
      }
    }
    try {
      writeSync(descriptor, `${String(process.pid)}\n`)
      fsyncSync(descriptor)
      return await operation()
    } finally {
      closeSync(descriptor)
      unlinkSync(lockPath)
    }
  }
}

/** Create build-only project metadata for materializing the signed runtime. */
export function createRuntimeProjectMetadata(projectDir: string, release: DesktopRelease, vosFlavor = defaultVosFlavor()): void {
  mkdirSync(projectDir, { recursive: true, mode: 0o700 })
  const packageSet = verifyDesktopCorePackageSet(projectDir, release.version)
  const manifest = {
    name: PROJECT_NAME,
    private: true,
    version: '0.0.0',
    dependencies: desktopCorePackageOverrides(packageSet),
    dsh: { profile: { bundles: [...desktopBundles(vosFlavor)] } },
  }
  writeJson(join(projectDir, 'package.json'), manifest)
  writeFileSync(
    join(projectDir, 'pnpm-workspace.yaml'),
    workspaceFile(desktopCorePackageOverrides(packageSet)),
    { mode: 0o600 },
  )
}

/**
 * Create metadata for the unpackaged development project that links the current workspace.
 * @param projectDir - Disposable development profile directory.
 * @param release - Release identity shared by the linked CLI package and Electron shell.
 */
export function createDevelopmentProjectMetadata(projectDir: string, release: DesktopRelease, vosFlavor = defaultVosFlavor()): void {
  mkdirSync(projectDir, { recursive: true, mode: 0o700 })
  const manifest = {
    name: PROJECT_NAME,
    private: true,
    version: '0.0.0',
    dependencies: {
      [DSH_PACKAGE]: release.version,
      [DESKTOP_HOST_PACKAGE]: release.version,
    },
    dsh: { profile: { bundles: [...desktopBundles(vosFlavor)] } },
  }
  writeJson(join(projectDir, 'package.json'), manifest)
  writeFileSync(join(projectDir, 'pnpm-workspace.yaml'), workspaceFile(), { mode: 0o600 })
}

/**
 * Initialize the desktop profile and retain its private bundle in existing
 * compositions. A VOS profile also carries the voice-input bundle and, when a
 * payload is staged, the payload bundles before the Desktop Host bundle.
 * @param projectDir - the desktop profile directory.
 * @param vosFlavor - whether the VOS flavor is selected.
 * @param payloadBundles - bundle names the staged VOS payload requires.
 */
export function createPluginProfile(
  projectDir: string,
  vosFlavor = defaultVosFlavor(),
  payloadBundles: readonly string[] = [],
): void {
  initProfile(projectDir, [...WEB_PROFILE.bundles, DESKTOP_HOST_PACKAGE])
  const manifest = readProfileManifest('dsh', projectDir)
  const bundles = manifest.dsh?.profile?.bundles ?? []
  const defaultCandidates = vosFlavor
    ? [...new Set([...payloadBundles, '@deepseek-ai/dsh-experimental-voice-input-bundle'])]
    : []
  const freshBundles = consumePayloadDefaultBundles(projectDir, defaultCandidates)
  const next = orderVosBundles(bundles, freshBundles, WEB_PROFILE.bundles)
  if (!next.includes(DESKTOP_HOST_PACKAGE)) {
    const hostIndex = next.findLastIndex(name => WEB_PROFILE.bundles.includes(name))
    next.splice(hostIndex + 1, 0, DESKTOP_HOST_PACKAGE)
  }
  if (next.length === bundles.length) return
  writeProfileBundles(projectDir, manifest, next)
}
