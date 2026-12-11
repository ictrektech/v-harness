/**
 * NAS directories one tenant may see, resolved from the platform's grants.
 *
 * The platform mounts every authorized directory under one root: each storage
 * space contributes `<space>/public` (the shared directory its users see) and
 * `<space>/users/<user>/data` (one directory per user). This container can see
 * the whole tree, so handing a tenant the root would hand it every other user's
 * private directory. The jail therefore binds, per tenant, the shared
 * directories read-only and only the tenant's own user directory read-write.
 *
 * @module v-harness/gateway/nas
 */

import { execFile } from 'node:child_process'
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
/** The write probe starts one process that answers immediately. */
const PROBE_TIMEOUT_MS = 5_000

/**
 * Result of one scan of the granted root.
 * @typedef {{
 *   publics: { space: string, path: string }[],
 *   mine: { owner: string, space: string, path: string }[],
 * }} NasScan
 */

/**
 * One directory the jail binds for this tenant.
 *
 * `kind` is `public` for a storage space's shared directory and `mine` for the
 * tenant's own user directory. `writable` reports what the mounted volume
 * allows, which is not the same as what the platform granted.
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
 * Read the mount points this process can see.
 *
 * `/proc/self/mountinfo` rather than `stat(2)`: the platform mounts granted
 * directories as bind mounts, which share their parent's device and which
 * `stat` cannot tell apart from an ordinary directory.
 * @returns {Promise<Set<string>>} mount points, with mountinfo's escapes decoded.
 */
