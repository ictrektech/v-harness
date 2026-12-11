/**
 * NAS directories the tenants see, resolved from the platform's grants.
 *
 * v-harness is a pure receiver: the platform decides what is shared and how,
 * and every projected directory is bound into every tenant's jail. The platform
 * mounts each authorized directory under one root — each storage space
 * contributes `<space>/public` (the shared directory its users see) and
 * `<space>/users/<user>/data` (one directory per user) — and this module walks
 * that tree, deduplicates the platform's mount aliases, and hands the whole set
 * to every tenant. Access control lives in the platform's grant panel; a
 * directory that leaves the projection disappears on the next launch.
 *
 * Writability mirrors what the platform mounted, read from `/proc/self/
 * mountinfo`: a grant mounted read-write is bound read-write, one mounted
 * read-only is bound read-only. No probe or policy narrows it further — the
 * kernel's permission bits decide, per directory, what a write actually does.
 *
 * @module v-harness/gateway/nas
 */

import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'

/** Where the platform mounts granted directories when the deployment names none. */
const DEFAULT_EXPOSED_ROOT = '/exposed'
/** Levels searched for the `public` / `users/<user>/data` anchors. */
const MAX_SCAN_DEPTH = 6
/** Entries a shared volume commonly carries that are never documents. */
const SKIP_NAMES = new Set([
  'lost+found', 'System Volume Information', '$RECYCLE.Bin', '@eaDir', '#recycle', 'node_modules',
])
/** A binding name becomes a path segment in the jail, so keep it boring. */
const SAFE_NAME = /[^A-Za-z0-9._-]/gu
/** Names longer than this are truncated; the platform's own names are short. */
const MAX_NAME_LENGTH = 64
/** The granted tree is a network filesystem; one scan serves several launches. */
const SCAN_TTL_MS = 60_000

/**
 * Result of one scan of the granted root.
 * @typedef {{
 *   publics: { space: string, label: string, path: string }[],
 *   mine: { owner: string, space: string, label: string, path: string }[],
 *   gids: number[],
 * }} NasScan
 */

/**
 * One directory the jail binds for every tenant.
 *
 * `kind` is `public` for a storage space's shared directory (target
 * `~/nas/public/<space>`) and `mine` for a user data directory (target
 * `~/nas/mine/<owner>`). `writable` mirrors the mount options the platform
 * used; the kernel's permission bits decide per directory what a write does.
 *
 * @typedef {{
 *   kind: 'public' | 'mine',
 *   name: string,
 *   source: string,
 *   writable: boolean,
 * }} NasBinding
 */

/** @type {{ root: string, at: number, scan: Promise<NasScan> } | undefined} */
let scanCache

/**
 * Read the mounts this process can see: mount point → read-only flag.
 *
 * `/proc/self/mountinfo` rather than `stat(2)`: the platform mounts granted
 * directories as bind mounts, which share their parent's device and which
 * `stat` cannot tell apart from an ordinary directory.
 * @returns {Promise<Map<string, boolean>>} mount points, with mountinfo's
 *   escapes decoded, mapped to whether the mount is read-only.
 */
async function mountTable() {
  let raw
  try {
    raw = await readFile('/proc/self/mountinfo', 'utf8')
  } catch {
    return new Map()
  }
  const table = new Map()
  for (const line of raw.split('\n')) {
    const fields = line.split(' ')
    if (fields.length < 6) continue
    const point = fields[4].replace(/\\([0-7]{3})/gu, (_match, octal) => String.fromCharCode(Number.parseInt(octal, 8)))
    table.set(point, fields[5].split(',').includes('ro'))
  }
  return table
}

/**
 * Whether one path sits on a read-only mount.
 *
 * The nearest ancestor mount decides: a grant mounted read-only by the platform
 * binds read-only even when the backing volume underneath is read-write.
 * @param {string} path - real path of a granted directory.
 * @param {Map<string, boolean>} mounts - mount points and their read-only flags.
 * @returns {boolean}
 */
