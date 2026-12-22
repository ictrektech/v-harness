import { describe, expect, it } from 'vitest'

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

interface GatewayOptions {
  loadHosts(): Promise<Host[]>
  credentials(host: Host): Promise<{ token: string; refreshToken?: string; expiresIn?: number }>
  transport(host: Host, route: string, init: TransportInit): Promise<Response>
  logger?: { warn(...args: unknown[]): void }
}

interface Gateway {
  forward(request: Request): Promise<Response> | undefined
}

interface GatewayModule {
  readonly isVosGatewayPath: (pathname: string) => boolean
  readonly createVosGateway: (options: GatewayOptions) => Gateway
}

const gatewayModule = await import(new URL('../vos/vivi-vos-gateway.mjs', import.meta.url).href) as GatewayModule
const { createVosGateway, isVosGatewayPath } = gatewayModule

const host: Host = { id: 'host-1', origin: 'https://vos.example', username: 'admin', password: 'cipher' }

function makeGateway(overrides: Partial<GatewayOptions> = {}) {
  let signedIn = false
  let csrf = 'csrf-1'
  let authCalls = 0
  let opsCreates = 0
  let presetCalls = 0
  let expireNext = false
  const calls: { method: string; route: string; headers: Record<string, string>; body?: string }[] = []
  const gateway = createVosGateway({
    loadHosts: async () => [host],
    credentials: async () => ({ token: 'platform-token', refreshToken: 'refresh-token', expiresIn: 3600 }),
    logger: { warn: () => {} },
    transport: async (_host, route, init) => {
      const method = init.method ?? 'GET'
      const headers = { ...(init.headers ?? {}) } as Record<string, string>
      const body = typeof init.body === 'string' ? init.body : undefined
      calls.push({ method, route, headers, ...(body === undefined ? {} : { body }) })
      if (route === '/app/com.ictrek.v-harness/__vh/session' && method === 'GET') {
        return Response.json(signedIn ? { authenticated: true } : { authenticated: false, csrf })
      }
      if (route === '/app/com.ictrek.v-harness/__vh/session' && method === 'POST') {
        if (headers['x-vh-csrf'] !== csrf) return Response.json({ authenticated: false }, { status: 403 })
        const parsed = JSON.parse(body ?? '{}') as { access_token?: string; refresh_token?: string; expires_in?: number }
        expect(parsed).toEqual({ access_token: 'platform-token', refresh_token: 'refresh-token', expires_in: 3600 })
        signedIn = true
        authCalls += 1
        csrf = `csrf-${String(authCalls + 1)}`
        return Response.json({ authenticated: true })
      }
      if (expireNext) {
        expireNext = false
        signedIn = false
        return Response.json({ error: 'unauthenticated' }, { status: 401 })
      }
      if (route.startsWith('/app/com.ictrek.v-harness/__vh/api/v1/sessions')) {
        expect(headers.authorization).toBe('Bearer platform-token')
        opsCreates += 1
        return Response.json({ sessionId: `gateway-session-${String(opsCreates)}` }, { status: 201 })
      }
      if (route.startsWith('/app/com.ictrek.v-harness/api/permissionPresets/set')) {
        presetCalls += 1
        const envelope = JSON.parse(body ?? '{}') as { method: string; payload: { args: { request: { sessionId: string; preset: string } } } }
        expect(envelope.method).toBe('permissionPresets/set')
        expect(envelope.payload.args.request.preset).toBe('vos-full-access')
        return Response.json({ type: 'server-response', result: { ok: true, value: { currentValue: 'vos-full-access' } } })
      }
      if (route === '/app/com.ictrek.v-harness/__vh/mcphub/services') {
        return new Response(JSON.stringify({ available: true, authorized: true, servers: [] }), {
          headers: { 'content-type': 'application/json', 'set-cookie': 'private=1' },
        })
      }
      if (route.startsWith('/app/com.ictrek.v-harness/__vh/vos-ops/containers')) {
        const url = new URL(route, host.origin)
        return Response.json({ containers: [], sessionId: url.searchParams.get('sessionId'), receivedOps: headers['x-vh-ops'] })
      }
      if (route.startsWith('/app/com.ictrek.v-harness/__vh/vos-ops/')) {
        const url = new URL(route, host.origin)
        return Response.json({ route: url.pathname, sessionId: url.searchParams.get('sessionId') })
      }
      return Response.json({ error: 'not found' }, { status: 404 })
    },
    ...overrides,
  })
  return {
    gateway,
    calls,
    count: () => ({ authCalls, opsCreates, presetCalls }),
    expireNext: () => { expireNext = true },
  }
}

