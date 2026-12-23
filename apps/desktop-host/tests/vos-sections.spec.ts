/** Desktop `/__vh/*` settings routes: skill toggles, API docs, correctness specs, VOS ops refusal. */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import type { PeerId, PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vosSections from '../src/vos-sections.ts'

function listenAt(path: string, handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer(handler)
    server.listen(path, () => { resolve(server) })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => { server.close(() => { resolve() }) })
}

function vlensSocketFor(homeDir: string): string {
  if (process.platform !== 'win32') return join(homeDir, 'v-lens.sock')
  const digest = createHash('sha256').update(homeDir).digest('hex').slice(0, 16)
  return `\\\\.\\pipe\\v-harness-v-lens-${digest}`
}

let ctx: Context
let origin: string
let root: string
let home: string
let excludeFile: string
let skillsDir: string
let apiDocsDir: string

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'dsh-vos-sections-'))
  home = join(root, 'home')
  excludeFile = join(root, 'agent', 'skill-toggles.json')
  skillsDir = join(root, 'skills')
  apiDocsDir = join(root, 'api-docs')
  vi.stubEnv('DSH_HOME', home)
  vi.stubEnv('DSH_SKILL_EXCLUDE_FILE', excludeFile)
  vi.stubEnv('DSH_BUNDLED_SKILL_DIR', skillsDir)
  vi.stubEnv('DSH_DESKTOP_API_DOCS_DIR', apiDocsDir)
  vi.stubEnv('VH_VLENS_SOCK', '')
  ctx = new Context()
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 }).await()
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/__vh/anonymous',
    auth: 'anonymous',
    handler: (_req, res) => { res.end('ok') },
  }))
  await ctx.plugin(vosSections).await()
  // The Host config supplies the authenticated peer; tests admit routes directly.
  const authenticated: PeerScope = {
    id: 'desktop-peer' as PeerId,
    ctx: new Context(),
    principal: { kind: 'owner' },
    signal: new AbortController().signal,
    interactions: 'none',
    dispose: async () => {},
  }
  ctx.on('webserver/authorize', () => ({ kind: 'allow', peer: authenticated }))
  origin = ctx.webServer.getOrigin()
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await ctx.fiber.dispose()
  rmSync(root, { recursive: true, force: true })
})

it('registers every route behind required desktop authentication', async () => {
  const routes = ctx.webServer['exact'] as Map<string, { auth?: unknown }>
  expect(routes.get('/__vh/skills/toggles')?.auth).toBe('required')
  expect(routes.get('/__vh/api-docs/zh')?.auth).toBe('required')
  expect(routes.get('/__vh/api-docs/en')?.auth).toBe('required')
  expect(routes.get('/__vh/reimbursement/ocr')?.auth).toBe('required')
  expect(routes.get('/__vh/services')?.auth).toBe('required')
  const prefixes = ctx.webServer['prefixes'] as Map<string, { auth?: unknown }>
  expect(prefixes.get('/__vh/specs')?.auth).toBe('required')
  expect(prefixes.get('/__vh/services')?.auth).toBe('required')
  expect(prefixes.get('/__vh/svc')?.auth).toBe('required')
  expect(prefixes.get('/__vh/office')?.auth).toBe('required')
  expect(prefixes.get('/__vh/weknora')?.auth).toBe('required')
  expect(prefixes.get('/__vh/vos-ops')?.auth).toBe('required')
})

