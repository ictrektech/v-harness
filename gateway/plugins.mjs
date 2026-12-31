/**
 * Install the Host and browser packages built for this VOS image.
 *
 * A dsh profile installs its web bundles from the npm registry, so a panel
 * built in this repository would otherwise be replaced by the published copy
 * the first time a user signs in — and a new user would never see it at all.
 * The image carries the built plugin under `/opt/v-harness/plugins`, and this
 * module stages it before the tenant's web process starts.
 *
 * Two rules, and they cover every package the image ships:
 *
 * - a published plugin is a declared dependency of the profile, so `pnpm`
 *   installs it, keeps it, and repairs it on every run;
 * - everything else — the unpublished carrier and the browser builds whose
 *   package the registry does not carry — goes into the shared layer
 *   `<home>/.dsh/profiles/node_modules`, which dsh resolves from the profile
 *   but a profile-scoped `pnpm` run never manages. A copy inside the profile
 *   instead is what deleted itself on the next install.
 *
 * The copy must happen before dsh starts, not after. One client bundle is read
 * exactly once at boot — its mtime/ctime/size become the immutable `?rev=` URL
 * and its bytes stay in memory — so a copy that lands after the process started
 * is invisible until the next restart.
 *
 * @module
 */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import registryPlugins from './agent-plugins/registry-plugins.json' with { type: 'json' }
import optionalBundles from './agent-plugins/optional-bundles.json' with { type: 'json' }

/** Where the image puts built client plugins; a deployment may relocate both roots. */
const PLUGIN_ROOT = process.env.VH_PLUGIN_DIR ?? '/opt/v-harness/plugins'

/** Where the image puts the built agent-side tool plugins and their carrier. */
export const AGENT_PLUGIN_ROOT = process.env.VH_AGENT_PLUGIN_DIR ?? '/opt/v-harness/agent-plugins'

/** Per-package payload stamps written at image build time, so a launch does not walk the trees. */
const PLUGIN_STAMPS_FILE = process.env.VH_PLUGIN_STAMPS_FILE ?? '/opt/v-harness/plugin-stamps.json'

/** The carrier bundle that mounts the agent-side plugin rows. */
const AGENT_BUNDLE_NAME = 'vh-agent-plugins'

/** Registry packages installed at image build and declared in each Web profile. */
const PROFILE_PLUGINS = Object.keys(registryPlugins)

/**
 * Registry-plugin names the npm registry does not actually carry: they are
 * staged into the payload and must ride the shared layer, outside pnpm's
 * manifest. Declaring one in the profile makes every profile-scoped pnpm run
 * fail at resolution ("not in the npm registry"), which is what froze the
 * plugin updater on profiles that listed one.
 */
const PAYLOAD_ONLY_PLUGINS = new Set(['openmotion-dsh'])
const RETIRED_BOT = 'ds-bot'

/** The plugin that serves tenant capability sockets inside dsh. */
const CAPABILITIES_PLUGIN_NAME = '@deepseek-ai/dsh-host-vh-capabilities'

/**
 * Pre-created profile manifest fields. dsh initializes the same content on
 * first use (packages/boot/app-boot profile.ts); creating it here lets the
 * FIRST boot already resolve the carrier bundle and its plugin packages, so
 * a tenant's first login ships the full tool surface instead of a degraded
 * one. dsh never overwrites existing profile files, so pre-creation wins.
 *
 * The default registry bundles follow the carrier because their own patches
 * mount their rows. Existing user-selected bundle layers are retained.
 */
const PROFILE_BUNDLES = [
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  AGENT_BUNDLE_NAME,
  '@deepseek-ai/dsh-experimental-voice-input-bundle',
  '@deepseek-ai/dsh-experimental-plugin-market-bundle',
  '@deepseek-ai/dsh-experimental-auto-review',
  '@deepseek-ai/dsh-experimental-forge-bundle',
  ...PROFILE_PLUGINS.filter(name => !optionalBundles.includes(name)),
]

/** Mirrors dsh's profile user-patch template. */
const PROFILE_PATCH_TEMPLATE = `# Your patch layer for this dsh profile, applied after every bundle layer:
# a top-level YAML array of loader patch entries (id-targeted config
# overrides, disables, and insert lists; \`!!js\` expressions allowed).
[]
`

/** Mirrors dsh's profile pnpm settings: hoisted, peers resolved at runtime. */
const PROFILE_PNPM_WORKSPACE = `packages:
  - .

nodeLinker: hoisted
autoInstallPeers: false
`

