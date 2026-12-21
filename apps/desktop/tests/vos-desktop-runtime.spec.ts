import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'

interface BridgeRequest {
  readonly method?: string
  readonly body?: string
  readonly headers?: Record<string, string>
  readonly signal?: AbortSignal
}

interface BridgeOptions {
  hosts(): Promise<Record<string, unknown>[]>
  request(host: Record<string, unknown>, route: string, init?: BridgeRequest): Promise<Response>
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

const hostA = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'Office', username: 'alice',
  origin: 'https://office.example.test:1180', password: 'cipher',
}

it('serves DSH scheduler and V-Voice routes from the desktop loopback bridge', async () => {
  const start = await loadBridge()
  const calls: { host: string; route: string; model?: string; session?: string | undefined }[] = []
  const bridge = await start({
    hosts: async () => [hostA],
    request: async (host, route, init) => {
      if (route.endsWith('/api/v1/models')) {
        return Response.json({ models: [
          { id: 'auto', qualified: 'auto', kind: 'chat', endpoints: ['chat/completions'] },
          { id: 'vision', qualified: 'vision', name: 'Vision', kind: 'chat', endpoints: ['chat/completions'], capabilities: ['vision'] },
          { id: 'voice', qualified: 'app-v-voice/sensevoice', name: 'SenseVoice', upstream_id: 'app-v-voice', endpoints: ['audio/transcriptions'] },
          { id: 'embed', kind: 'embedding' },
        ] })
      }
      if (route.endsWith('/api/v1/voice/compute/placements')) return Response.json({ items: [] })
      if (route.endsWith('/api/v1/voice/compute/transcriptions')) {
        return Response.json({ deployment_id: 'd'.repeat(32), executor_id: 'e', node_id: 'n', transcription: { text: 'compute' } })
      }
      if (route.endsWith('/v1/audio/transcriptions')) return Response.json({ text: 'voice' })
      if (route.endsWith('/v1/chat/completions')) {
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
    expect(catalog.data.map(row => row.id)).toEqual([`${hostA.id}:auto`, `${hostA.id}:vision`])
    expect(catalog.data[0]).toMatchObject({ api: 'openai-completions', input: ['text'] })
    expect(catalog.data[1]).toMatchObject({ input: ['text', 'image'] })

    const chat = await fetch(bridge.origin + '/v1/chat/completions', {
      method: 'POST', headers: { ...headers, 'x-session-id': 'session-1' },
      body: JSON.stringify({ model: `${hostA.id}:auto`, messages: [] }),
    })
    expect(chat.status).toBe(200)
    const expectedSession = createHash('sha256').update(JSON.stringify([hostA.id, 'session-1'])).digest('hex')
    expect(calls[0]).toMatchObject({ host: hostA.id, model: 'auto', session: expectedSession })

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
    expect(calls[1]).toMatchObject({ host: hostA.id, model: 'vision' })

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