it('lists shipped skills and disabled selections', async () => {
  for (const name of ['zeta', 'album', 'reimbursement', '_hidden', 'Bad Name']) mkdirSync(join(skillsDir, name), { recursive: true })
  const before = await fetch(`${origin}/__vh/skills/toggles`)
  expect(before.status).toBe(200)
  expect(await before.json()).toEqual({
    disabled: [],
    skills: [
      { name: 'album', service: true },
      { name: 'reimbursement', service: true },
      { name: 'zeta', service: false },
    ],
  })
  mkdirSync(join(root, 'agent'), { recursive: true })
  writeFileSync(excludeFile, JSON.stringify({ exclude: ['zeta', 'bad name', 7, 'zeta'] }), { mode: 0o600 })
  const after = await fetch(`${origin}/__vh/skills/toggles`)
  expect(await after.json()).toMatchObject({ disabled: ['zeta', 'zeta'] })
  writeFileSync(excludeFile, 'not json')
  const corrupt = await fetch(`${origin}/__vh/skills/toggles`)
  expect(await corrupt.json()).toMatchObject({ disabled: [] })
  vi.stubEnv('DSH_BUNDLED_SKILL_DIR', join(root, 'missing'))
  const missing = await fetch(`${origin}/__vh/skills/toggles`)
  expect(await missing.json()).toMatchObject({ skills: [] })
})

