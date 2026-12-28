import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

interface Host {
  readonly id: string
  readonly origin: string
  readonly username: string
  readonly password: string
}

interface TransportInit {
  readonly method?: string
  readonly headers?: Record<string, string>
  readonly body?: unknown
  readonly signal?: AbortSignal
}

interface Gateway {
  forward(request: Request): Promise<Response> | undefined
}

interface CapabilityModule {
  readonly DESKTOP_CAPABILITIES: readonly string[]
  readonly ensureCapabilityContract: (home?: string, capabilities?: readonly string[]) =>
  { key: string; capabilities: string[]; path: string }
  readonly capabilityContractPath: (home?: string) => string
  readonly capabilityPipeSuffix: (home?: string) => string
  readonly startVosCapabilityGateway: (options: {
    loadHosts(): Promise<Host[]>
    credentials(host: Host): Promise<{ token: string }>
    transport(host: Host, route: string, init?: TransportInit): Promise<Response>
    gateway: Gateway
    hostForSession?: (sessionId: string | undefined) => Promise<Host | undefined>
    home?: string
    logger?: { warn(...args: unknown[]): void }
  }) => Promise<{ port: number; key: string; close(): void }>
}

interface StartedGateway {
  readonly capabilities: CapabilityModule
  readonly home: string
  readonly gateway: { port: number; key: string; close(): void }
}

interface SessionHostModule {
  readonly VosSessionHostUnavailableError: new (message: string) => Error
}

const { VosSessionHostUnavailableError } = await import(new URL('../vos/vivi-vos-session-hosts.mjs', import.meta.url).href) as SessionHostModule

const homes: string[] = []
const gateways: { close(): void }[] = []

