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
  hostForSession?: (sessionId: string | undefined) => Promise<Host | undefined>
  refreshCredentials?: (host: Host) => Promise<{ token: string; refreshToken?: string; expiresIn?: number }>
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

interface SessionHostModule {
  readonly VosSessionHostUnavailableError: new (message: string) => Error
}

const { VosSessionHostUnavailableError } = await import(new URL('../vos/vivi-vos-session-hosts.mjs', import.meta.url).href) as SessionHostModule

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


describe('per-session VOS host routing', () => {
  it('routes gateway requests to the host selected for the calling Session and strips the routing query', async () => {
    const calls: { host: string; route: string; auth: string | undefined }[] = []
    const gateway = createVosGateway({
      loadHosts: async () => [host, { ...host, id: 'host-2', origin: 'https://two.example', username: 'bob' }],
      credentials: async selected => ({ token: `token-${selected.id}` }),
      transport: async (selected, route, init) => {
        calls.push({ host: selected.id, route, auth: init.headers?.authorization })
        if (route.endsWith('/__vh/session') && (init.method ?? 'GET') === 'GET') return Response.json({ authenticated: true })
        if (route.startsWith('/app/com.ictrek.v-harness/__vh/office/list')) {
          return Response.json({ host: selected.id, route })
        }
        return Response.json({ error: 'not found' }, { status: 404 })
      },
      hostForSession: async (sessionId) => {
        if (sessionId === 'session-a') return host
        if (sessionId === 'session-b') return { ...host, id: 'host-2', origin: 'https://two.example', username: 'bob' }
        return undefined
      },
      logger: { warn: () => {} },
    })
    const response = await gateway.forward(new Request('dsh-app://app/__vh/office/list?sessionId=session-a&extra=1', {
      headers: { origin: 'dsh-app://app', 'x-dsh-session-id': 'session-a' },
    }))
    expect(response?.status).toBe(200)
    expect(await response?.json()).toEqual({
      host: 'host-1', route: '/app/com.ictrek.v-harness/__vh/office/list?extra=1',
    })
    const second = await gateway.forward(new Request('dsh-app://app/__vh/office/list', {
      headers: { 'x-dsh-session-id': 'session-b' },
    }))
    expect(await second?.json()).toEqual({
      host: 'host-2', route: '/app/com.ictrek.v-harness/__vh/office/list',
    })
    expect(calls.filter(call => call.host === 'host-2' && call.route.endsWith('/__vh/session')).length).toBe(1)
  })

  it('answers a Session bound to a removed host without falling back to another host', async () => {
    const calls: string[] = []
    const unavailable = createVosGateway({
      loadHosts: async () => [host],
      credentials: async () => ({ token: 'platform-token' }),
      transport: async (selected, route) => {
        calls.push(`${selected.id}:${route}`)
        return Response.json({ ok: true })
      },
      hostForSession: async () => { throw new VosSessionHostUnavailableError('selected host removed') },
      logger: { warn: () => {} },
    })
    const response = await unavailable.forward(new Request('dsh-app://app/__vh/services', {
      headers: { 'x-dsh-session-id': 'session-1' },
    }))
    expect(response?.status).toBe(409)
    expect(await response?.json()).toEqual({ error: 'vos-host-unavailable', message: 'selected host removed' })
    expect(calls).toEqual([])
  })

  it('re-creates a stale VOS operations session mapping once after a refusal', async () => {
    let creates = 0
    let opsCalls = 0
    const gateway = createVosGateway({
      loadHosts: async () => [host],
      credentials: async () => ({ token: 'platform-token' }),
      transport: async (_selected, route, init) => {
        if (route === '/app/com.ictrek.v-harness/__vh/session') {
          if ((init.method ?? 'GET') === 'GET') return Response.json({ authenticated: false, csrf: 'csrf-token' })
          return Response.json({ authenticated: true })
        }
        if (route === '/app/com.ictrek.v-harness/__vh/api/v1/sessions') {
          creates += 1
          return Response.json({ sessionId: `gateway-${String(creates)}` }, { status: 201 })
        }
        if (route === '/app/com.ictrek.v-harness/api/permissionPresets/set') {
          return Response.json({ type: 'server-response', result: { ok: true, value: { currentValue: 'vos-full-access' } } })
        }
        if (route.startsWith('/app/com.ictrek.v-harness/__vh/vos-ops/containers')) {
          opsCalls += 1
          const mapped = new URL(route, 'https://vos.example').searchParams.get('sessionId')
          if (mapped === 'gateway-1') return Response.json({ error: 'session-expired' }, { status: 403 })
          return Response.json({ containers: [], mapped })
        }
        return Response.json({ error: 'not found' }, { status: 404 })
      },
      logger: { warn: () => {} },
    })
    const response = await gateway.forward(new Request('dsh-app://app/__vh/vos-ops/containers?sessionId=desktop-1', {
      headers: { 'x-vh-ops': '1' },
    }))
    expect(response?.status).toBe(200)
    expect(await response?.json()).toEqual({ containers: [], mapped: 'gateway-2' })
    expect(creates).toBe(2)
    expect(opsCalls).toBe(2)
  })

  it('refreshes cached platform credentials once when the gateway rejects the sign-in with 401', async () => {
    let signIns = 0
    let refreshes = 0
    const gateway = createVosGateway({
      loadHosts: async () => [host],
      credentials: async () => ({ token: signIns === 1 ? 'stale-token' : 'fresh-token' }),
      refreshCredentials: async () => { refreshes += 1; return { token: 'fresh-token' } },
      transport: async (_selected, route, init) => {
        if (route === '/app/com.ictrek.v-harness/__vh/session') {
          if ((init.method ?? 'GET') === 'GET') return Response.json({ authenticated: false, csrf: 'csrf-token' })
          signIns += 1
          return Response.json({ authenticated: true })
        }
        if (route.startsWith('/app/com.ictrek.v-harness/__vh/office/list')) {
          return signIns >= 2 ? Response.json({ ok: true }) : Response.json({ error: 'unauthenticated' }, { status: 401 })
        }
        return Response.json({ error: 'not found' }, { status: 404 })
      },
      logger: { warn: () => {} },
    })
    const response = await gateway.forward(new Request('dsh-app://app/__vh/office/list', {
      headers: { 'x-dsh-session-id': 'session-1' },
    }))
    expect(response?.status).toBe(200)
    expect(refreshes).toBeGreaterThanOrEqual(1)
  })
})