/**
 * Pin one profile's pnpm store to the path the tenant sees.
 *
 * The same home has two names inside the container: root and the gateway see
 * `<home>`, the tenant's jail sees `/home/<account>`. `pnpm` records the store's
 * absolute path in `node_modules/.modules.yaml` and refuses every later install
 * with `ERR_PNPM_UNEXPECTED_STORE` once the recorded path and the resolved one
 * differ — which happens the first time a copy is built outside the jail. The
 * setting makes both views resolve the same store, and a profile that already
 * recorded another one has its `node_modules` rebuilt, the only way to clear it.
 * @param {{ home: string, linuxName: string, uid: number }} user - the tenant.
 * @returns {Promise<void>} resolves once the profile agrees on one store.
 */
async function alignProfileStore(user) {
  const profile = join(user.home, '.dsh', 'profiles', 'web')
  const workspace = join(profile, 'pnpm-workspace.yaml')
  const current = await readFile(workspace, 'utf8').catch(() => undefined)
  if (current === undefined) return
  const storeDir = `/home/${user.linuxName}/.local/share/pnpm/store`
  if (current.includes(`storeDir: ${storeDir}`)) return
  const next = /^storeDir:.*$/mu.test(current)
    ? current.replace(/^storeDir:.*$/mu, `storeDir: ${storeDir}`)
    : `${current.trimEnd()}\nstoreDir: ${storeDir}\n`
  await writeFile(workspace, next)
  await rm(join(profile, 'node_modules'), { recursive: true, force: true }).catch(() => {})
}

/** Plugins shipped from this repository, by package name. */
const MANAGED = ['dsh-client-ui-settings-models', 'dsh-llm-pi-ai', 'dsh-api-session-controller', 'dsh-api-remotes']

/**
 * The dependencies every tenant profile declares: the published payload
 * plugins, pinned to the version this image was built and tested with.
 *
 * Declaring them is what makes them survive. `pnpm` treats a package the
 * manifest does not name as extraneous and moves it into `node_modules/.ignored`
 * on the next install; every market install runs one, so an undeclared market
 * deleted itself — and the carrier and the client panels — halfway
 * through installing a plugin. A declared package is never extraneous, whatever
 * pnpm version answers.
 * @returns {Promise<Record<string, string>>} package name → exact version.
 */
async function profileDependencies() {
  /** @type {Record<string, string>} */
  const dependencies = {}
  for (const name of PROFILE_PLUGINS) {
    if (PAYLOAD_ONLY_PLUGINS.has(name)) continue
    try {
      const manifest = JSON.parse(await readFile(join(AGENT_PLUGIN_ROOT, 'node_modules', name, 'package.json'), 'utf8'))
      if (typeof manifest.version === 'string') dependencies[name] = manifest.version
    } catch (_error) {
      // Not the image, or a payload without that plugin: nothing to declare.
      // The bundle list still says what the image intends.
    }
  }
  return dependencies
}

/**
 * Create the tenant's profile directory before dsh's first boot when it does
 * not exist yet, with the same manifest, user patch, and pnpm settings dsh's
 * own initialization writes — plus the carrier bundle in the layer list. The
 * staged packages ride along below, so the first boot resolves every plugin
 * row without a degraded first session. Every file stays absent-proof:
 * existing profile files are never touched.
 * @param {{
 *   home: string,
 *   linuxName: string,
 *   uid: number,
 * }} user - the tenant whose profile to initialize.
 * @returns {Promise<string>} the profile directory.
 */
