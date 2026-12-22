import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'

interface HttpHost {
  readonly id: string
  readonly origin: string
  readonly username: string
  readonly password: string
  readonly pin: string
}

interface HttpInit {
  readonly method?: string
  readonly headers?: Record<string, string>
  readonly body?: unknown
  readonly signal?: AbortSignal
}

interface HttpModule {
  readonly createVosHttpTransport: () => (host: HttpHost, route: string, init?: HttpInit) => Promise<Response>
}

const httpModule = await import(new URL('../vos/vivi-vos-http.mjs', import.meta.url).href) as HttpModule
const { createVosHttpTransport } = httpModule

const servers: ReturnType<typeof createServer>[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve) => { server.close(() => { resolve() }) })))
})

interface ServerRequest {
  readonly method: string | undefined
  readonly url: string | undefined
  readonly headers: Record<string, string | string[] | undefined>
  readonly body: string
}

interface ServerAnswer {
  readonly status?: number
  readonly headers?: Record<string, string | string[]>
  readonly body?: string
}

async function startServer(handler: (req: ServerRequest) => ServerAnswer): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const answer = handler({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') })
      res.writeHead(answer.status ?? 200, answer.headers ?? { 'content-type': 'application/json' })
      res.end(answer.body ?? '')
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
}

describe('desktop VOS HTTP transport', () => {
  it('keeps cookies per VOS host and forwards request headers and bodies', async () => {
    const seen: { cookie?: string; body?: string; method?: string | undefined }[] = []
    const origin = await startServer((req) => {
      seen.push({
        ...(typeof req.headers.cookie === 'string' ? { cookie: req.headers.cookie } : {}),
        body: req.body, method: req.method,
      })
      if (req.url === '/login') return { headers: { 'content-type': 'application/json', 'set-cookie': 'sid=abc; Path=/; HttpOnly' }, body: '{"ok":true}' }
      if (req.headers.cookie === 'sid=abc') return { body: '{"ok":true,"user":"admin"}' }
      return { status: 401, body: '{"error":"unauthenticated"}' }
    })
    const transport = createVosHttpTransport()
    const host = { id: 'h1', origin, username: 'admin', password: 'secret', pin: '' }
    const login = await transport(host, '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(login.status).toBe(200)
    expect(await login.json()).toEqual({ ok: true })
    const profile = await transport(host, '/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"x":1}' })
    expect(await profile.json()).toEqual({ ok: true, user: 'admin' })
    expect(seen).toEqual([
      { body: '{}', method: 'POST' },
      { cookie: 'sid=abc', body: '{"x":1}', method: 'POST' },
    ])
    const other = await transport({ ...host, username: 'other' }, '/profile')
    expect(other.status).toBe(401)
  })

  it('rejects a route outside the host origin', async () => {
    const transport = createVosHttpTransport()
    await expect(transport({ id: 'h1', origin: 'https://vos.example', username: 'a', password: 'b', pin: '' }, 'https://other.example/x'))
      .rejects.toThrow(/escaped/u)
  })
})