async function mountPoints() {
  let raw
  try {
    raw = await readFile('/proc/self/mountinfo', 'utf8')
  } catch {
    return new Set()
  }
  const points = new Set()
  for (const line of raw.split('\n')) {
    const fields = line.split(' ')
    if (fields.length < 5) continue
    points.add(fields[4].replace(/\\([0-7]{3})/gu, (_match, octal) => String.fromCharCode(Number.parseInt(octal, 8))))
  }
  return points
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
 * Give each granted directory a unique target name, derived from its space.
 *
 * Two spaces may share a basename, and the target name is a path the agent keeps
 * across launches, so the numbering is positional and deterministic.
 * @param {string[]} spaces - space name per entry.
 * @returns {string[]} one unique name per entry.
 */
function uniqueNames(spaces) {
  const used = new Set()
  return spaces.map((space) => {
    const base = segmentName(space)
    let name = base
    for (let index = 2; used.has(name); index += 1) name = `${base}-${String(index)}`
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
 * @param {Set<string>} mounts - mount points visible in this namespace.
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
 * Every granted directory, deduplicated by real path.
 *
 * The platform mounts the same directory twice (a direct path and a
 * `volumes/<alias>` link), so identity is the resolved path: without that a
 * tenant would see one storage space as two.
 * @param {string} root - real path of the granted root.
 * @returns {Promise<NasScan>}
 */
async function scanGranted(root) {
  const mounts = await mountPoints()
  const { publics: publicAnchors, users: userAnchors } = await findAnchors(root)
  const seen = new Set()
  /** @type {NasScan['publics']} */
  const publics = []
  /** @type {NasScan['mine']} */
  const mine = []
  for (const anchor of publicAnchors) {
    for (const path of await effectiveRoots(anchor.anchor, mounts)) {
      if (seen.has(path) || !insideRoot(root, path)) continue
      seen.add(path)
      publics.push({ space: anchor.space, path })
    }
  }
  for (const anchor of userAnchors) {
    for (const path of await effectiveRoots(anchor.anchor, mounts)) {
      if (seen.has(path) || !insideRoot(root, path)) continue
      seen.add(path)
      mine.push({ owner: anchor.owner, space: anchor.space, path })
    }
  }
  const bySpace = (left, right) => left.space.localeCompare(right.space)
  publics.sort((left, right) => bySpace(left, right) || left.path.localeCompare(right.path))
  mine.sort((left, right) => bySpace(left, right) || left.path.localeCompare(right.path))
  return { publics, mine }
}

/**
 * The subset one tenant gets.
 *
 * A tenant whose username names a granted user directory gets exactly that one.
 * With a single user directory the username may not match the platform's
 * directory name (a device serving one account), so that entry is adopted; with
 * several and no match nothing is granted, because guessing would hand one user
 * another user's files.
 * @param {NasScan} scan - every granted directory.
 * @param {string} username - the tenant's VOS username.
 * @returns {{ publics: { name: string, path: string }[], mine: { name: string, path: string }[] }}
 */
function pickPerTenant(scan, username) {
  const publicNames = uniqueNames(scan.publics.map(entry => entry.space))
  const own = scan.mine.filter(entry => entry.owner === username)
  const chosen = own.length > 0 ? own : scan.mine.length === 1 ? scan.mine : []
  const mineNames = uniqueNames(chosen.map(entry => entry.space))
  return {
    publics: scan.publics.map((entry, index) => ({ name: publicNames[index], path: entry.path })),
    mine: chosen.map((entry, index) => ({ name: mineNames[index], path: entry.path })),
  }
}

/**
 * Every granted directory this tenant may see.
 *
 * A grant that cannot be resolved, or that resolves outside the granted root, is
 * dropped: the launch proceeds with what is left instead of binding a path
 * nobody authorized.
 * @param {{ root: string, username: string }} options - real path of the granted
 *   root and the tenant's VOS username, which names the `users/<user>` directory.
 * @returns {Promise<{ publics: { name: string, path: string }[], mine: { name: string, path: string }[] }>}
 */
export async function resolveNasRoots({ root, username }) {
  const now = Date.now()
  if (scanCache === undefined || scanCache.root !== root || now - scanCache.at > SCAN_TTL_MS) {
    scanCache = { root, at: now, scan: scanGranted(root) }
  }
  return pickPerTenant(await scanCache.scan, username)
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
 * Whether this tenant's uid may create files in one directory.
 *
 * The granted volume is mounted once for the whole container, so its owner and
 * mode decide whether a tenant uid can write. That answer is not derivable from
 * the tenant's own home, so it is asked of the kernel as that uid.
 * @param {number} uid - the tenant's uid.
 * @param {string} path - the granted directory.
 * @returns {Promise<boolean>}
 */
function writableAs(uid, path) {
  return new Promise((resolve) => {
    execFile('setpriv', [
      `--reuid=${String(uid)}`, `--regid=${String(uid)}`, '--clear-groups',
      '/usr/bin/test', '-w', path,
    ], { timeout: PROBE_TIMEOUT_MS }, (error) => resolve(error === null))
  })
}

/**
 * The bindings one tenant would get right now, each probed for writability.
 *
 * @param {{
 *   root: string,
 *   username: string,
 *   uid: number,
 *   probeWritable?: (uid: number, path: string) => Promise<boolean>,
 * }} options - real path of the granted root, tenant identity, and an optional
 *   write probe for tests.
 * @returns {Promise<NasBinding[]>} empty when the grant offers this tenant nothing.
 */
async function tenantBindings({ root, username, uid, probeWritable }) {
  const { publics, mine } = await resolveNasRoots({ root, username })
  if (publics.length === 0 && mine.length === 0) return []
  const probe = probeWritable ?? writableAs
  // A shared directory is writable only when the deployment says so: one tenant
  // must not be able to rewrite what every other tenant of that space reads.
  const publicWritable = /^(1|true|yes)$/iu.test(process.env.VH_NAS_PUBLIC_WRITABLE ?? '')
  /** @type {NasBinding[]} */
  const bindings = []
  for (const entry of publics) {
    bindings.push({
      kind: 'public',
      name: entry.name,
      source: entry.path,
      writable: publicWritable && await probe(uid, entry.path),
    })
  }
  for (const entry of mine) {
    bindings.push({ kind: 'mine', name: entry.name, source: entry.path, writable: await probe(uid, entry.path) })
  }
  return bindings
}

/**
 * Bindings, launch environment, and one-line summary for one tenant.
 *
 * The jail binds the shared directories read-only and the tenant's own
 * directory read-write when the volume allows it. A volume the tenant cannot
 * write degrades to read-only instead of failing the launch: a workspace that
 * opens is worth more than one that refuses, and the summary says which it got.
 * @param {{
 *   exposedRoot?: string,
 *   username: string,
 *   uid: number,
 *   jailHome: string,
 *   probeWritable?: (uid: number, path: string) => Promise<boolean>,
 * }} options - granted root, tenant identity, the home as the jail sees it, and
 *   an optional write probe for tests.
 * @returns {Promise<{ env: Record<string, string>, summary: string, bindings: NasBinding[] }>}
 */
export async function nasEnvironment({ exposedRoot, username, uid, jailHome, probeWritable }) {
  const root = await resolveDir(exposedRoot ?? process.env.VH_NAS_ROOT ?? DEFAULT_EXPOSED_ROOT)
  if (root === undefined) return { env: {}, summary: '', bindings: [] }
  const bindings = await tenantBindings({ root, username, uid, probeWritable })
  if (bindings.length === 0) return { env: {}, summary: '', bindings: [] }
  const writableRoots = bindings
    .filter(binding => binding.writable)
    .map(binding => join(jailHome, 'nas', binding.kind, binding.name))
  const env = {
    VH_JAIL_NAS_ROOT: root,
    VH_JAIL_NAS_BINDS: bindings
      .map(binding => `${binding.kind}|${binding.name}|${binding.writable ? 'rw' : 'ro'}|${binding.source}`)
      .join('\n'),
    ...writableRoots.length > 0 ? { VH_WRITABLE_ROOTS: JSON.stringify(writableRoots) } : {},
  }
  const summary = `public=${String(bindings.filter(binding => binding.kind === 'public').length)}`
    + ` mine=${String(bindings.filter(binding => binding.kind === 'mine').length)}`
    + ` writable=${String(bindings.filter(binding => binding.writable).length)}`
  return { env, summary, bindings }
}

/**
 * Canonical identity of one tenant's binding set.
 *
 * Drift detection compares strings, so the resolver's order is normalized: two
 * passes over an unchanged grant must agree.
 * @param {NasBinding[]} bindings - one tenant's bindings.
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
 * Whether a tenant's current grant differs from what its launch bound.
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
 *   username: string,
 *   uid: number,
 *   exposedRoot?: string,
 *   probeWritable?: (uid: number, path: string) => Promise<boolean>,
 * }} tenant - the tenant identity, an optional granted-root override and an
 *   optional write probe for tests.
 * @returns {Promise<boolean>} true when a restart would give different bindings.
 */
export async function nasLaunchDrift({ subject, username, uid, exposedRoot, probeWritable }) {
  const root = await resolveDir(exposedRoot ?? process.env.VH_NAS_ROOT ?? DEFAULT_EXPOSED_ROOT)
  if (root === undefined) return false
  const current = bindingsSignature(await tenantBindings({ root, username, uid, probeWritable }))
  const baseline = launchBaselines.get(subject)
  if (baseline === undefined) {
    launchBaselines.set(subject, current)
    return false
  }
  return current !== baseline
}