async function ensureProfile(user) {
  const profile = join(user.home, '.dsh', 'profiles', 'web')
  const manifestPath = join(profile, 'package.json')
  if (await exists(manifestPath)) return profile
  await mkdir(profile, { recursive: true, mode: 0o700 })
  const manifest = {
    name: 'dsh-profile-web',
    private: true,
    dependencies: await profileDependencies(),
    dsh: { profile: { bundles: [...PROFILE_BUNDLES] } },
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`)
  await writeFile(join(profile, 'cordis.patch.yml'), PROFILE_PATCH_TEMPLATE)
  await writeFile(join(profile, 'pnpm-workspace.yaml'), PROFILE_PNPM_WORKSPACE)
  // mkdir ran as root: hand the created .dsh chain to the tenant, whose dsh
  // process writes sessions and credentials under it.
  await chownTo(join(user.home, '.dsh'), user.uid, user.linuxName)
  return profile
}

/**
 * Whether this image ships the tenant capability transport plugin.
 *
 * Only an image that mounts the plugin may hand a tenant its capability
 * sockets: without this check a gateway would stop binding `image-studio.sock`
 * on a payload where nothing else binds it either.
 * @returns {Promise<boolean>}
 */
export async function capabilitiesPluginShipped() {
  try {
    const carrier = JSON.parse(
      await readFile(join(AGENT_PLUGIN_ROOT, 'node_modules', AGENT_BUNDLE_NAME, 'package.json'), 'utf8'),
    )
    if (typeof carrier.dependencies?.[CAPABILITIES_PLUGIN_NAME] !== 'string') return false
    const plugin = JSON.parse(
      await readFile(join(AGENT_PLUGIN_ROOT, 'node_modules', CAPABILITIES_PLUGIN_NAME, 'package.json'), 'utf8'),
    )
    return typeof plugin.version === 'string'
  } catch (_error) {
    return false
  }
}

/**
 * One entry point for everything plugin-related a launch needs: pre-create
 * the profile, refresh the client bundles, stage the agent-side plugins, and
 * finish the bundle list. Called before spawn and again after a first launch
 * (which created nothing to stage before dsh's profile install could prune
 * it — with the profile pre-created here that second call is a no-op refresh).
 * @param {{
 *   home: string,
 *   linuxName: string,
 *   uid: number,
 * }} user - the tenant whose profile to update.
 * @returns {Promise<boolean>} whether every stage completed. A failure leaves
 *   the previous profile in place and logs why; the launch continues but keeps
 *   capability delegation off, because the plugin it would delegate to cannot
 *   be vouched for. A thrown rejection covers the same case for a caller that
 *   wants to add context.
 */
export async function syncPlugins(user) {
  let complete = true
  let agentPluginsCopied = false
  const begun = Date.now()
  /** @type {string[]} */
  const phases = []
  /**
   * Time one stage and record its label for the single summary line below.
   * @param {string} label - the stage name as it appears in the log.
   * @param {() => Promise<unknown>} run - the stage to run.
   * @returns {Promise<unknown>} whatever the stage resolves.
   */
  const timed = async (label, run) => {
    const start = Date.now()
    try {
      return await run()
    } finally {
      phases.push(`${label} ${String(Date.now() - start)}ms`)
    }
  }
  try {
    await timed('profile', () => ensureProfile(user))
  } catch (error) {
    complete = false
    console.error(`profile pre-creation failed for ${user.linuxName}:`, error.message)
  }
  try {
    await timed('store', () => alignProfileStore(user))
  } catch (error) {
    complete = false
    console.error(`profile store alignment failed for ${user.linuxName}:`, error.message)
  }
  try {
    await timed('client', () => syncClientPlugins(user))
  } catch (error) {
    complete = false
    console.error(`client plugin sync failed for ${user.linuxName}:`, error.message)
  }
  try {
    const { failures, copied } = await timed('agent', () => syncAgentPlugins(user))
    for (const failure of failures) {
      complete = false
      console.error(failure)
    }
    agentPluginsCopied = copied
  } catch (error) {
    complete = false
    console.error(`agent plugin sync failed for ${user.linuxName}:`, error.message)
  }
  let bundlesChanged = false
  try {
    // A profile that predates a bundle must still receive it: pre-creation
    // returns early for an existing manifest, so this is the only path that
    // upgrades a tenant who already signed in.
    const mounted = await timed('bundles', () => mountProfileBundles(user))
    bundlesChanged = mounted.changed
    if (!mounted.ok) complete = false
  } catch (error) {
    complete = false
    console.error(`bundle mount failed for ${user.linuxName}:`, error.message)
  }
  // The stages above may have moved manifest versions the profile's lockfile
  // cannot know about. dsh's plugin updater refuses to operate while the
  // lockfile and node_modules disagree — it cannot prove where the installed
  // package came from, so a failed update could not be rolled back. The
  // refresh resolves the whole dependency graph and cost 12-30s on a slow
  // uplink, while dsh boots without a current lockfile: a marker records the
  // need and the launch refreshes in the background once the instance serves.
  if ((agentPluginsCopied || bundlesChanged) && process.env.VH_LOCKFILE_REFRESH !== 'off') {
    try {
      const profile = join(user.home, '.dsh', 'profiles', 'web')
      await timed('lockfile', () => markLockfileStale(profile))
    } catch (error) {
      console.error(`profile lockfile marker failed for ${user.linuxName}:`, error.message)
    }
  }
  // One line per sync, with its stages: a cold boot is the slowest path a user
  // sees, and a total without the stages cannot say which one to fix.
  console.log(`plugin sync for ${user.linuxName} took ${String(Date.now() - begun)}ms (${phases.join(', ')})`)
  return complete
}

/**
 * Fingerprint a source tree without copying it.
 *
 * A restart used to recopy the whole payload — 83 MB across 4400 files — for
 * every tenant boot, which is most of the twenty seconds a restart took. File
 * count, total bytes and the package version identify the build; the copy can
 * be skipped when they match what the target was built from. Source mtimes are
 * deliberately NOT part of the stamp: every image rebuild rewrites them without
 * changing a byte of content, which used to invalidate all stamps on every
 * deploy and force a full recopy for the first tenant to sign in.
 *
 * @param {string} root - source directory.
 * @returns {Promise<string>} a comparable stamp.
 */
export async function treeStamp(root) {
  let count = 0
  let bytes = 0
  /** @param {string} dir */
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(path)
        continue
      }
      const info = await stat(path).catch(() => undefined)
      if (info === undefined) continue
      count += 1
      bytes += info.size
    }
  }
  await walk(root)
  const version = await readFile(join(root, 'package.json'), 'utf8')
    .then((text) => String(JSON.parse(text)?.version ?? ''))
    .catch(() => '')
  return `${String(count)}:${String(bytes)}:${version}`
}

/**
 * Read the stamp ledger that records which source build each target holds.
 * @param {string} path
 * @returns {Promise<Record<string, string>>}
 */
async function readStamps(path) {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * Read the per-package payload stamps the image build wrote.
 *
 * The manifest summarizes every payload package (file count, total bytes,
 * package version) at image build time, so a launch compares against it
 * instead of stat-walking both payload trees on a slow disk. A deployment
 * without the manifest falls back to walking the source trees.
 * @param {string} path - the manifest file.
 * @returns {Promise<{client: Record<string, string>, agent: Record<string, string>} | undefined>}
 *   the recorded stamps, or undefined when the file is absent or unusable.
 */
async function readPluginStamps(path) {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'))
    const client = parsed?.client
    const agent = parsed?.agent
    if (client === null || typeof client !== 'object') return undefined
    if (agent === null || typeof agent !== 'object') return undefined
    return { client, agent }
  } catch {
    return undefined
  }
}

/**
 * Replace one profile package directory with the image's build.
 *
 * The copy is staged beside the target and renamed into place. `rm` then `cp`
 * leaves the package missing for the whole copy, and any tenant process still
 * importing from that path dies on it; the rename window is a single syscall.
 * It also makes two writers converge: the loser of a rename retries instead of
 * failing the launch (`EEXIST` on the package directory).
 *
 * @param {string} source - image build of the package.
 * @param {string} target - profile copy to replace.
 * @returns {Promise<void>}
 */
async function replaceDirectory(source, target) {
  const staged = `${target}.vh-${String(process.pid)}-${randomUUID().slice(0, 8)}`
  await rm(staged, { recursive: true, force: true })
  // A scoped package's parent (`@borewit`) may not exist yet: `fs.cp` created
  // it, `cp -a` does not.
  await mkdir(dirname(staged), { recursive: true })
  // `fs.cp` copies through JavaScript and measured 40s for the 326 MB agent
  // payload; coreutils does the same tree in 1.6s. This path runs before the
  // tenant's dsh starts, so it is on the first-launch critical path.
  await new Promise((resolve, reject) => {
    execFile('cp', ['-a', source, staged], (error) => { error ? reject(error) : resolve() })
  })
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rm(target, { recursive: true, force: true })
      await rename(staged, target)
      return
    } catch (error) {
      const retryable = ['EEXIST', 'ENOTEMPTY', 'EBUSY'].includes(error?.code)
      if (!retryable || attempt >= 2) {
        await rm(staged, { recursive: true, force: true }).catch(() => {})
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)))
    }
  }
}

/**
 * The `node_modules` shared by every profile under one home.
 *
 * A row whose package no manifest declares is resolved by Node's ancestor
 * lookup from the profile directory, and this is the last position below the
 * tenant home. It is also the one position a profile-scoped `pnpm` run never
 * manages: pnpm prunes its own `node_modules` against the manifest, so a copy
 * staged there is deleted by the next install — every market install is one.
 * @param {string} home - the tenant home.
 * @returns {string} the shared layer directory.
 */
function profileLayer(home) {
  return join(home, '.dsh', 'profiles', 'node_modules')
}

/**
 * Remove a copy an earlier revision staged inside the profile itself.
 *
 * Such a copy sits below the layer, so it answers first and then disappears on
 * the tenant's next install. A package the profile declares is left alone:
 * `pnpm` installs, owns, and repairs that one.
 * @param {string} profile - the tenant's profile directory.
 * @param {string} relative - package name relative to `node_modules`.
 * @returns {Promise<void>}
 */
async function clearLegacyCopy(profile, relative, declared) {
  if (Object.hasOwn(declared, relative)) return
  await rm(join(profile, 'node_modules', relative), { recursive: true, force: true }).catch(() => {})
}

/**
 * The dependencies one profile declares.
 * @param {string} profile - the profile directory.
 * @returns {Promise<Record<string, unknown>>} declared dependencies, empty when unreadable.
 */
async function readProfileDependencies(profile) {
  try {
    const manifest = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
    const dependencies = manifest?.dependencies
    return dependencies !== null && typeof dependencies === 'object' ? dependencies : {}
  } catch (_error) {
    // A profile dsh has not created yet declares nothing; nothing is protected.
    return {}
  }
}

/**
 * Stage the image's build of each deployed browser plugin into the shared layer.
 *
 * The payload directory is the list: whatever the image built is what a tenant
 * gets. A hand-maintained name list drifted from the source tree once and
 * silently shipped the published copies of a forked browser plugin, so an
 * added package now only has to reach the image to reach the profiles.
 * @param {{
 *   home: string,
 *   linuxName: string,
 *   uid: number,
 * }} user - the tenant whose profile to update.
 * @returns {Promise<void>} resolves once every present plugin was staged;
 *   a managed-package failure prevents launching an inconsistent runtime.
 */
export async function syncClientPlugins(user) {
  const profile = join(user.home, '.dsh', 'profiles', 'web')
  const layer = profileLayer(user.home)
  const modules = join(layer, '@deepseek-ai')
  // A deployment without the payload directory is not the image: it has nothing
  // to overlay, and failing here would keep every instance from starting.
  if (!(await exists(PLUGIN_ROOT))) return
  const deployed = (await readdir(PLUGIN_ROOT, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
  // A payload that exists but carries nothing is a broken image, not a choice.
  if (deployed.length === 0) throw new Error(`plugin payload is empty: ${PLUGIN_ROOT}`)
  for (const name of MANAGED) {
    if (!deployed.includes(name)) throw new Error(`deployed plugin missing: ${name}`)
  }
  try {
    await mkdir(modules, { recursive: true })
    // The tenant's own dsh process reads under this directory; root must not
    // keep it.
    await chownDir(layer, user.uid, user.linuxName)
    await chownDir(modules, user.uid, user.linuxName)
  } catch (error) {
    throw new Error('plugin layer is not writable', { cause: error })
  }
  const stampPath = join(modules, '.vh-sync.json')
  const stamps = await readStamps(stampPath)
  const builtStamps = await readPluginStamps(PLUGIN_STAMPS_FILE)
  const declaredDeps = await readProfileDependencies(profile)
  let copied = false
  let stampDirty = false
  try {
    for (const name of deployed) {
      const target = join(modules, name)
      const source = join(PLUGIN_ROOT, name)
      const stamp = builtStamps?.client?.[name] ?? await treeStamp(source)
      if (stamps[name] === stamp && (await exists(join(target, 'package.json')))) {
        await clearLegacyCopy(profile, `@deepseek-ai/${name}`, declaredDeps)
        continue
      }
      try {
        await replaceDirectory(source, target)
        copied = true
      } catch (error) {
        throw new Error(`plugin sync failed: ${name}`, { cause: error })
      }
      stamps[name] = stamp
      stampDirty = true
      await clearLegacyCopy(profile, `@deepseek-ai/${name}`, declaredDeps)
    }
  } finally {
    // dsh has not spawned yet, so no reader can see a root-owned copy during
    // the loop. One recursive chown over the layer replaces a `chown -R`
    // process per package, and the ledger is written once instead of once per
    // package — the dominant cost when an image update invalidates 82 stamps.
    if (copied) await chownTo(modules, user.uid, user.linuxName)
    if (stampDirty) {
      await writeFile(stampPath, JSON.stringify(stamps), { mode: 0o600 }).catch(() => {})
      await chownDir(stampPath, 0, 'root')
    }
  }
}

/**
 * Stage the image's agent-side payload for one tenant.
 *
 * A published payload plugin is a declared profile dependency and lands in the
 * profile's own `node_modules`, where `pnpm` owns it. Everything else lands in
 * the shared layer (see {@link profileLayer}): those packages are not on the
 * registry, so no manifest can declare them, and a copy inside the profile is
 * extraneous to the next install. Two rules keep the copy safe:
 *
 * - the unpublished plugins and the carrier overwrite whatever the profile
 *   holds (a broken earlier hand-install must not survive, and an updated image
 *   must reach existing tenants);
 * - Mnemon extensions are staged beside their parent package so their peer
 *   imports resolve before a profile-scoped install.
 *
 * A published payload plugin (see {@link PROFILE_PLUGINS}) is staged *and*
 * declared: the copy makes the first boot work without a registry install, the
 * declaration is what stops the next `pnpm` run from deleting that copy.
 *
 * Runs after {@link ensureProfile}, so a brand-new tenant's first boot already
 * resolves the carrier bundle and its plugin packages.
 *
 * @param {{
 *   home: string,
 *   linuxName: string,
 *   uid: number,
 * }} user - the tenant whose profile to update.
 * @returns {Promise<{failures: string[], copied: boolean}>} one message per
 *   stage that did not complete, and whether any package tree was written.
 *   An empty failure list means every package the payload declares reached
 *   its target.
 *   The caller decides whether an incomplete stage withholds delegation.
 */
async function syncAgentPlugins(user) {
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(AGENT_PLUGIN_ROOT, 'manifest.json'), 'utf8'))
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return { failures: [`agent plugin sync skipped: cannot read manifest: ${String(error.message)}`], copied: false }
    }
    return { failures: [], copied: false }
  }
  const failures = []
  const profile = join(user.home, '.dsh', 'profiles', 'web')
  const plugins = new Set(manifest.plugins ?? [])
  const payloadModules = join(AGENT_PLUGIN_ROOT, 'node_modules')
  const profileModules = join(profile, 'node_modules')
  const layer = profileLayer(user.home)
  await mkdir(layer, { recursive: true })
  await mkdir(profileModules, { recursive: true })
  await chownDir(layer, user.uid, user.linuxName)
  await chownDir(profileModules, user.uid, user.linuxName)
  const agentStampPath = join(profile, '.vh-agent-sync.json')
  const stamps = await readStamps(agentStampPath)
  const builtStamps = await readPluginStamps(PLUGIN_STAMPS_FILE)
  const declaredDeps = await readProfileDependencies(profile)
  let copiedLayer = false
  let copiedProfile = false
  let stampDirty = false
  const mnemon = JSON.parse(await readFile(join(payloadModules, 'dsh-mnemon', 'package.json'), 'utf8')
    .catch(error => {
      if (error.code === 'ENOENT') return '{}'
      throw error
    }))
  const mnemonExtensions = new Set(Object.keys(mnemon.dependencies ?? {}).filter(name => name.startsWith('dsh-mnemon-')))
  for (const relative of await stagedPackagePaths(payloadModules)) {
    const parts = relative.split('/')
    const name = relative.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
    // Mnemon's sources, strategies and providers import its SDK as a peer.
    // Stage them beside the parent package so they resolve the same instance
    // before the first pnpm install. pnpm retains these transitive dependencies.
    const declared = (PROFILE_PLUGINS.includes(name) && !PAYLOAD_ONLY_PLUGINS.has(name)) || mnemonExtensions.has(name)
    const root = declared ? profileModules : layer
    const target = join(root, relative)
    // The carrier and every manifest plugin are refreshed when the image's
    // build moved — the stamp records which build the copy came from, so an
    // unchanged image costs a stat walk instead of a copy on every boot.
    // A payload-only package the profile still declares is mid-migration: its
    // manifest entry goes away this boot, so stage the layer copy now instead
    // of trusting a stamp recorded for the old profile-scoped copy.
    const migrating = !declared && PAYLOAD_ONLY_PLUGINS.has(name) && declaredDeps[name] !== undefined
    const stamp = builtStamps?.agent?.[relative] ?? await treeStamp(join(payloadModules, relative))
    const stale = migrating || stamps[relative] !== stamp || !(await exists(join(target, 'package.json')))
    if (stale) {
      try {
        await replaceDirectory(join(payloadModules, relative), target)
        if (declared) copiedProfile = true
        else copiedLayer = true
        stamps[relative] = stamp
        stampDirty = true
      } catch (error) {
        failures.push(`agent plugin sync failed for ${name} in ${user.linuxName}: ${String(error.message)}`)
      }
    }
    if (!declared) await clearLegacyCopy(profile, relative, migrating ? {} : declaredDeps)
  }
  // One recursive chown per tree, and one ledger write, instead of a process
  // and a file write per package. dsh has not spawned yet, so there is no
  // reader to see a root-owned package while the loop runs.
  if (copiedLayer) await chownTo(layer, user.uid, user.linuxName)
  if (copiedProfile) await chownTo(profileModules, user.uid, user.linuxName)
  if (stampDirty) await writeFile(agentStampPath, JSON.stringify(stamps), { mode: 0o600 }).catch(() => {})
  // A name the manifest lists but the payload lacks used to leave no trace: the
  // loop above only walks packages that are present, so the tenant silently
  // booted without that plugin (including the market) and nothing was logged. An
  // image whose payload was copied without these packages must say so.
  for (const name of plugins) {
    if (await exists(join(payloadModules, name))) continue
    failures.push(`agent plugin missing from payload: ${name} (tenant ${user.linuxName}, root ${AGENT_PLUGIN_ROOT})`)
  }
  return { failures, copied: copiedProfile || copiedLayer }
}

/** How long the lockfile-only refresh may run before it counts as failed. */
const LOCKFILE_REFRESH_TIMEOUT_MS = 120_000

/** Marker file that records a pending lockfile refresh for one profile. */
const LOCKFILE_MARKER = '.vh-lockfile-stale'

/** Single-flight background lockfile refreshes, keyed by profile directory. */
const lockfileRefreshes = new Map()

/**
 * Regenerate one profile's pnpm lockfile against its manifest, without
 * touching node_modules.
 * @param {string} profile - the tenant profile directory.
 * @returns {Promise<void>} resolves once pnpm has written the lockfile.
 */
function refreshProfileLockfile(profile) {
  return new Promise((resolve, reject) => {
    // The manifest's registry metadata is usually in the tenant's pnpm store
    // from an earlier boot; skipping the network for those packages is the
    // difference between seconds and tens of seconds on a slow registry.
    //
    // pnpm 11 verifies the lockfile against supply-chain policies before it
    // resolves, and that verification is one live registry request per
    // lockfile entry: 266 entries cost 95s on this deployment's uplink, which
    // is the whole first-launch delay after an image update. The lockfile is
    // the trusted base here — this pass only re-resolves the profile's own
    // lockfile against a manifest the gateway wrote from the image, and it
    // installs nothing — so `--trust-lockfile` removes the download without
    // weakening any install that downloads packages.
    execFile('pnpm', ['install', '--lockfile-only', '--prefer-offline', '--trust-lockfile', '--reporter=silent'], {
      cwd: profile,
      timeout: LOCKFILE_REFRESH_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    }, (error, _stdout, stderr) => {
      if (error) reject(new Error(stderr.trim().split('\n').at(-1) || error.message))
      else resolve()
    })
  })
}

/**
 * Record that one profile's lockfile needs a refresh after a manifest change.
 * @param {string} profile - the tenant profile directory.
 * @returns {Promise<void>}
 */
async function markLockfileStale(profile) {
  await writeFile(join(profile, LOCKFILE_MARKER), `${new Date().toISOString()}\n`, { mode: 0o600 })
}

/**
 * Refresh a tenant profile's pnpm lockfile once its dsh is serving.
 *
 * Runs after the launch instead of before the spawn: the refresh resolves the
 * whole dependency graph and cost 12-30s on a slow uplink, while dsh boots
 * without a current lockfile. The marker written by the sync keeps a failed or
 * interrupted refresh pending for the next launch. Failures are logged and
 * leave the marker in place; the caller never has to await this.
 * @param {{
 *   home: string,
 *   linuxName: string,
 *   uid: number,
 * }} user - the tenant whose profile lockfile to refresh.
 * @returns {Promise<void>} resolves once the marker is cleared, the refresh
 *   failed (marker kept), or there was nothing to do.
 */
export async function refreshProfileLockfileInBackground(user) {
  if (process.env.VH_LOCKFILE_REFRESH === 'off') return
  const profile = join(user.home, '.dsh', 'profiles', 'web')
  const marker = join(profile, LOCKFILE_MARKER)
  if (!(await exists(marker))) return
  const running = lockfileRefreshes.get(profile)
  if (running !== undefined) {
    await running
    return
  }
  const pending = (async () => {
    try {
      await refreshProfileLockfile(profile)
      await chownTo(join(profile, 'pnpm-lock.yaml'), user.uid, user.linuxName)
      await rm(marker, { force: true })
      console.log(`profile lockfile refreshed for ${user.linuxName}`)
    } catch (error) {
      console.error(`profile lockfile refresh failed for ${user.linuxName}:`, error instanceof Error ? error.message : error)
    } finally {
      lockfileRefreshes.delete(profile)
    }
  })()
  lockfileRefreshes.set(profile, pending)
  await pending
}

/**
 * Staged payload package paths: top-level entries, with @scopes expanded.
 * @param {string} root - the payload's node_modules directory.
 * @returns {Promise<string[]>} package paths relative to the modules root,
 *   sorted.
 */
async function stagedPackagePaths(root) {
  const paths = []
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return paths
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith('@')) {
      for (const child of await readdir(join(root, entry.name), { withFileTypes: true })) {
        if (child.isDirectory()) paths.push(`${entry.name}/${child.name}`)
      }
    } else {
      paths.push(entry.name)
    }
  }
  return paths.sort()
}

/**
 * Write the per-package stamp manifest the gateway reads at launch.
 *
 * Run by the image build after the payload roots are in place. The stamps use
 * the same {@link treeStamp} summary the sync ledger records, so a package is
 * copied exactly when its image build changed, without the gateway walking the
 * payload trees on every tenant launch.
 * @param {{
 *   pluginRoot: string,
 *   agentRoot: string,
 *   out: string,
 * }} options - the client payload root, the agent payload root, and the
 *   manifest path to write.
 * @returns {Promise<{client: Record<string, string>, agent: Record<string, string>}>}
 *   the written stamps.
 */
export async function writePluginStamps({ pluginRoot, agentRoot, out }) {
  const client = {}
  const deployed = (await readdir(pluginRoot, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
  for (const name of deployed) client[name] = await treeStamp(join(pluginRoot, name))
  const agent = {}
  const modules = join(agentRoot, 'node_modules')
  for (const relative of await stagedPackagePaths(modules)) {
    agent[relative] = await treeStamp(join(modules, relative))
  }
  await writeFile(out, `${JSON.stringify({ client, agent })}\n`)
  return { client, agent }
}

/**
 * Whether one dependency spec points at this image's plugin payload.
 * @param {unknown} spec - a manifest dependency value.
 * @returns {boolean}
 */
function isPayloadLink(spec) {
  return typeof spec === 'string'
    && spec.startsWith('link:')
    && (spec.includes(PLUGIN_ROOT) || spec.includes(AGENT_PLUGIN_ROOT))
}

/**
 * Append the bundles and dependencies a profile is missing (idempotent JSON
 * edit), and drop the ones an earlier revision got wrong.
 *
 * A bundle layer is what mounts its plugin rows, so a profile that predates the
 * carrier still has to receive it. A dependency is what keeps a plugin out of
 * `pnpm`'s extraneous sweep, so a profile created before this image declared the
 * market has to receive it too — otherwise its next install
 * deletes them. `link:` specs onto this image's payload are the opposite case:
 * `pnpm install` runs inside the tenant's jail, where that path does not exist,
 * so the install failed and left `node_modules` incomplete ("1 entry did not
 * activate"). Those entries are removed.
 * @param {string} profile - the tenant's profile directory.
 * @param {{ linuxName: string }} user - the tenant, for diagnostics.
 * @param {readonly string[]} names - bundle package names that must be listed.
 * @param {Record<string, string>} declared - dependencies that must be present.
 * @returns {Promise<{ok: boolean, changed: boolean}>} whether the manifest is
 *   correct now, and whether this call wrote it.
 */
async function mountBundles(profile, user, names, declared) {
  const manifestPath = join(profile, 'package.json')
  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    const bundles = manifest?.dsh?.profile?.bundles
    if (!Array.isArray(bundles)) return { ok: true, changed: false }
    const retained = bundles.filter(name => name !== RETIRED_BOT)
    let changed = retained.length !== bundles.length
    manifest.dsh.profile.bundles = retained
    for (const name of names) {
      if (retained.includes(name)) continue
      retained.push(name)
      changed = true
    }
    const dependencies = manifest.dependencies ?? {}
    for (const [name, spec] of Object.entries(dependencies)) {
      if (name !== RETIRED_BOT && !isPayloadLink(spec)) continue
      delete dependencies[name]
      changed = true
    }
    for (const [name, spec] of Object.entries(declared)) {
      if (dependencies[name] === spec) continue
      dependencies[name] = spec
      changed = true
    }
    // A dependency an earlier revision wrongly declared for an unpublished
    // payload package fails every pnpm run; drop it and let the copy move to
    // the shared layer on the next agent-plugin sync.
    for (const name of PAYLOAD_ONLY_PLUGINS) {
      if (dependencies[name] === undefined) continue
      delete dependencies[name]
      changed = true
    }
    if (changed) {
      manifest.dependencies = dependencies
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    }
    // Remove the retired code in both lookup locations. Plugin-owned data stays in the tenant home.
    await rm(join(profile, 'node_modules', RETIRED_BOT), { recursive: true, force: true })
    await rm(join(profile, '..', 'node_modules', RETIRED_BOT), { recursive: true, force: true })
    return { ok: true, changed }
  } catch (error) {
    console.error(`bundle mount failed for ${user.linuxName}:`, error.message)
    return { ok: false, changed: false }
  }
}

/**
 * Ensure one tenant's profile lists the default bundles and all shipped dependencies.
 * @param {{
 *   home: string,
 *   linuxName: string,
 *   uid: number,
 * }} user - the tenant whose profile to update.
 * @returns {Promise<{ok: boolean, changed: boolean}>} whether the profile lists them.
 */
async function mountProfileBundles(user) {
  return mountBundles(
    join(user.home, '.dsh', 'profiles', 'web'),
    user,
    PROFILE_BUNDLES,
    await profileDependencies(),
  )
}

/**
 * @param {string} path
 * @returns {Promise<boolean>} whether the path exists.
 */
async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * Hand the copied tree to the tenant; the gateway runs as root.
 * @param {string} path
 * @param {number} uid
 * @param {string} group
 * @returns {Promise<void>}
 */
function chownTo(path, uid, group) {
  return new Promise((resolve) => {
    execFile('chown', ['-R', `${String(uid)}:${group}`, path], () => { resolve() })
  })
}

/**
 * Hand one directory, not its contents, to the tenant.
 *
 * `chownTo` recurses, which fits a package copy but not `node_modules` itself:
 * that directory holds thousands of entries that already belong to the tenant,
 * and it has to stay writable so the profile's own install can add a package.
 * A root-owned `node_modules` is what turns a plugin install into EACCES for
 * the tenant, and a shared one is what lets two tenants see each other's
 * plugin store.
 *
 * @param {string} path - directory to hand over.
 * @param {number} uid - tenant uid.
 * @param {string} group - tenant group name.
 * @returns {Promise<void>}
 */
function chownDir(path, uid, group) {
  return new Promise((resolve) => {
    execFile('chown', [`${String(uid)}:${group}`, path], () => { resolve() })
  })
}
