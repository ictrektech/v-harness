import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'

interface BridgeRequest {
  readonly method?: string
  readonly body?: string | Uint8Array
  readonly headers?: Record<string, string>
  readonly signal?: AbortSignal
}

interface BridgeOptions {
  hosts(): Promise<Record<string, unknown>[]>
  request(host: Record<string, unknown>, route: string, init?: BridgeRequest): Promise<Response>
  hostForSession?(sessionId: string | undefined): Promise<Record<string, unknown> | undefined>
}
interface Bridge {
  origin: string
  key: string
  invalidateModels(): void
  close(): void
}

async function loadBridge(): Promise<(options: BridgeOptions) => Promise<Bridge>> {
  const moduleUrl = new URL('../vos/vivi-vos-asr.mjs', import.meta.url)
  const module = await import(moduleUrl.href) as { startVosAsrBridge(options: BridgeOptions): Promise<Bridge> }
  return options => module.startVosAsrBridge(options)
}

interface SessionHostModule {
  readonly VosSessionHostUnavailableError: new (message: string) => Error
}

const { VosSessionHostUnavailableError } = await import(new URL('../vos/vivi-vos-session-hosts.mjs', import.meta.url).href) as SessionHostModule

const hostA = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'Office', username: 'alice',
  origin: 'https://office.example.test:1180', password: 'cipher',
}

const schedulerPrefix = '/api/com.ictrek.v-scheduler'

