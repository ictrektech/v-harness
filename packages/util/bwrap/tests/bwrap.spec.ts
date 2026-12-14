/**
 * Bubblewrap profile, runner argv, and diagnostic constants. The cases check
 * argument arrays only; `packages/sandbox/sandbox-local/tests/bwrap.e2e.ts`
 * runs the profile under a real `bwrap`.
 */

import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SandboxInvalidRootError } from '@deepseek-ai/dsh-sandbox'
import type { SandboxPolicy } from '@deepseek-ai/dsh-sandbox'
import {
  BWRAP_DENIAL_SIGNATURES,
  BWRAP_RUNNER_FAILURE_RULES,
  bwrapProfileArgs,
  bwrapRunnerArgv,
} from '@deepseek-ai/dsh-util-bwrap'

const RO: SandboxPolicy = { mode: 'read-only', workspaceRoot: '/ws' }
const WW: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: '/ws' }
const TENANT_RO: SandboxPolicy = { mode: 'read-only', workspaceRoot: '/home/alice/ws', tenantRoot: '/home/alice' }
const TENANT_WW: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: '/home/alice/ws', tenantRoot: '/home/alice' }

/** The read-only base every profile starts with; IPC is unshared again for deployments outside the jail. */
const BASE = ['--ro-bind', '/', '/', '--unshare-pid', '--unshare-ipc', '--proc', '/proc', '--die-with-parent', '--dev', '/dev']

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Create a temp directory removed after the test, returned as spelled by `mkdtemp`. */
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('bwrapProfileArgs', () => {
  it('read-only: whole tree read-only with fresh /dev and private PID-scoped /proc, no writable mounts', () => {
    expect(bwrapProfileArgs(RO)).toEqual(BASE)
  })

  it('read-only ignores explicit extra roots without inspecting them', () => {
    expect(bwrapProfileArgs({ ...RO, additionalWritableRoots: ['/absent-extra'] })).toEqual(BASE)
  })

  it('workspace-write adds an ephemeral /tmp and rebinds a missing workspace root as spelled', () => {
    expect(bwrapProfileArgs(WW)).toEqual([...BASE, '--tmpfs', '/tmp', '--bind', '/ws', '/ws'])
  })

  it('workspace-write binds the canonical workspace and each explicit extra root after the /tmp mount', () => {
    const ws = tempDir('dsh-bwrap-ws-')
    const extra = realpathSync.native(tempDir('dsh-bwrap-extra-'))
    const realWs = realpathSync.native(ws)
    expect(bwrapProfileArgs({ mode: 'workspace-write', workspaceRoot: ws, additionalWritableRoots: [extra] })).toEqual([
      ...BASE, '--tmpfs', '/tmp', '--bind', realWs, realWs, '--bind', extra, extra,
    ])
  })

  it('workspace-write binds a workspace under the temp directory once, even when it is also an extra root', () => {
    const ws = realpathSync.native(tempDir('dsh-bwrap-temp-ws-'))
    expect(bwrapProfileArgs({ mode: 'workspace-write', workspaceRoot: ws, additionalWritableRoots: [ws] })).toEqual([
      ...BASE, '--tmpfs', '/tmp', '--bind', ws, ws,
    ])
  })

  it('workspace-write rejects an extra root that is not a directory', () => {
    const file = join(tempDir('dsh-bwrap-file-'), 'file.txt')
    writeFileSync(file, 'file')
    expect(() => bwrapProfileArgs({ ...WW, additionalWritableRoots: [file] })).toThrow(SandboxInvalidRootError)
  })

  it('tenant root: every sibling tree becomes empty and the account root is bound back', () => {
    expect(bwrapProfileArgs(TENANT_WW)).toEqual([
      '--ro-bind', '/', '/', '--unshare-pid', '--unshare-ipc',
      '--proc', '/proc', '--die-with-parent',
      // Reuse the jail's private dev tree, shm included.
      '--dev-bind', '/dev', '/dev',
      '--tmpfs', '/home', '--tmpfs', '/root', '--tmpfs', '/data', '--tmpfs', '/srv', '--tmpfs', '/mnt', '--tmpfs', '/media',
      // Inside the jail /tmp is its private size-capped tmpfs: bound back
      // read-write so state survives across commands.
      '--bind', '/tmp', '/tmp',
      '--bind', '/home/alice', '/home/alice',
      '--bind', '/home/alice/ws', '/home/alice/ws',
    ])
  })

  it('read-only with a tenant root: the account root comes back read-only, never writable', () => {
    expect(bwrapProfileArgs(TENANT_RO)).toEqual([
      '--ro-bind', '/', '/', '--unshare-pid', '--unshare-ipc',
      '--proc', '/proc', '--die-with-parent',
      '--dev-bind', '/dev', '/dev',
      '--tmpfs', '/home', '--tmpfs', '/root', '--tmpfs', '/data', '--tmpfs', '/srv', '--tmpfs', '/mnt', '--tmpfs', '/media',
      '--ro-bind', '/home/alice', '/home/alice',
    ])
  })
})

describe('bwrapRunnerArgv', () => {
  it.each([RO, WW])('prefixes the $mode profile with the bwrap program', (policy) => {
    expect(bwrapRunnerArgv(policy)).toEqual(['bwrap', ...bwrapProfileArgs(policy)])
  })
})

describe('diagnostic constants', () => {
  it('names the EROFS text of a write denied by the read-only binds', () => {
    expect(BWRAP_DENIAL_SIGNATURES).toEqual(['read-only file system'])
  })

  it('identifies a bwrap failure by its fatal prefix on any nonzero exit', () => {
    expect(BWRAP_RUNNER_FAILURE_RULES).toEqual([{ fatalSignatures: ['bwrap: '] }])
  })
})
