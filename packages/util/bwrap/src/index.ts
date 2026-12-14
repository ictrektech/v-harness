/**
 * Bubblewrap (`bwrap`) argument builders and stderr diagnostics for running a
 * command under one file-effect {@link SandboxPolicy}.
 *
 * @module @deepseek-ai/dsh-util-bwrap
 */

import { workspaceWritableRoots } from '@deepseek-ai/dsh-sandbox'
import type { RunnerFailureRule, SandboxPolicy } from '@deepseek-ai/dsh-sandbox'

/** The Bubblewrap executable, resolved through `PATH`. */
const BWRAP_PROGRAM = 'bwrap'

/**
 * Case-insensitive stderr substrings produced by a file effect that the
 * profile's read-only binds deny (the `EROFS` text).
 */
export const BWRAP_DENIAL_SIGNATURES: readonly string[] = ['read-only file system']

/**
 * Bubblewrap's fatal diagnostic prefix. The rule has no exit-code gate because
 * Bubblewrap does not reserve an exit status for its own failures.
 */
export const BWRAP_RUNNER_FAILURE_RULES: readonly RunnerFailureRule[] = [{ fatalSignatures: ['bwrap: '] }]

/**
 * Build the Bubblewrap profile arguments for one file-effect policy: a
 * read-only host root, a fresh `/dev`, and `/proc` from a private PID
 * namespace, with the sandbox ending when its parent exits. `workspace-write`
 * adds an ephemeral `/tmp` and a writable bind for each canonical
 * workspace-owned root.
 * @param policy - file-effect policy to express as Bubblewrap mounts.
 * @returns profile arguments before the trailing `--` separator and command argv.
 * @throws {SandboxInvalidRootError} A `workspace-write` extra root cannot be
 *   inspected, is not a directory, or uses a symlink.
 */
export function bwrapProfileArgs(policy: SandboxPolicy): string[] {
  const args = [
    '--ro-bind', '/', '/',
    '--unshare-pid',
    // The jail already unshares IPC; repeat it here so a deployment that runs
    // the sandbox outside the jail does not share one 0666 shm key space.
    '--unshare-ipc',
    '--proc', '/proc',
    '--die-with-parent',
  ]
  if (policy.tenantRoot !== undefined) {
    // Reuse the jail's private dev tree (own devpts, size-capped shm) instead
    // of letting bwrap mint a fresh one whose shm is an unbounded tmpfs.
    args.push('--dev-bind', '/dev', '/dev')
  } else {
    // Fresh devtree: outside the jail /dev carries the host's own devices,
    // and a read-only-root sandbox must not hand them out writable.
    args.push('--dev', '/dev')
  }
  const masks = tenantMaskRoots(policy)
  // Visibility first: an empty tmpfs over each foreign tree, then the tenant's
  // own root bound back in. The bind must follow the mask — bwrap applies
  // mounts in argument order, so binding first would be buried by the tmpfs.
  for (const mask of masks) args.push('--tmpfs', mask)
  if (policy.mode === 'workspace-write') {
    if (policy.tenantRoot !== undefined) {
      // Inside the jail: bind its private size-capped tmpfs back read-write,
      // so /tmp state survives across commands instead of dying with each
      // sandbox. Explicit rather than inherited: the writability of a submount
      // under a read-only root is a mount-semantics detail not worth betting on.
      args.push('--bind', '/tmp', '/tmp')
    } else {
      // Outside the jail: a fresh tmpfs, so a confined command can neither
      // read nor write the host's own /tmp contents.
      args.push('--tmpfs', '/tmp')
    }
  }
  // Widest bind first, then the narrower one: a later bind wins for its path.
  // Under read-only the account root comes back read-only; the mask removed
  // its write permission along with its visibility.
  if (masks.length > 0 && policy.tenantRoot !== undefined) {
    args.push(policy.mode === 'workspace-write' ? '--bind' : '--ro-bind', policy.tenantRoot, policy.tenantRoot)
  }
  if (policy.mode === 'workspace-write') {
    for (const root of workspaceWritableRoots(policy)) args.push('--bind', root, root)
  }
  return args
}

/**
 * Top-level trees that hold other accounts' content on a multi-account host.
 * A policy carrying `tenantRoot` replaces each of these with an empty tmpfs, so
 * a sibling home or the deployment state root does not merely lose its write
 * permission but stops existing in the confined view.
 */
const TENANT_MASK_ROOTS = ['/home', '/root', '/data', '/srv', '/mnt', '/media']

/** Whether `path` is `root` itself or lies beneath it. */
function isWithin(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`)
}

/**
 * The mask roots this policy can hide.
 *
 * A candidate that CONTAINS the tenant root (a sibling home inside `/home`) is
 * masked and the tenant root is bound back afterwards. A candidate inside the
 * tenant root is the tenant's own content and stays; a candidate equal to the
 * tenant root is the tenant itself and is never replaced.
 * @param policy - file-effect and visibility policy for one execution.
 * @returns the absolute roots to replace with an empty tmpfs, in argument order.
 */
export function tenantMaskRoots(policy: SandboxPolicy): string[] {
  const tenantRoot = policy.tenantRoot
  if (tenantRoot === undefined || tenantRoot === '/') return []
  return TENANT_MASK_ROOTS.filter((mask) => {
    if (mask === tenantRoot) return false
    // Inside the tenant's own tree: it is the tenant's content, not a sibling's.
    if (isWithin(mask, tenantRoot)) return false
    return true
  })
}

/**
 * Build the Bubblewrap runner invocation for one file-effect policy.
 * @param policy - file-effect policy to express as Bubblewrap mounts.
 * @returns the `bwrap` program and {@link bwrapProfileArgs}, before the
 *   trailing `--` separator and command argv.
 * @throws {SandboxInvalidRootError} A `workspace-write` extra root cannot be
 *   inspected, is not a directory, or uses a symlink.
 */
export function bwrapRunnerArgv(policy: SandboxPolicy): string[] {
  return [BWRAP_PROGRAM, ...bwrapProfileArgs(policy)]
}
