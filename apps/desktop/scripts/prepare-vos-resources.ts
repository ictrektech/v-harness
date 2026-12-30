/**
 * Stage the v-harness Desktop flavor's VOS runtime resources: the complete
 * bundled skill set, the plugin payload a Web tenant receives from the image,
 * and the API pages the gateway serves.
 *
 * The Web deployment copies `skills/` to `/opt/v-harness/skills` and builds a
 * plugin payload under `/opt/v-harness/agent-plugins` (Dockerfile
 * `agent-plugins` stage). The Desktop installer carries the same payload under
 * `resources/vos/skills`, `resources/vos/agent-plugins` and
 * `resources/vos/api-docs`, and the Electron main process stages them into the
 * desktop profile and skill directory before the Host starts.
 *
 * Usage (after the workspace artifacts are built):
 *   pnpm exec tsx apps/desktop/scripts/prepare-vos-resources.ts --out <dir>
 */

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pruneVosPayload, registryStaging, UNPUBLISHED_CLIENT_PACKAGES, verifyVosPayload } from './vos-resources-policy.mjs'

const REPOSITORY_ROOT = resolve(import.meta.dirname, '..', '..', '..')
const AGENT_PLUGIN_PACKAGES = readFileSync(join(REPOSITORY_ROOT, 'gateway/agent-plugins/plugins.txt'), 'utf8')
  .split('\n')
  .map(line => line.trim())
  .filter(Boolean)
const REGISTRY_PLUGIN_FILE = join(REPOSITORY_ROOT, 'gateway/agent-plugins/registry-plugins.json')
const OPTIONAL_BUNDLES_FILE = join(REPOSITORY_ROOT, 'gateway/agent-plugins/optional-bundles.json')
const REGISTRY_PLUGINS = JSON.parse(readFileSync(REGISTRY_PLUGIN_FILE, 'utf8')) as Record<string, string>

/** Package files a client plugin carries, mirroring what `pnpm pack` ships for these packages. */
const CLIENT_PAYLOAD_FILES = ['package.json', 'lib', 'locale', 'assets']

/** Test or runtime residue that must not reach the installer. */
function skipResidue(source: string): boolean {
  const name = source.split(/[\\/]/u).at(-1)
  return name === '__pycache__' || name === '.DS_Store' || name === 'node_modules'
}

/**
 * Patch the registry plugins exactly as the Dockerfile's agent-plugins stage
 * does, so a Desktop profile loads the same artifacts as a Web tenant.
 * @param modules - payload `node_modules` directory.
 */
function patchRegistryPlugins(modules: string): void {
  run(process.execPath, [join(REPOSITORY_ROOT, 'gateway/agent-plugins/set-billion-context-bind.mjs'),
    join(modules, 'billion-context/dist/agent/dsh-native.js')])
  run(process.execPath, [join(REPOSITORY_ROOT, 'gateway/agent-plugins/set-media-desk-runtime.mjs'),
    join(modules, 'dsh-media-desk/package.json')])
  run(process.execPath, [join(REPOSITORY_ROOT, 'gateway/agent-plugins/set-market-default.mjs'),
    join(modules, 'dshmarket/lib/routes.js')])
  run(process.execPath, [join(REPOSITORY_ROOT, 'gateway/agent-plugins/set-im-artifact-dedupe.mjs'),
    join(modules, '@xmanrui/dsh-im/lib/index.js')])
  const connector = join(modules, 'dsh-mcp-connector/cordis.patch.yml')
  const before = readFileSync(connector, 'utf8')
  const after = before.replace('showSidebarEntry: true', 'showSidebarEntry: false')
  if (after === before) throw new Error('dsh-mcp-connector: showSidebarEntry: true not found; re-check the sidebar patch')
  writeFileSync(connector, after)
}

/**
 * Run one command synchronously with inherited output.
 * @param command - executable path.
 * @param args - argument list.
 * @param cwd - working directory.
 */
function run(command: string, args: readonly string[], cwd: string = REPOSITORY_ROOT): void {
  if (process.platform === 'win32' && /\.[cm]?js$/iu.test(command)) {
    execFileSync(process.execPath, [command, ...args], { cwd, stdio: 'inherit' })
    return
  }
  execFileSync(command, args, { cwd, stdio: 'inherit' })
}

