import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

interface Host {
  readonly id: string
  readonly name: string
  readonly origin: string
  readonly username: string
  readonly password: string
}

interface StoreState {
  sessions: Record<string, string>
  lastSelected: string | null
}

interface SelectionStore {
  loadState(): Promise<StoreState>
  get(sessionId: string): Promise<string | null>
  set(sessionId: string, hostId: string | null, hosts: readonly Host[]): Promise<string | null>
}

interface SessionHostModule {
  readonly VosSessionHostUnavailableError: new (message: string) => Error & { code: string }
  readonly createSessionHostStore: (filePath: string) => SelectionStore
  readonly fallbackVosHost: (hosts: readonly Host[]) => Host | undefined
  readonly hostOptionsOf: (hosts: readonly Host[], lastSelected?: string | null) => { activeId: string | null; hosts: readonly object[] }
  readonly isSessionId: (value: unknown) => boolean
  readonly selectVosHost: (
    hosts: readonly Host[],
    selection: Record<string, string>,
    sessionId: string | undefined,
    lastSelected?: string | null,
  ) => Host | undefined
  readonly sessionIdOf: (value: unknown) => string | undefined
}

const moduleUrl = new URL('../vos/vivi-vos-session-hosts.mjs', import.meta.url)
const {
  createSessionHostStore, fallbackVosHost, hostOptionsOf, isSessionId, selectVosHost, sessionIdOf,
  VosSessionHostUnavailableError,
} = await import(moduleUrl.href) as SessionHostModule

const hostA: Host = { id: 'host-a', name: 'Office', origin: 'https://a.example', username: 'alice', password: 'cipher' }
const hostB: Host = { id: 'host-b', name: 'Lab', origin: 'https://b.example', username: 'bob', password: 'cipher' }
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function store() {
  const dir = mkdtempSync(join(tmpdir(), 'vos-session-hosts-'))
  dirs.push(dir)
  const file = join(dir, 'vivi-vos-session-hosts.json')
  return { file, store: createSessionHostStore(file) }
}