it('writes the disabled list atomically and rejects invalid toggle requests', async () => {
  const put = (body: string, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(`${origin}/__vh/skills/toggles`, { method: 'PUT', body, headers })
  const saved = await put(JSON.stringify({ disabled: ['zeta', 'Bad Name', 'zeta'] }))
  expect(saved.status).toBe(200)
  expect(await saved.json()).toEqual({ ok: true, disabled: ['zeta'] })
  expect(JSON.parse(readFileSync(excludeFile, 'utf8'))).toEqual({ exclude: ['zeta'] })
  expect(statSync(excludeFile).mode & 0o777).toBe(0o600)

  const empty = await put(JSON.stringify({ disabled: [] }))
  expect(await empty.json()).toEqual({ ok: true, disabled: [] })
  expect(JSON.parse(readFileSync(excludeFile, 'utf8'))).toEqual({ exclude: [] })

  expect((await put('{}', { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  expect((await put('not json')).status).toBe(400)
  expect((await put('[]')).status).toBe(400)
  expect((await put(JSON.stringify({ disabled: 'zeta' }))).status).toBe(400)
  expect((await put(JSON.stringify({ disabled: [1] }))).status).toBe(400)
  expect((await fetch(`${origin}/__vh/skills/toggles`, { method: 'DELETE' })).status).toBe(405)
  expect(JSON.parse(readFileSync(excludeFile, 'utf8'))).toEqual({ exclude: [] })

  delete process.env.DSH_SKILL_EXCLUDE_FILE
  const memoryOnly = await put(JSON.stringify({ disabled: ['zeta'] }))
  expect(await memoryOnly.json()).toEqual({ ok: true, disabled: ['zeta'] })
})

it('serves the API documentation pages and their fallback note', async () => {
  mkdirSync(apiDocsDir, { recursive: true })
  writeFileSync(join(apiDocsDir, 'api-zh.md'), '# 中文文档\n')
  writeFileSync(join(apiDocsDir, 'api-en.md'), '# English docs\n')
  const zh = await fetch(`${origin}/__vh/api-docs/zh`)
  expect(zh.status).toBe(200)
  expect(zh.headers.get('content-type')).toBe('text/plain; charset=utf-8')
  expect(zh.headers.get('x-content-type-options')).toBe('nosniff')
  expect(await zh.text()).toBe('# 中文文档\n')
  expect(await (await fetch(`${origin}/__vh/api-docs/en`, { method: 'HEAD' })).text()).toBe('')
  expect((await fetch(`${origin}/__vh/api-docs/en`, { method: 'POST' })).status).toBe(405)
  rmSync(apiDocsDir, { recursive: true, force: true })
  expect(await (await fetch(`${origin}/__vh/api-docs/en`)).text()).toContain('does not carry')
  expect(await (await fetch(`${origin}/__vh/api-docs/zh`)).text()).toContain('未随安装包提供')
})

it('stores, lists, and deletes correctness-gate uploads and packs', async () => {
  const uploadUrl = (name: string): string => `${origin}/__vh/specs/upload?name=${encodeURIComponent(name)}`
  const uploaded = await fetch(uploadUrl('规范.md'), { method: 'POST', body: new TextEncoder().encode('# 标准\n') })
  expect(uploaded.status).toBe(200)
  expect(await uploaded.json()).toEqual({ name: '规范.md', size: Buffer.byteLength('# 标准\n') })
  expect(statSync(join(home, 'correctness-gate', 'uploads', '规范.md')).mode & 0o777).toBe(0o600)

  mkdirSync(join(home, 'correctness-gate', 'specs', 'unit-a'), { recursive: true })
  writeFileSync(join(home, 'correctness-gate', 'specs', 'unit-a', 'scene-1.yaml'), 'version: 3\n')
  writeFileSync(join(home, 'correctness-gate', 'specs', 'unit-a', 'notes.txt'), 'ignored')
  const listed = await fetch(`${origin}/__vh/specs`)
  expect(await listed.json()).toEqual({
    uploads: [{ name: '规范.md', size: Buffer.byteLength('# 标准\n'), uploadedAt: expect.any(Number) }],
    packs: [{ unit: 'unit-a', scene: 'scene-1', version: '3' }],
  })
})

it('rejects invalid spec requests and deletes uploads and packs', async () => {
  const uploadUrl = (name: string): string => `${origin}/__vh/specs/upload?name=${encodeURIComponent(name)}`
  await fetch(uploadUrl('a.txt'), { method: 'POST', body: 'hello' })
  mkdirSync(join(home, 'correctness-gate', 'specs', 'unit-a'), { recursive: true })
  const pack = join(home, 'correctness-gate', 'specs', 'unit-a', 'scene-1.yaml')
  writeFileSync(pack, 'version: 1\n')

  expect((await fetch(uploadUrl('../evil.md'), { method: 'POST', body: 'x' })).status).toBe(400)
  expect(await (await fetch(uploadUrl('evil.exe'), { method: 'POST', body: 'x' })).json()).toMatchObject({ error: 'invalid-name' })
  expect(await (await fetch(uploadUrl('empty.md'), { method: 'POST', body: '' })).json()).toMatchObject({ error: 'upload-rejected' })
  expect(await (await fetch(uploadUrl('cross.md'), { method: 'POST', body: 'x', headers: { 'sec-fetch-site': 'cross-site' } })).json()).toEqual({ error: 'cross-site request rejected' })
  const tooLarge = await fetch(uploadUrl('big.md'), { method: 'POST', body: new Uint8Array(20 * 1024 * 1024 + 1) })
  expect(tooLarge.status).toBe(413)
  expect(await tooLarge.json()).toMatchObject({ error: 'too-large' })

  expect((await fetch(uploadUrl('a.txt'), { method: 'DELETE', headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
  expect(await (await fetch(uploadUrl('../a.txt'), { method: 'DELETE' })).json()).toMatchObject({ error: 'invalid-name' })
  expect(await (await fetch(uploadUrl('a.txt'), { method: 'DELETE' })).json()).toEqual({ ok: true })
  expect(await (await fetch(uploadUrl('a.txt'), { method: 'DELETE' })).json()).toEqual({ ok: false })

  const packUrl = (unit: string, scene: string): string => `${origin}/__vh/specs/pack?unit=${encodeURIComponent(unit)}&scene=${encodeURIComponent(scene)}`
  expect(await (await fetch(packUrl('..', 'scene-1'), { method: 'DELETE' })).json()).toMatchObject({ error: 'invalid-pack' })
  expect(await (await fetch(packUrl('unit-a', 'scene-1'), { method: 'DELETE' })).json()).toEqual({ ok: true })
  expect(() => statSync(pack)).toThrow()
  expect(await (await fetch(packUrl('unit-a', 'scene-1'), { method: 'DELETE' })).json()).toEqual({ ok: false })
  expect((await fetch(`${origin}/__vh/specs/unknown`)).status).toBe(404)
})

it('refuses the VOS operations panel', async () => {
  const response = await fetch(`${origin}/__vh/vos-ops/containers?sessionId=x`, { headers: { 'x-vh-ops': '1' } })
  expect(response.status).toBe(501)
  expect(await response.json()).toEqual({ error: 'unsupported', message: 'Desktop 不支持 VOS 运维面板' })
  expect((await fetch(`${origin}/__vh/vos-ops`)).status).toBe(501)
})

it('reads and writes local OCR settings and falls back when V-Lens is absent', async () => {
  const path = join(home, 'reimbursement.json')
  const initial = await fetch(`${origin}/__vh/reimbursement/ocr`)
  expect(initial.status).toBe(200)
  expect(await initial.json()).toEqual({
    localCompute: false,
    invoiceOcr: false,
    model: 'auto',
    models: [{ id: 'auto', name: '自动选择', role: 'auto', ready: true }],
    available: false,
    enabled: false,
  })

  mkdirSync(home, { recursive: true })
  writeFileSync(path, JSON.stringify({ recognition: 'local', other: 1 }))
  expect(await (await fetch(`${origin}/__vh/reimbursement/ocr`)).json()).toMatchObject({ localCompute: true, invoiceOcr: true, enabled: true, model: 'auto' })
  writeFileSync(path, 'not json')
  expect(await (await fetch(`${origin}/__vh/reimbursement/ocr`)).json()).toMatchObject({ localCompute: false, invoiceOcr: false })

  const put = (body: string, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(`${origin}/__vh/reimbursement/ocr`, { method: 'PUT', body, headers })
  const saved = await put(JSON.stringify({ localCompute: true, invoiceOcr: true, model: ' paddleocr-vl ' }))
  expect(saved.status).toBe(200)
  expect(await saved.json()).toEqual({ ok: true, localCompute: true, invoiceOcr: true, model: 'paddleocr-vl', enabled: true })
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ localCompute: true, invoiceOcr: true, model: 'paddleocr-vl', recognition: 'local' })
  expect(statSync(path).mode & 0o777).toBe(0o600)

  const legacy = await put(JSON.stringify({ enabled: true, model: '' }))
  expect(await legacy.json()).toEqual({ ok: true, localCompute: true, invoiceOcr: true, model: 'auto', enabled: true })
  const rejected = await put(JSON.stringify({ localCompute: false, invoiceOcr: true, model: 'auto' }))
  expect(rejected.status).toBe(400)
  expect(await rejected.json()).toMatchObject({ error: 'invoice-requires-local-compute' })
  expect((await put(JSON.stringify({ localCompute: false, invoiceOcr: false, model: 'a\u0001' }))).status).toBe(400)
  expect((await put(JSON.stringify({ model: 'auto' }))).status).toBe(400)
  expect((await put(JSON.stringify({ localCompute: true, invoiceOcr: 'yes', model: 'auto' }))).status).toBe(400)
  expect((await put(JSON.stringify({ localCompute: false, invoiceOcr: false, model: 'auto' }), { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  expect((await put('not json')).status).toBe(400)
  expect((await put('[]')).status).toBe(400)
  expect((await fetch(`${origin}/__vh/reimbursement/ocr`, { method: 'DELETE' })).status).toBe(405)
})

it('probes the V-Lens capability socket for its OCR models', async () => {
  mkdirSync(home, { recursive: true })
  const server = await listenAt(vlensSocketFor(home), (req, res) => {
    if (req.method === 'GET' && req.url === '/api/invoices/ocr-models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        models: [
          { id: 'auto', name: '自动选择', role: 'auto', ready: true },
          { id: 'manual/paddleocr-vl', name: 'PaddleOCR-VL 1.6', role: 'fast', ready: true },
          { id: 'manual/glm-ocr:q8_0', name: 'GLM-OCR', role: 'balanced', ready: false },
          'manual/deepseek-ocr:3b',
        ],
        default: 'auto',
      }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  try {
    const response = await fetch(`${origin}/__vh/reimbursement/ocr`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      localCompute: false,
      invoiceOcr: false,
      model: 'auto',
      models: [
        { id: 'auto', name: '自动选择', role: 'auto', ready: true },
        { id: 'manual/paddleocr-vl', name: 'PaddleOCR-VL 1.6', role: 'fast', ready: true },
        { id: 'manual/glm-ocr:q8_0', name: 'GLM-OCR', role: 'balanced', ready: false },
        { id: 'manual/deepseek-ocr:3b', name: 'manual/deepseek-ocr:3b', role: 'manual', ready: true },
      ],
      available: true,
      enabled: false,
    })
  } finally {
    await closeServer(server)
  }
})

it('honours VH_VLENS_SOCK and falls back when V-Lens rejects or returns non-JSON', async () => {
  const socketPath = process.platform === 'win32'
    ? `\\\\.\\pipe\\dsh-vos-sections-vlens-${String(process.pid)}`
    : join(root, 'override-vlens.sock')
  let mode: 'status' | 'malformed' | 'empty' = 'status'
  const server = await listenAt(socketPath, (_req, res) => {
    if (mode === 'status') {
      res.writeHead(503, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'unavailable' }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(mode === 'malformed' ? 'not json' : JSON.stringify({ models: [] }))
  })
  try {
    vi.stubEnv('VH_VLENS_SOCK', socketPath)
    const fallback = [{ id: 'auto', name: '自动选择', role: 'auto', ready: true }]
    expect(await (await fetch(`${origin}/__vh/reimbursement/ocr`)).json()).toMatchObject({ available: false, models: fallback })
    mode = 'malformed'
    expect(await (await fetch(`${origin}/__vh/reimbursement/ocr`)).json()).toMatchObject({ available: false, models: fallback })
    mode = 'empty'
    expect(await (await fetch(`${origin}/__vh/reimbursement/ocr`)).json()).toMatchObject({ available: true, models: fallback })
  } finally {
    await closeServer(server)
  }
})

it('answers the service panel, service proxy, and V-Office listing routes', async () => {
  const services = await fetch(`${origin}/__vh/services`)
  expect(services.status).toBe(200)
  expect(await services.json()).toEqual({ services: [] })
  expect((await fetch(`${origin}/__vh/services`, { method: 'POST' })).status).toBe(405)
  const action = await fetch(`${origin}/__vh/services/3000/restart`, { method: 'POST' })
  expect(action.status).toBe(501)
  expect(await action.json()).toEqual({ error: 'unsupported', message: 'Desktop 不支持服务面板操作' })
  expect((await fetch(`${origin}/__vh/services/3000/stop`, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
  const proxy = await fetch(`${origin}/__vh/svc/3000/`)
  expect(proxy.status).toBe(501)
  expect(await proxy.json()).toEqual({ error: 'unsupported', message: 'Desktop 不支持服务面板代理' })

  const list = await fetch(`${origin}/__vh/office/list`)
  expect(list.status).toBe(200)
  expect(await list.json()).toEqual({ ok: true, total: 0, files: [] })
  const open = await fetch(`${origin}/__vh/office/open?name=doc.docx`)
  expect(open.status).toBe(501)
  expect(await open.json()).toEqual({ error: 'unsupported', message: 'Desktop 不支持 V-Office 在线文档' })
  const session = await fetch(`${origin}/__vh/office/session`)
  expect(session.status).toBe(501)

  const knowledge = await fetch(`${origin}/__vh/weknora/api/v1/knowledge-bases`)
  expect(knowledge.status).toBe(501)
  expect(await knowledge.json()).toEqual({ error: 'unsupported', message: 'Desktop 不支持知识库面板' })
})