/** Absolute path of the npm CLI entrypoint bundled with the running Node.js installation. */
function npmCliEntry(): string {
  return join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
}

/** Target operating system of the Desktop being packaged, defaulting to the build host. */
function targetPlatform(): string {
  return process.env.DSH_DESKTOP_TARGET_PLATFORM ?? process.platform
}

/** Target CPU of the Desktop being packaged, defaulting to the build host. */
function targetArch(): string {
  return process.env.DSH_DESKTOP_TARGET_ARCH ?? process.arch
}

/**
 * Build the npm install arguments that stage the registry plugins for one Desktop target.
 * npm's optional-dependency resolution follows the build host unless the target platform is
 * named explicitly, so the arguments always carry `--os` and `--cpu`.
 * @param registryDir - temporary install prefix.
 * @param specs - exact `name@version` specs to install.
 * @param registry - registry URL to install from.
 * @param platform - target Node.js platform (`win32`, `darwin`, `linux`).
 * @param arch - target Node.js architecture (`x64`, `arm64`).
 * @returns The `npm install` argument vector.
 */
export function registryInstallArgs(
  registryDir: string,
  specs: readonly string[],
  registry: string,
  platform: string,
  arch: string,
): string[] {
  return ['install', '--prefix', registryDir, '--no-save', '--ignore-scripts', '--legacy-peer-deps',
    '--os', platform, '--cpu', arch,
    '--registry', registry, ...specs]
}

/** Absolute path of a node_modules bin entry, run through Node so no shell shim is needed. */
function nodeBinEntry(packageName: string, ...entry: string[]): string {
  return join(REPOSITORY_ROOT, 'node_modules', packageName, ...entry)
}

/**
 * Stage the unpublished client panels the carrier bundle mounts. The Web image
 * builds them under `/opt/v-harness/plugins`; the Desktop payload carries the
 * same built packages in its shared layer.
 * @param modules - payload `node_modules` directory.
 */
function stageUnpublishedClientPackages(modules: string): void {
  for (const directoryName of UNPUBLISHED_CLIENT_PACKAGES) {
    const source = join(REPOSITORY_ROOT, 'packages', 'client', directoryName)
    const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')) as { name: string }
    const target = join(modules, ...manifest.name.split('/'))
    for (const entry of CLIENT_PAYLOAD_FILES) {
      if (!existsSync(join(source, entry))) continue
      cpSync(join(source, entry), join(target, entry), { recursive: true, dereference: true, filter: source => !skipResidue(source) })
    }
  }
}