describe('per-session VOS host selection', () => {
  it('validates Session ids and header/query values', () => {
    expect(isSessionId('session-1234_abcd')).toBe(true)
    expect(isSessionId('')).toBe(false)
    expect(isSessionId('a/b')).toBe(false)
    expect(sessionIdOf(['session-1', 'ignored'])).toBe('session-1')
    expect(sessionIdOf('bad/../id')).toBeUndefined()
    expect(sessionIdOf(undefined)).toBeUndefined()
  })

  it('resolves the selected host, inheriting the last selection, then the last signed-in host', () => {
    expect(fallbackVosHost([hostA, hostB])?.id).toBe('host-b')
    expect(selectVosHost([hostA, hostB], {}, 'session-1')?.id).toBe('host-b')
    expect(selectVosHost([hostA, hostB], { 'session-1': 'host-a' }, 'session-1')?.id).toBe('host-a')
    expect(selectVosHost([hostA, hostB], { 'session-1': 'host-a' }, 'session-2')?.id).toBe('host-b')
    expect(selectVosHost([hostA, hostB], { 'session-1': 'host-a' }, undefined)?.id).toBe('host-b')
    expect(selectVosHost([hostA, hostB], {}, 'session-2', 'host-a')?.id).toBe('host-a')
    expect(selectVosHost([hostA, hostB], {}, undefined, 'host-a')?.id).toBe('host-a')
    expect(selectVosHost([hostA, hostB], { 'session-1': 'host-a' }, 'session-1', 'host-b')?.id).toBe('host-a')
  })

  it('ignores a removed or unsigned last selected host', () => {
    const unsigned: Host = { id: 'host-u', name: 'Unsigned', origin: 'https://u.example', username: 'u', password: '' }
    expect(selectVosHost([hostA, hostB], {}, 'session-2', 'gone')?.id).toBe('host-b')
    expect(selectVosHost([hostA, unsigned], {}, 'session-2', 'host-u')?.id).toBe('host-a')
    expect(hostOptionsOf([hostA, unsigned], 'host-u').activeId).toBe('host-a')
  })

  it('reports a removed or unsigned selected host', () => {
    expect(() => selectVosHost([hostA, hostB], { 'session-1': 'gone' }, 'session-1'))
      .toThrow(VosSessionHostUnavailableError)
    const unsigned: Host = { id: 'host-u', name: 'Unsigned', origin: 'https://u.example', username: 'u', password: '' }
    expect(() => selectVosHost([unsigned], { 'session-1': 'host-u' }, 'session-1'))
      .toThrow(/no saved VOS sign-in/u)
  })

  it('stores selections atomically per Session, records the last selection, and supports clearing', async () => {
    const { file, store: selection } = store()
    await selection.set('session-1', 'host-a', [hostA, hostB])
    await selection.set('session-2', 'host-b', [hostA, hostB])
    expect(await selection.get('session-1')).toBe('host-a')
    expect(await selection.get('session-2')).toBe('host-b')
    expect(await selection.get('session-3')).toBeNull()
    expect(await selection.loadState()).toEqual({
      sessions: { 'session-1': 'host-a', 'session-2': 'host-b' },
      lastSelected: 'host-b',
    })
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('"version": 1')
    expect(text).toContain('"lastSelected": "host-b"')
    expect(text).toContain('"session-1": "host-a"')
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)

    await selection.set('session-1', null, [hostA, hostB])
    expect(await selection.get('session-1')).toBeNull()
    expect(await selection.get('session-2')).toBe('host-b')
    expect((await selection.loadState()).lastSelected).toBe('host-b')
  })

  it('rejects an unknown host or an invalid Session id without writing', async () => {
    const { file, store: selection } = store()
    await expect(selection.set('session-1', 'missing', [hostA])).rejects.toThrow(/not configured/u)
    await expect(selection.set('bad/id', 'host-a', [hostA])).rejects.toThrow(/Invalid session id/u)
    await expect(selection.set('session-1', 'bad/id', [hostA])).rejects.toThrow(/Invalid VOS host id/u)
    expect(() => readFileSync(file, 'utf8')).toThrow()
  })

  it('tolerates a malformed selection file and reads legacy flat maps', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vos-session-hosts-bad-'))
    dirs.push(dir)
    const badFile = join(dir, 'vivi-vos-session-hosts.json')
    const bad = createSessionHostStore(badFile)
    const fs = await import('node:fs/promises')
    await fs.writeFile(badFile, '{"session-1":"host-a","bad/id":"nope","session-2":5}', { mode: 0o600 })
    expect(await bad.get('session-1')).toBe('host-a')
    expect(await bad.get('bad/id')).toBeNull()
    expect(await bad.get('session-2')).toBeNull()
    expect(await bad.get('anything')).toBeNull()
    expect(await bad.loadState()).toEqual({ sessions: { 'session-1': 'host-a' }, lastSelected: null })

    await fs.writeFile(badFile, '{"version":1,"lastSelected":"bad/id","sessions":{"session-1":"host-a","session-2":5}}', { mode: 0o600 })
    expect(await bad.loadState()).toEqual({ sessions: { 'session-1': 'host-a' }, lastSelected: null })
  })

  it('offers sanitized hosts and the inherited or fallback id', () => {
    expect(hostOptionsOf([hostA, hostB])).toEqual({
      activeId: 'host-b',
      hosts: [
        { id: 'host-a', name: 'Office', origin: 'https://a.example', username: 'alice' },
        { id: 'host-b', name: 'Lab', origin: 'https://b.example', username: 'bob' },
      ],
    })
    expect(hostOptionsOf([hostA, hostB], 'host-a').activeId).toBe('host-a')
    expect(hostOptionsOf([hostA, hostB], 'gone').activeId).toBe('host-b')
  })
})