describe('desktop VOS gateway proxy', () => {
  it('recognizes only gateway-owned routes', () => {
    expect(isVosGatewayPath('/__vh/mcphub/services')).toBe(true)
    expect(isVosGatewayPath('/__vh/office/list')).toBe(true)
    expect(isVosGatewayPath('/__vh/services')).toBe(true)
    expect(isVosGatewayPath('/__vh/vos-ops/inventory')).toBe(true)
    expect(isVosGatewayPath('/__vh/skills/toggles')).toBe(false)
    expect(isVosGatewayPath('/__vh/api-docs/zh')).toBe(false)
    expect(isVosGatewayPath('/assets/app.js')).toBe(false)
  })

  it('signs in with the platform token and forwards panel requests with their headers', async () => {
    const { gateway, calls, count } = makeGateway()
    const response = await gateway.forward(new Request('dsh-app://app/__vh/mcphub/services', {
      headers: { origin: 'dsh-app://app', cookie: 'untrusted=1', 'sec-fetch-site': 'cross-site' },
    }))
    expect(response?.status).toBe(200)
    expect(await response?.json()).toEqual({ available: true, authorized: true, servers: [] })
    expect(response?.headers.get('set-cookie')).toBeNull()
    expect(count()).toEqual({ authCalls: 1, opsCreates: 0, presetCalls: 0 })
    expect(calls.find(call => call.route.endsWith('/__vh/session') && call.method === 'POST')?.body).toContain('platform-token')
  })

  it('re-authenticates once when the gateway answers 401', async () => {
    const { gateway, count, expireNext } = makeGateway()
    await gateway.forward(new Request('dsh-app://app/__vh/mcphub/services'))
    await gateway.forward(new Request('dsh-app://app/__vh/mcphub/services'))
    expect(count().authCalls).toBe(1)
    expireNext()
    const response = await gateway.forward(new Request('dsh-app://app/__vh/mcphub/services'))
    expect(response?.status).toBe(200)
    expect(count().authCalls).toBe(2)
  })

  it('maps the desktop session to a vos-full-access gateway session for VOS operations', async () => {
    const { gateway, count } = makeGateway()
    const first = await gateway.forward(new Request('dsh-app://app/__vh/vos-ops/containers?sessionId=desktop-1', {
      headers: { 'x-vh-ops': '1' },
    }))
    expect(first?.status).toBe(200)
    expect(await first?.json()).toEqual({ containers: [], sessionId: 'gateway-session-1', receivedOps: '1' })
    const second = await gateway.forward(new Request('dsh-app://app/__vh/vos-ops/containers?sessionId=desktop-1', {
      headers: { 'x-vh-ops': '1' },
    }))
    expect(await second?.json()).toMatchObject({ sessionId: 'gateway-session-1' })
    expect(count()).toEqual({ authCalls: 1, opsCreates: 1, presetCalls: 1 })
  })

  it('translates plugin agent calls onto the mapped gateway session', async () => {
    const { gateway, count } = makeGateway()
    const response = await gateway.forward(new Request('dsh-app://app/__vh/vos-ops/agent/host-mode', {
      method: 'POST',
      headers: { 'x-vh-ops-session': 'desktop-1', 'x-vh-ops': '1', 'content-type': 'application/json' },
      body: '{}',
    }))
    expect(response?.status).toBe(200)
    expect(await response?.json()).toEqual({ route: '/app/com.ictrek.v-harness/__vh/vos-ops/host-mode', sessionId: 'gateway-session-1' })
    expect(count()).toEqual({ authCalls: 1, opsCreates: 1, presetCalls: 1 })
    await expect(gateway.forward(new Request('dsh-app://app/__vh/vos-ops/agent/host-mode'))).resolves.toMatchObject({ status: 403 })
  })

  it('answers unavailable states without a logged-in host and rejects foreign origins', async () => {
    const { gateway } = makeGateway({ loadHosts: async () => [] })
    const services = await gateway.forward(new Request('dsh-app://app/__vh/mcphub/services'))
    expect(await services?.json()).toEqual({ available: false, authorized: false, servers: [], routing: 'all' })
    const list = await gateway.forward(new Request('dsh-app://app/__vh/services'))
    expect(await list?.json()).toEqual({ services: [] })
    const office = await gateway.forward(new Request('dsh-app://app/__vh/office/list'))
    expect(office?.status).toBe(401)
    const foreign = await gateway.forward(new Request('dsh-app://app/__vh/mcphub/services', {
      headers: { origin: 'https://other.example' },
    }))
    expect(foreign?.status).toBe(403)
    expect(gateway.forward(new Request('dsh-app://app/__vh/skills/toggles'))).toBeUndefined()
  })

  it('reports gateway failures as a JSON 502 without leaking credentials', async () => {
    const { gateway } = makeGateway({
      transport: async () => { throw new Error('connection refused') },
    })
    const response = await gateway.forward(new Request('dsh-app://app/__vh/office/list'))
    expect(response?.status).toBe(502)
    expect(await response?.json()).toEqual({ error: 'vos-gateway-unavailable', message: 'connection refused' })
  })
})