it('serves DSH scheduler and V-Voice routes from the desktop loopback bridge', async () => {
  const start = await loadBridge()
  const calls: { host: string; route: string; model?: string; session?: string | undefined }[] = []
  const mcpCalls: {
    host: string
    route: string
    method?: string | undefined
    contentType?: string | null | undefined
    session?: string | null | undefined
  }[] = []
  const bridge = await start({
    hosts: async () => [hostA],
    request: async (host, route, init) => {
      if (route === schedulerPrefix + '/api/v1/models') {
        return Response.json({ models: [
          { id: 'auto', qualified: 'auto', kind: 'chat', endpoints: ['chat/completions'] },
          { id: 'vision', qualified: 'vision', name: 'Vision', kind: 'chat', endpoints: ['chat/completions'], capabilities: ['vision'] },
          { id: 'claude', qualified: 'claude', kind: 'chat', endpoints: ['messages'] },
          { id: 'gpt', qualified: 'gpt', kind: 'chat', endpoints: ['responses'] },
          { id: 'voice', qualified: 'app-v-voice/sensevoice', name: 'SenseVoice', upstream_id: 'app-v-voice', endpoints: ['audio/transcriptions'] },
          { id: 'embed', kind: 'embedding' },
        ] })
      }
      if (route === schedulerPrefix + '/api/v1/voice/compute/placements') return Response.json({ items: [] })
      if (route === schedulerPrefix + '/api/v1/voice/compute/transcriptions') {
        return Response.json({ deployment_id: 'd'.repeat(32), executor_id: 'e', node_id: 'n', transcription: { text: 'compute' } })
      }
      if (route === schedulerPrefix + '/v1/audio/transcriptions') return Response.json({ text: 'voice' })
      if (route.startsWith('/app/com.ictrek.mcphub/')) {
        mcpCalls.push({
          host: String(host.id), route, method: init?.method,
          contentType: init?.headers?.['content-type'] ?? null, session: init?.headers?.['mcp-session-id'] ?? null,
        })
        return new Response('event: message\ndata: {"result":{}}\n\n', {
          headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'server-session' },
        })
      }
      if (['/v1/chat/completions', '/v1/responses', '/v1/messages'].some(path => route === schedulerPrefix + path)) {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { model: string }
        calls.push({ host: String(host.id), route, model: body.model, session: init?.headers?.['x-vscheduler-session-id'] })
        return Response.json({ choices: [{ message: { content: 'hello' } }] })
      }
      return new Response('not found', { status: 404 })
    },
  })
  try {
    const unauthorized = await fetch(bridge.origin + '/v1/models')
    expect(unauthorized.status).toBe(401)
    const headers = { authorization: 'Bearer ' + bridge.key }
    const catalog = await (await fetch(bridge.origin + '/v1/models', { headers })).json() as {
      data: { id: string; api: string; input: string[] }[]
    }
    expect(catalog.data.map(row => row.id)).toEqual([
      `${hostA.id}:auto`, `${hostA.id}:vision`, `${hostA.id}:claude`, `${hostA.id}:gpt`,
    ])
    expect(catalog.data[0]).toMatchObject({ api: 'openai-completions', input: ['text'] })
    expect(catalog.data[1]).toMatchObject({ input: ['text', 'image'] })
    expect(catalog.data[2]).toMatchObject({ api: 'anthropic-messages' })
    expect(catalog.data[3]).toMatchObject({ api: 'openai-responses' })

    const chat = await fetch(bridge.origin + '/v1/chat/completions', {
      method: 'POST', headers: { ...headers, 'x-session-id': 'session-1' },
      body: JSON.stringify({ model: `${hostA.id}:auto`, messages: [] }),
    })
    expect(chat.status).toBe(200)
    const expectedSession = createHash('sha256').update(JSON.stringify([hostA.id, 'session-1'])).digest('hex')
    expect(calls[0]).toMatchObject({
      host: hostA.id, route: schedulerPrefix + '/v1/chat/completions', model: 'auto', session: expectedSession,
    })
    for (const path of ['/v1/responses', '/v1/messages']) {
      const response = await fetch(bridge.origin + path, {
        method: 'POST', headers: { ...headers, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: `${hostA.id}:${path === '/v1/messages' ? 'claude' : 'gpt'}`, messages: [] }),
      })
      expect(response.status).toBe(200)
      expect(calls.at(-1)).toMatchObject({ host: hostA.id, route: schedulerPrefix + path })
    }

    const reference = await fetch(bridge.origin + '/v1/chat/providers', { headers })
    const providers = await reference.json() as {
      data: { id: string; name: string; models: { id: string; api: string; vision: boolean }[] }[]
    }
    expect(providers.data[0]?.id).toBe(hostA.id)
    expect(providers.data[0]?.models.find(model => model.id === 'vision')).toMatchObject({ api: 'openai-chat-completions', vision: true })
    const referenceChat = await fetch(`${bridge.origin}/_vivicode/scheduler/${hostA.id}/v1/chat/completions`, {
      method: 'POST', headers, body: JSON.stringify({ model: 'vision', messages: [] }),
    })
    expect(referenceChat.status).toBe(200)
    expect(calls.at(-1)).toMatchObject({ host: hostA.id, route: schedulerPrefix + '/v1/chat/completions', model: 'vision' })

    const mcp = await fetch(bridge.origin + '/__vh/mcphub/agent/mcp', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', 'mcp-session-id': 'client-session' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    })
    expect(mcp.status).toBe(200)
    expect(mcp.headers.get('content-type')).toBe('text/event-stream')
    expect(mcp.headers.get('mcp-session-id')).toBe('server-session')
    expect(await mcp.text()).toContain('event: message')
    expect(mcpCalls).toEqual([{
      host: hostA.id, route: '/app/com.ictrek.mcphub/mcp', method: 'POST',
      contentType: 'application/json', session: 'client-session',
    }])
    const refusedMcp = await fetch(bridge.origin + '/__vh/mcphub/agent/api/servers', {
      method: 'POST', headers, body: '{}',
    })
    expect(refusedMcp.status).toBe(403)
    expect(mcpCalls).toHaveLength(1)

    const voice = await (await fetch(bridge.origin + '/v1/audio/models', { headers })).json() as { data: { id: string }[] }
    expect(voice.data.map(model => model.id)).toEqual([`${hostA.id}:app-v-voice/sensevoice`])
    const form = new FormData()
    form.set('model', `${hostA.id}:app-v-voice/sensevoice`)
    form.set('file', new Blob(['audio'], { type: 'audio/wav' }), 'clip.wav')
    const transcript = await fetch(bridge.origin + '/v1/audio/transcriptions', { method: 'POST', headers, body: form })
    expect(await transcript.json()).toEqual({ text: 'voice' })
  } finally {
    bridge.close()
  }
})