function stageAgentPlugins(out: string): void {
  const payload = join(out, 'agent-plugins')
  rmSync(payload, { recursive: true, force: true })
  mkdirSync(join(payload, 'node_modules'), { recursive: true })
  const pluginDirs = AGENT_PLUGIN_PACKAGES.map(directory => join(REPOSITORY_ROOT, directory))
  const tscTargets = pluginDirs.map(directory => join(directory, 'tsconfig.json'))
  run(process.execPath, [nodeBinEntry('typescript', 'bin', 'tsc'), '-b', ...tscTargets])
  run(process.execPath, [nodeBinEntry('tsdown', 'dist', 'run.mjs'),
    '--config-loader', 'native', '--config', join(REPOSITORY_ROOT, 'scripts/agent-plugins.tsdown.config.ts'),
  ])
  for (const directory of AGENT_PLUGIN_PACKAGES) {
    if (!existsSync(join(REPOSITORY_ROOT, directory, 'lib', 'index.js'))) {
      throw new Error(`vos resources: ${directory}/lib/index.js was not built`)
    }
  }
  run(process.execPath, ['--import', 'tsx/esm', join(REPOSITORY_ROOT, 'scripts/stage-agent-plugins.ts'), '--out', payload])

  const registryDir = mkdtempSync(join(tmpdir(), 'vos-registry-plugins-'))
  try {
    const specs = registryStaging(REGISTRY_PLUGINS).install.map(([name, version]) => `${name}@${version}`)
    const installArgs = registryInstallArgs(
      registryDir,
      specs,
      process.env.VOS_NPM_REGISTRY ?? 'https://registry.npmjs.org',
      targetPlatform(),
      targetArch(),
    )
    // Node 24 refuses to spawn `.cmd` shims without a shell (EINVAL), so Windows
    // runs the npm CLI through the same Node.js installation instead.
    if (process.platform === 'win32') {
      run(npmCliEntry(), installArgs)
    } else {
      run('npm', installArgs)
    }
    // npm's `.bin` entries are symlinks into the temporary prefix removed below;
    // the payload carries no executables, so they are dropped before the copy.
    rmSync(join(registryDir, 'node_modules', '.bin'), { recursive: true, force: true })
    cpSync(join(registryDir, 'node_modules'), join(payload, 'node_modules'), { recursive: true, dereference: true })
  } finally {
    rmSync(registryDir, { recursive: true, force: true })
  }
  cpSync(join(REPOSITORY_ROOT, 'gateway/agent-plugins/openmotion'), join(payload, 'node_modules/openmotion-dsh'), { recursive: true })
  const carrierPatchPath = join(payload, 'node_modules/vh-agent-plugins/cordis.patch.yml')
  const carrierPatch = readFileSync(carrierPatchPath, 'utf8')
  const carrierTimeout = '        toolCallTimeoutMs: 120000\n'
  if (!carrierPatch.includes(carrierTimeout)) throw new Error('vh-agent-plugins: MCPHub timeout marker not found; re-check the carrier patch')
  // The desktop starts its Host before the user signs in to a VOS host, so the
  // MCPHub client must keep reconnecting while the login is added.
  writeFileSync(carrierPatchPath, carrierPatch.replace(carrierTimeout,
    `${carrierTimeout}        reconnect:\n          maxAttempts: 100000\n          maxDelayMs: 30000\n`))
  stageUnpublishedClientPackages(join(payload, 'node_modules'))
  patchRegistryPlugins(join(payload, 'node_modules'))
  const manifestPath = join(payload, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { plugins: string[]; packages: Record<string, string> }
  manifest.plugins.push(...Object.keys(REGISTRY_PLUGINS))
  manifest.packages = { ...manifest.packages, ...registryStaging(REGISTRY_PLUGINS).versions(join(payload, 'node_modules')) }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`)
  cpSync(REGISTRY_PLUGIN_FILE, join(payload, 'registry-plugins.json'))
  cpSync(OPTIONAL_BUNDLES_FILE, join(payload, 'optional-bundles.json'))
  pruneVosPayload(payload)
}

/**
 * Build the VOS payload, the complete skill directory and the API pages under one output root.
 * @param out - destination directory (replaced).
 */
export function prepareVosResources(out: string): void {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  cpSync(join(REPOSITORY_ROOT, 'skills'), join(out, 'skills'), { recursive: true, filter: source => !skipResidue(source) })
  stageAgentPlugins(out)
  const apiDocs = join(out, 'api-docs')
  mkdirSync(apiDocs, { recursive: true })
  for (const language of ['zh', 'en']) {
    cpSync(join(REPOSITORY_ROOT, 'gateway', 'pages', `api-${language}.md`), join(apiDocs, `api-${language}.md`))
  }
  console.log(`vos resources: ${out}`)
}

function main(): void {
  const { values } = parseArgs({ options: { out: { type: 'string' } } })
  if (values.out === undefined) throw new Error('usage: prepare-vos-resources.ts --out <directory>')
  const out = resolve(REPOSITORY_ROOT, values.out)
  if (!existsSync(join(REPOSITORY_ROOT, 'gateway/agent-plugins/plugins.txt'))) throw new Error('missing agent plugin list')
  prepareVosResources(out)
  const entries = readdirSync(out)
  if (!entries.includes('agent-plugins') || !entries.includes('skills') || !entries.includes('api-docs')) {
    throw new Error('vos resources incomplete')
  }
  const issues = verifyVosPayload(join(out, 'agent-plugins'))
  if (issues.length > 0) throw new Error(`vos resources incomplete:\n${issues.join('\n')}`)
}

if (import.meta.main) main()