afterEach(() => {
  for (const gateway of gateways.splice(0)) gateway.close()
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

async function loadModule(): Promise<CapabilityModule> {
  const url = new URL('../vos/vivi-vos-capabilities.mjs', import.meta.url)
  const capabilities = await import(url.href) as CapabilityModule
  return capabilities
}

const host: Host = { id: 'host-1', origin: 'https://vos.example', username: 'admin', password: 'cipher' }

function start(options: Partial<Parameters<CapabilityModule['startVosCapabilityGateway']>[0]> = {}): Promise<StartedGateway> {
  const home = mkdtempSync(join(tmpdir(), 'vos-capabilities-'))
  homes.push(home)
  return loadModule().then(async (capabilities) => {
    const gateway = await capabilities.startVosCapabilityGateway({
      loadHosts: async () => [host],
      credentials: async () => ({ token: 'platform-token' }),
      transport: async () => Response.json({ ok: true }),
      gateway: { forward: async () => Response.json({ ops: true }) },
      home,
      logger: { warn: () => {} },
      ...options,
    })
    gateways.push(gateway)
    return { capabilities, home, gateway }
  })
}

async function call(port: number, path: string, init: RequestInit & { key?: string } = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.key !== undefined) headers.set('x-vh-capability-key', init.key)
  return await fetch(`http://127.0.0.1:${String(port)}${path}`, { ...init, headers })
}

describe('desktop capability gateway', () => {
  it('writes one stable contract beside the capability sockets', async () => {
    const { capabilities, home } = await start()
    const first = capabilities.ensureCapabilityContract(home)
    expect(first.key).toMatch(/^[0-9a-f]{64}$/u)
    expect(first.capabilities).toEqual(capabilities.DESKTOP_CAPABILITIES)
    const second = capabilities.ensureCapabilityContract(home)
    expect(second.key).toBe(first.key)
    const written = JSON.parse(readFileSync(capabilities.capabilityContractPath(home), 'utf8')) as { version: number; key: string }
    expect(written).toMatchObject({ version: 1, key: first.key })
  })

  it('forwards egress calls to the capability ingress with the platform session', async () => {
    const seen: { route: string; headers: Record<string, string> }[] = []
    const { gateway } = await start({
      transport: async (host, route, init) => {
        seen.push({ route, headers: { ...init?.headers } })
        return Response.json({ me: host.id })
      },
    })
    const response = await call(gateway.port, '/__vh/egress/voffice/api/v1/me', { key: gateway.key })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ me: 'host-1' })
    expect(seen[0]?.route).toBe('/api/com.ictrek.v-office/api/v1/me')
    expect(seen[0]?.headers.authorization).toBe('Bearer platform-token')
    expect(seen[0]?.headers['x-forwarded-host']).toBe('vos.example')
    expect(seen[0]?.headers['x-forwarded-proto']).toBe('https')
  })

  it('refuses foreign keys, unknown capabilities, and requests without a host', async () => {
    const { gateway } = await start()
    expect((await call(gateway.port, '/__vh/egress/voffice/api/v1/me', { key: 'f'.repeat(64) })).status).toBe(401)
    expect((await call(gateway.port, '/__vh/egress/nowhere/x', { key: gateway.key })).status).toBe(404)
    const { gateway: noHost } = await start({ loadHosts: async () => [] })
    expect((await call(noHost.port, '/__vh/egress/voffice/api/v1/me', { key: noHost.key })).status).toBe(401)
  })

  it('answers the office origin route with the VOS portal origin', async () => {
    const { gateway } = await start()
    const response = await call(gateway.port, '/__vh/egress/voffice/__vh/origin', { key: gateway.key })
    expect(await response.json()).toEqual({ origin: host.origin })
  })

  it('translates plugin agent calls onto the gateway session mapping', async () => {
    const forwarded: { url: string; headers: Record<string, string | null> }[] = []
    const { gateway } = await start({
      gateway: {
        forward: async (request) => {
          forwarded.push({ url: request.url, headers: { origin: request.headers.get('origin'), session: request.headers.get('x-vh-ops-session') } })
          return Response.json({ ops: true })
        },
      },
    })
    const response = await call(gateway.port, '/__vh/vos-ops/agent/host-mode', {
      key: gateway.key,
      headers: { 'x-vh-ops-session': 'desktop-1' },
    })
    expect(response.status).toBe(200)
    expect(forwarded[0]?.url).toBe('dsh-app://app/__vh/vos-ops/host-mode?sessionId=desktop-1')
    expect(forwarded[0]?.headers.origin).toBe('dsh-app://app')
    expect(forwarded[0]?.headers.session).toBeNull()
    expect((await call(gateway.port, '/__vh/vos-ops/agent/host-mode', { key: gateway.key })).status).toBe(403)
  })


  it('routes per-session egress requests to the selected host and reports a removed selection', async () => {
    const hostB: Host = { id: 'host-2', origin: 'https://two.example', username: 'bob', password: 'cipher' }
    const seen: { host: string; route: string }[] = []
    const { gateway } = await start({
      loadHosts: async () => [host, hostB],
      hostForSession: async sessionId => sessionId === 'session-b' ? hostB : host,
      transport: async (selected, route) => {
        seen.push({ host: selected.id, route })
        return Response.json({ host: selected.id })
      },
    })
    const routed = await call(gateway.port, '/__vh/egress/voffice/api/v1/me', {
      key: gateway.key, headers: { 'x-dsh-session-id': 'session-b' },
    })
    expect(await routed.json()).toEqual({ host: 'host-2' })
    const origin = await call(gateway.port, '/__vh/egress/voffice/__vh/origin', {
      key: gateway.key, headers: { 'x-dsh-session-id': 'session-b' },
    })
    expect(await origin.json()).toEqual({ origin: 'https://two.example' })
    expect(seen[0]).toEqual({ host: 'host-2', route: '/api/com.ictrek.v-office/api/v1/me' })

    const removed = await start({
      loadHosts: async () => [host],
      hostForSession: async () => { throw new VosSessionHostUnavailableError('selected host removed') },
    })
    const refused = await call(removed.gateway.port, '/__vh/egress/voffice/api/v1/me', {
      key: removed.gateway.key, headers: { 'x-dsh-session-id': 'session-1' },
    })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: 'vos-host-unavailable', message: 'selected host removed' })
  })
})