function onReadOnlyMount(path, mounts) {
  let ro = false
  let best = ''
  for (const [point, readOnly] of mounts) {
    const prefix = point === '/' ? '/' : `${point}${sep}`
    if ((path === point || path.startsWith(prefix)) && point.length > best.length) {
      best = point
      ro = readOnly
    }
  }
  return ro
}

/**
 * Real path of a directory, or undefined when it cannot be resolved as one.
 * @param {string} path - absolute path.
 * @returns {Promise<string | undefined>}
 */
async function resolveDir(path) {
  try {
    const resolved = await realpath(path)
    return (await stat(resolved)).isDirectory() ? resolved : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether a resolved path stays inside the granted root.
 *
 * A link within a granted space (`public/docs -> /`) would otherwise bind this
 * container's own tree into every tenant.
 * @param {string} root - real path of the granted root.
 * @param {string} path - real path of a candidate.
 * @returns {boolean}
 */
function insideRoot(root, path) {
  return path.startsWith(`${root}${sep}`)
}

/**
 * A path segment safe for the jail's bind target and stable across launches.
 * @param {string} raw - the directory name the platform used.
 * @returns {string}
 */
function segmentName(raw) {
  const cleaned = raw.replace(SAFE_NAME, '_').slice(0, MAX_NAME_LENGTH)
  return cleaned === '' || /^\.+$/u.test(cleaned) ? 'space' : cleaned
}

/**
 * Give each granted directory a unique target name.
 *
 * Two directories may share a basename, and the target name is a path the agent
 * keeps across launches, so the numbering is positional and deterministic.
 * @param {string[]} bases - name candidate per entry.
 * @returns {string[]} one unique name per entry.
 */
function uniqueNames(bases) {
  const used = new Set()
  return bases.map((base) => {
    const cleaned = segmentName(base)
    let name = cleaned
    for (let index = 2; used.has(name); index += 1) name = `${cleaned}-${String(index)}`
    used.add(name)
    return name
  })
}

/**
 * Walk the granted tree for the two anchors the platform creates.
 *
 * The walk stops at each anchor instead of descending into user content: a
 * granted space can hold tens of thousands of directories, and every step here
 * is a network round trip. Symlinks are not followed, so a link cannot lead the
 * walk out of the granted root.
 * @param {string} root - real path of the granted root.
 * @returns {Promise<{
 *   publics: { space: string, anchor: string }[],
 *   users: { owner: string, space: string, anchor: string }[],
 * }>}
 */
async function findAnchors(root) {
  /** @type {{ space: string, anchor: string }[]} */
  const publics = []
  /** @type {{ owner: string, space: string, anchor: string }[]} */
  const users = []
  /** @type {{ path: string, depth: number }[]} */
  const stack = [{ path: root, depth: 0 }]
  while (stack.length > 0) {
    const current = /** @type {{ path: string, depth: number }} */ (stack.pop())
    if (current.depth >= MAX_SCAN_DEPTH) continue
    let children
    try {
      children = await readdir(current.path, { withFileTypes: true })
    } catch {
      continue
    }
    children.sort((left, right) => left.name.localeCompare(right.name))
    for (const child of children) {
      if (child.name.startsWith('.') || SKIP_NAMES.has(child.name) || !child.isDirectory()) continue
      const childPath = join(current.path, child.name)
      if (child.name === 'public') {
        publics.push({ space: basename(current.path), anchor: childPath })
        continue
      }
      // `users/<user>/data`: the anchor is the data directory itself.
      if (child.name === 'data' && basename(dirname(current.path)) === 'users') {
        users.push({
          owner: basename(current.path),
          space: basename(dirname(dirname(current.path))),
          anchor: childPath,
        })
        continue
      }
      stack.push({ path: childPath, depth: current.depth + 1 })
    }
  }
  return { publics, users }
}

/**
 * The directories an anchor holds as separate bind mounts, or the anchor itself.
 *
 * An administrator may grant one subdirectory of a shared volume; the platform
 * then mounts that subdirectory alone below the anchor, and binding the anchor
 * would show an empty directory at that name.
 * @param {string} anchor - real path of the anchor directory.
 * @param {Map<string, boolean>} mounts - mount points and their read-only flags.
 * @returns {Promise<string[]>}
 */
async function effectiveRoots(anchor, mounts) {
  let children
  try {
    children = await readdir(anchor, { withFileTypes: true })
  } catch {
    return [anchor]
  }
  const mounted = []
  for (const child of children) {
    if (child.name.startsWith('.') || SKIP_NAMES.has(child.name)) continue
    const path = await resolveDir(join(anchor, child.name))
    if (path !== undefined && mounts.has(path)) mounted.push(path)
  }
  return mounted.length > 0 ? mounted.sort() : [anchor]
}

/**
 * Read the platform's volume nicknames: `/exposed/volumes/<昵称>` symlinks to
 * the volume's UUID directory, so the map keys are resolved volume paths and a
 * binding can name itself after what a person recognizes instead of the UUID.
 * @param {string} root - real path of the granted root.
 * @returns {Promise<Map<string, string>>} resolved volume directory → nickname.
 */
async function volumeNicknames(root) {
  const volumesDir = await resolveDir(join(root, 'volumes'))
  if (volumesDir === undefined) return new Map()
  const nickByDir = new Map()
  for (const entry of await readdir(volumesDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const resolved = await resolveDir(join(volumesDir, entry.name))
    if (resolved !== undefined) nickByDir.set(resolved, entry.name)
  }
  return nickByDir
}

/**
 * Every granted directory, deduplicated by real path.
 *
 * The platform mounts the same directory twice (a direct path and a
 * `volumes/<alias>` link), so identity is the resolved path: without that a
 * tenant would see one storage space as two.
 * @param {string} root - real path of the granted root.
 * @returns {Promise<NasScan>}
 */
async function scanGranted(root, mountsOverride) {
  const mounts = mountsOverride ?? await mountTable()
  const nickByDir = await volumeNicknames(root)
  const { publics: publicAnchors, users: userAnchors } = await findAnchors(root)
  const seen = new Set()
  /** @type {NasScan['publics']} */
  const publics = []
  /** @type {NasScan['mine']} */
  const mine = []
  for (const anchor of publicAnchors) {
    const volDir = await resolveDir(join(root, anchor.space))
    const label = nickByDir.get(volDir ?? '') ?? anchor.space
    for (const path of await effectiveRoots(anchor.anchor, mounts)) {
      if (seen.has(path) || !insideRoot(root, path)) continue
      seen.add(path)
      publics.push({ space: anchor.space, label, path })
    }
  }
  for (const anchor of userAnchors) {
    const volDir = await resolveDir(join(root, anchor.space))
    const label = nickByDir.get(volDir ?? '') ?? anchor.space
    for (const path of await effectiveRoots(anchor.anchor, mounts)) {
      if (seen.has(path) || !insideRoot(root, path)) continue
      seen.add(path)
      mine.push({ owner: anchor.owner, space: anchor.space, label, path })
    }
  }
  const bySpace = (left, right) => left.space.localeCompare(right.space)
  publics.sort((left, right) => bySpace(left, right) || left.path.localeCompare(right.path))
  mine.sort((left, right) => bySpace(left, right) || left.path.localeCompare(right.path))
  // The share squashes ownership to one group (a Samba-style share runs as
  // `nobody` and shares directories group-writable, `2770 nobody:nogroup`).
  // A tenant uid is neither owner nor member, so those directories refuse it;
  // the tenant joins every group the granted tree uses. Root is never joined.
  const gids = new Set()
  for (const entry of [...publics, ...mine]) {
    try {
      const stats = await stat(entry.path)
      if (stats.gid !== 0) gids.add(stats.gid)
    } catch { /* the directory was dropped from the grant after the walk */ }
  }
  return { publics, mine, gids: [...gids].sort((left, right) => left - right) }
}

/**
 * Every granted directory, under the names the jail binds them at.
 *
 * Shared directories are named after the volume's nickname and the granted
 * directory (`vos_workspace-office`); a directory bound at its anchor keeps the
 * bare label. User data directories carry their owner (`vos_workspace-admin`).
 * The volume UUID only appears when the platform ships no nickname for it.
 * @param {NasScan} scan - every granted directory.
 * @returns {{ publics: { name: string, path: string }[], mine: { name: string, path: string }[] }}
 */
function nameBindings(scan) {
  const publicNames = uniqueNames(scan.publics.map((entry) => {
    const base = basename(entry.path)
    return base === 'public' || base === entry.label ? entry.label : `${entry.label}-${base}`
  }))
  const mineNames = uniqueNames(scan.mine.map(entry => `${entry.label}-${entry.owner}`))
  return {
    publics: scan.publics.map((entry, index) => ({ name: publicNames[index], path: entry.path })),
    mine: scan.mine.map((entry, index) => ({ name: mineNames[index], path: entry.path })),
  }
}

/**
 * Every granted directory.
 *
 * A grant that cannot be resolved, or that resolves outside the granted root, is
 * dropped: the launch proceeds with what is left instead of binding a path
 * nobody authorized.
 * @param {{ root: string, mounts?: Map<string, boolean> }} options - real path
 *   of the granted root and an optional mount table override for tests.
 * @returns {Promise<{ publics: { name: string, path: string }[], mine: { name: string, path: string }[], gids: number[] }>}
 */
export async function resolveNasRoots({ root, mounts }) {
  const now = Date.now()
  if (scanCache === undefined || scanCache.root !== root || now - scanCache.at > SCAN_TTL_MS) {
    scanCache = { root, at: now, scan: scanGranted(root, mounts) }
  }
  const scan = await scanCache.scan
  return { ...nameBindings(scan), gids: scan.gids }
}

/**
 * Drop the cached scan; a grant changed on the platform must be visible to the
 * next launch without waiting out the TTL.
 * @returns {void}
 */
export function forgetNasScan() {
  scanCache = undefined
}

/**
 * The bindings every tenant gets right now.
 *
 * @param {{ root: string, mounts?: Map<string, boolean> }} options - real path
 *   of the granted root and an optional mount table override for tests.
 * @returns {Promise<{ bindings: NasBinding[], gids: number[] }>} empty bindings
 *   when nothing is granted.
 */
async function tenantBindings({ root, mounts }) {
  const table = mounts ?? await mountTable()
  const { publics, mine, gids } = await resolveNasRoots({ root, mounts })
  if (publics.length === 0 && mine.length === 0) return { bindings: [], gids }
  /** @type {NasBinding[]} */
  const bindings = []
  for (const entry of publics) {
    bindings.push({ kind: 'public', name: entry.name, source: entry.path, writable: !onReadOnlyMount(entry.path, table) })
  }
  for (const entry of mine) {
    bindings.push({ kind: 'mine', name: entry.name, source: entry.path, writable: !onReadOnlyMount(entry.path, table) })
  }
  return { bindings, gids }
}

/**
 * Bindings, launch environment, and one-line summary for one tenant.
 *
 * Every granted directory is bound, named after its space (shared directories)
 * or its owner (user data directories), read-write exactly when the platform
 * mounted it read-write.
 * @param {{
 *   exposedRoot?: string,
 *   jailHome: string,
 *   mounts?: Map<string, boolean>,
 * }} options - granted root, the home as the jail sees it, and an optional
 *   mount table override for tests.
 * @returns {Promise<{ env: Record<string, string>, summary: string, bindings: NasBinding[] }>}
 */
export async function nasEnvironment({ exposedRoot, jailHome, mounts }) {
  const root = await resolveDir(exposedRoot ?? process.env.VH_NAS_ROOT ?? DEFAULT_EXPOSED_ROOT)
  if (root === undefined) return { env: {}, summary: '', bindings: [] }
  const { bindings, gids } = await tenantBindings({ root, mounts })
  if (bindings.length === 0) return { env: {}, summary: '', bindings: [] }
  const writableRoots = bindings
    .filter(binding => binding.writable)
    .map(binding => join(jailHome, 'nas', binding.kind, binding.name))
  const env = {
    VH_JAIL_NAS_ROOT: root,
    // The share groups the granted tree uses; vh-jail adds the tenant to each
    // so group-shared directories (2770 nobody:*) are reachable in the jail.
    ...gids.length > 0 ? { VH_JAIL_NAS_GIDS: gids.join(',') } : {},
    VH_JAIL_NAS_BINDS: bindings
      .map(binding => `${binding.kind}|${binding.name}|${binding.writable ? 'rw' : 'ro'}|${binding.source}`)
      .join('\n'),
    ...writableRoots.length > 0 ? { VH_WRITABLE_ROOTS: JSON.stringify(writableRoots) } : {},
  }
  const summary = `dirs=${String(bindings.length)} writable=${String(bindings.filter(binding => binding.writable).length)}`
  return { env, summary, bindings }
}

/**
 * Canonical identity of the binding set.
 *
 * Drift detection compares strings, so the resolver's order is normalized: two
 * passes over an unchanged grant must agree.
 * @param {NasBinding[]} bindings - the bindings.
 * @returns {string}
 */
function bindingsSignature(bindings) {
  return bindings
    .map(binding => `${binding.kind}|${binding.name}|${binding.writable ? 'rw' : 'ro'}|${binding.source}`)
    .sort()
    .join('\n')
}

/** Launch-time binding baselines, keyed by tenant subject. */
const launchBaselines = new Map()

/**
 * Record the bindings a launch gave one tenant.
 *
 * A launch always reflects the grant of its moment, so it starts level with the
 * reconciler; the baseline set here is what later drift is measured against.
 * @param {string} subject - the tenant's subject.
 * @param {NasBinding[]} bindings - what the launch bound.
 * @returns {void}
 */
export function rememberNasLaunch(subject, bindings) {
  launchBaselines.set(subject, bindingsSignature(bindings))
}

/**
 * Whether the current grant differs from what a tenant's launch bound.
 *
 * A grant arriving after the launch — the platform always authorizes after the
 * app is installed — cannot reach a running jail otherwise, so the reconciler
 * asks this per tenant and restarts the drifted ones. A tenant this process has
 * never launched (an adopted one) has no baseline to argue from: the current
 * grant becomes the baseline and the answer is no. Drift does not update the
 * baseline; the restart's own launch does, so a failed restart is retried on
 * the next pass.
 * @param {{
 *   subject: string,
 *   exposedRoot?: string,
 *   mounts?: Map<string, boolean>,
 * }} tenant - the tenant subject, an optional granted-root override and an
 *   optional mount table override for tests.
 * @returns {Promise<boolean>} true when a restart would give different bindings.
 */
export async function nasLaunchDrift({ subject, exposedRoot, mounts }) {
  const root = await resolveDir(exposedRoot ?? process.env.VH_NAS_ROOT ?? DEFAULT_EXPOSED_ROOT)
  if (root === undefined) return false
  const { bindings } = await tenantBindings({ root, mounts })
  const current = bindingsSignature(bindings)
  const baseline = launchBaselines.get(subject)
  if (baseline === undefined) {
    launchBaselines.set(subject, current)
    return false
  }
  return current !== baseline
}