it('routes MCPHub agent requests to the Session host and refuses an unusable selection', async () => {
  const hostB = {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Lab', username: 'bob',
    origin: 'https://lab.example.test:1180', password: 'cipher',
  }
  const seen: string[] = []
  const start = await loadBridge()
  const bridge = await start({
    hosts: async () => [hostA, hostB],
    hostForSession: async sessionId => sessionId === 'session-b' ? hostB : hostA,
    request: async (host) => {
      seen.push(String(host.id))
      return new Response('event: message\ndata: {}\n\n', {
        headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'srv' },
      })
    },
  })
  try {
    const headers = { authorization: 'Bearer ' + bridge.key, 'content-type': 'application/json' }
    const routed = await fetch(bridge.origin + '/__vh/mcphub/agent/mcp', {
      method: 'POST', headers: { ...headers, 'x-dsh-session-id': 'session-b' }, body: '{}',
    })
    expect(routed.status).toBe(200)
    const fallback = await fetch(bridge.origin + '/__vh/mcphub/agent/mcp', { method: 'POST', headers, body: '{}' })
    expect(fallback.status).toBe(200)
    expect(seen).toEqual([hostB.id, hostA.id])
    const removed = await start({
      hosts: async () => [hostA],
      hostForSession: async () => { throw new VosSessionHostUnavailableError('selected host removed') },
      request: async () => new Response('unexpected'),
    })
    try {
      const refused = await fetch(removed.origin + '/__vh/mcphub/agent/mcp', {
        method: 'POST', headers: { ...headers, authorization: 'Bearer ' + removed.key, 'x-dsh-session-id': 'session-1' }, body: '{}',
      })
      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({ error: 'vos-host-unavailable' })
    } finally {
      removed.close()
    }
  } finally {
    bridge.close()
  }
})

it('lazily opens a per-host upstream MCPHub session for a Session bound elsewhere', async () => {
  const hostB = {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Lab', username: 'bob',
    origin: 'https://lab.example.test:1180', password: 'cipher',
  }
  const seen: { host: string; method: string | undefined; session: string | undefined; body: string | undefined }[] = []
  const start = await loadBridge()
  const bridge = await start({
    hosts: async () => [hostA, hostB],
    hostForSession: async sessionId => sessionId === 'session-b' ? hostB : hostA,
    request: async (host, _route, init) => {
      const body = typeof init?.body === 'string'
        ? init.body
        : init?.body instanceof Uint8Array ? Buffer.from(init.body).toString('utf8') : undefined
      let method: string | undefined
      try { method = (JSON.parse(body ?? '{}') as { method?: string }).method } catch { method = undefined }
      const session = init?.headers?.['mcp-session-id']
      seen.push({ host: String(host.id), method, session, body })
      if (method === 'initialize') {
        return new Response('event: message\ndata: {}\n\n', {
          headers: { 'content-type': 'text/event-stream', 'mcp-session-id': `srv-${String(host.id).slice(0, 1)}` },
        })
      }
      return Response.json({ result: { ok: true } })
    },
  })
  try {
    const headers = { authorization: 'Bearer ' + bridge.key, 'content-type': 'application/json' }
    const initialized = await fetch(bridge.origin + '/__vh/mcphub/agent/mcp', {
      method: 'POST', headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    })
    expect(initialized.headers.get('mcp-session-id')).toBe('srv-a')
    const called = await fetch(bridge.origin + '/__vh/mcphub/agent/mcp', {
      method: 'POST',
      headers: { ...headers, 'x-dsh-session-id': 'session-b', 'mcp-session-id': 'srv-a' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo' } }),
    })
    expect(called.status).toBe(200)
    expect(called.headers.get('mcp-session-id')).toBe('srv-a')
    expect(seen.map(item => `${item.host}:${item.method ?? ''}:${item.session ?? ''}`)).toEqual([
      `${hostA.id}:initialize:`,
      `${hostB.id}:initialize:`,
      `${hostB.id}:notifications/initialized:srv-b`,
      `${hostB.id}:tools/call:srv-b`,
    ])
  } finally {
    bridge.close()
  }
})
