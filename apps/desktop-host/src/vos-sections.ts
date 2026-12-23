/**
 * Desktop counterparts of the Web gateway's `/__vh/*` settings routes: shipped
 * skill toggles, correctness-gate specs, API documentation, local OCR
 * settings, the tenant service panel, V-Office document listing, and the VOS
 * operations panel refusal. The Desktop Host owns one local user, so the routes
 * read and write the same local files the Host's plugins watch instead of a
 * tenant directory.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { request as httpRequest } from 'node:http'
import { chmodSync } from 'node:fs'
import { mkdir, open, readdir, readFile, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import {
  deleteSpecPack,
  deleteSpecUpload,
  isSafeUploadName,
  listSpecState,
  MAX_SPEC_UPLOAD_BYTES,
  saveSpecUpload,
} from './vos-specs.ts'

/** Cordis function-plugin name. */
export const name = 'vos-sections'
/** The HTTP route carrier. */
export const inject = ['webServer']

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SERVICE_SKILLS = new Set(['album', 'image-studio', 'ocr', 'pgv', 'photocraft', 'reimbursement', 'voffice', 'weknora'])
const MAX_JSON_BODY_BYTES = 8 * 1024

/** One shipped skill and whether it fronts a VOS application. */
export interface ShippedSkill {
  readonly name: string
  readonly service: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(payload))
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' })
  res.end(text)
}

/** Collect a bounded request body; rejects with `too-large` past the ceiling. */
async function readRawBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > limit) {
      const error = new Error('body exceeds limit') as Error & { code?: string }
      error.code = 'too-large'
      throw error
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

async function readJsonObject(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = (await readRawBody(req, MAX_JSON_BODY_BYTES)).toString('utf8') || '{}'
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed)) throw new Error('auth body must be a JSON object')
  return parsed
}

/** The DSH home the Host process uses for profiles and specs. */
function dshHome(): string {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

/** The file the skill-filesystem provider watches for the disabled skill list. */
function skillExcludeFile(): string | undefined {
  return process.env.DSH_SKILL_EXCLUDE_FILE
}

/** The bundled skill root the toggle list enumerates. */
function bundledSkillDir(): string | undefined {
  return process.env.DSH_BUNDLED_SKILL_DIR ?? process.env.VH_SKILLS_DIR
}

async function readDisabled(): Promise<string[]> {
  const file = skillExcludeFile()
  if (file === undefined) return []
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
    if (!isRecord(parsed) || !Array.isArray(parsed.exclude)) return []
    return parsed.exclude.filter((value): value is string => typeof value === 'string' && SKILL_NAME.test(value))
  } catch (_error) {
    // A missing or unreadable list means every skill stays enabled.
    return []
  }
}

async function listShippedSkills(): Promise<ShippedSkill[]> {
  const directory = bundledSkillDir()
  if (directory === undefined) return []
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  return entries
    .filter(entry => entry.isDirectory() && SKILL_NAME.test(entry.name))
    .map(entry => entry.name)
    .sort()
    .map(name => ({ name, service: SERVICE_SKILLS.has(name) }))
}

/** Write one local settings file atomically with owner-only permissions. */
async function writeFileAtomic(file: string, content: string): Promise<void> {
  const tmp = `${file}.${String(process.pid)}.${randomBytes(6).toString('hex')}.tmp`
  const handle = await open(tmp, 'wx', 0o600)
  try {
    await handle.writeFile(content, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  chmodSync(tmp, 0o600)
  await rename(tmp, file)
  chmodSync(file, 0o600)
}

async function saveDisabled(disabled: readonly string[]): Promise<string[]> {
  const unique = [...new Set(disabled.filter(value => SKILL_NAME.test(value)))]
  const file = skillExcludeFile()
  if (file === undefined) return unique
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  await writeFileAtomic(file, `${JSON.stringify({ exclude: unique }, undefined, 2)}\n`)
  return unique
}

/** The API documentation page for one language, or a short note when the build carries none. */
async function apiDocument(language: 'zh' | 'en'): Promise<string> {
  const directory = process.env.DSH_DESKTOP_API_DOCS_DIR ?? process.env.VOS_API_DOCS_DIR
  if (directory !== undefined && directory !== '') {
    try {
      return await readFile(join(directory, `api-${language}.md`), 'utf8')
    } catch (_error) {
      // A build without the page falls through to the inline note.
    }
  }
  return language === 'zh'
    ? '# API 文档\n\n桌面版未随安装包提供 API 文档。\n'
    : '# API documentation\n\nThe Desktop build does not carry the API documentation.\n'
}

/** Local OCR settings stored in `$DSH_HOME/reimbursement.json`. */
interface StoredOcrSettings {
  readonly localCompute: boolean
  readonly invoiceOcr: boolean
  readonly model: string
}

const DEFAULT_OCR_SETTINGS: StoredOcrSettings = { localCompute: false, invoiceOcr: false, model: 'auto' }

/** Normalize a stored `reimbursement.json`, accepting the legacy `recognition` field. */
function parseStoredOcrSettings(parsed: unknown): StoredOcrSettings {
  if (!isRecord(parsed)) return DEFAULT_OCR_SETTINGS
  const legacyLocal = parsed.recognition === 'local'
  const localCompute = typeof parsed.localCompute === 'boolean' ? parsed.localCompute : legacyLocal
  const invoiceValue = typeof parsed.invoiceOcr === 'boolean' ? parsed.invoiceOcr : legacyLocal
  const model = typeof parsed.model === 'string' && parsed.model !== '' ? parsed.model : 'auto'
  return { localCompute, invoiceOcr: localCompute && invoiceValue, model }
}

/** Validate one OCR settings update body; returns the error code and message when rejected. */
function validateOcrUpdate(body: Record<string, unknown>): { settings: StoredOcrSettings } | { error: string; message: string } {
  let localCompute: boolean
  let invoiceOcr: boolean
  if ('localCompute' in body || 'invoiceOcr' in body) {
    if (typeof body.localCompute !== 'boolean' || typeof body.invoiceOcr !== 'boolean') {
      return { error: 'invalid-selection', message: 'localCompute 和 invoiceOcr 必须是布尔值' }
    }
    localCompute = body.localCompute
    invoiceOcr = body.invoiceOcr
  } else if (typeof body.enabled === 'boolean') {
    localCompute = body.enabled
    invoiceOcr = body.enabled
  } else {
    return { error: 'invalid-selection', message: '缺少 localCompute/invoiceOcr 或 enabled 开关' }
  }
  if (invoiceOcr && !localCompute) {
    return { error: 'invoice-requires-local-compute', message: '发票识别需要先打开本地算力（V-Lens）' }
  }
  if (typeof body.model !== 'string' || body.model.length > 200 || /[\u0000-\u001f]/.test(body.model)) {
    return { error: 'invalid-selection', message: 'model 必须是模型 ID' }
  }
  return { settings: { localCompute, invoiceOcr, model: body.model.trim() || 'auto' } }
}

/** One local OCR engine offered by V-Lens. */
interface OcrModel {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly ready: boolean
}

/** Whether V-Lens answered, and the engines it can serve. */
interface OcrProbe {
  readonly available: boolean
  readonly models: OcrModel[]
}

const FALLBACK_OCR_MODELS: readonly OcrModel[] = [{ id: 'auto', name: '自动选择', role: 'auto', ready: true }]
const VLENS_SOCKET_ENV = 'VH_VLENS_SOCK'
const VLENS_PROBE_TIMEOUT_MS = 4_000
const VLENS_PROBE_BODY_LIMIT = 1024 * 1024

/** The answer used when V-Lens cannot list its models. */
function unavailableOcrProbe(): OcrProbe {
  return { available: false, models: [...FALLBACK_OCR_MODELS] }
}

/**
 * Resolve the V-Lens capability transport the shipped skills dial.
 *
 * The path matches `@deepseek-ai/dsh-host-vh-capabilities` and the skills'
 * `.capability-socket.mjs`, and honours the same `VH_VLENS_SOCK` override.
 * @param home - the Host's DSH_HOME.
 * @returns the unix socket path or Windows named pipe.
 */
function vLensSocketPath(home: string): string {
  const override = process.env[VLENS_SOCKET_ENV]
  if (override !== undefined && override !== '') return override
  if (process.platform !== 'win32') return join(home, 'v-lens.sock')
  const digest = createHash('sha256').update(home).digest('hex').slice(0, 16)
  return `\\\\.\\pipe\\v-harness-v-lens-${digest}`
}

/**
 * Normalize one `/api/invoices/ocr-models` entry for the settings card.
 * @param entry - one model entry from V-Lens.
 * @returns the normalized model, or `undefined` when the entry is unusable.
 */
function normalizeOcrModel(entry: unknown): OcrModel | undefined {
  if (typeof entry === 'string') {
    return entry === '' ? undefined : { id: entry, name: entry, role: 'manual', ready: true }
  }
  if (!isRecord(entry)) return undefined
  let id = 'auto'
  if (typeof entry.id === 'string' && entry.id !== '') id = entry.id
  else if (typeof entry.name === 'string' && entry.name !== '') id = entry.name
  let name = id
  if (typeof entry.name === 'string' && entry.name !== '') name = entry.name
  else if (typeof entry.display_name === 'string' && entry.display_name !== '') name = entry.display_name
  const role = typeof entry.role === 'string' && entry.role !== '' ? entry.role : 'manual'
  return { id, name, role, ready: entry.ready !== false }
}

/**
 * Ask V-Lens for its local OCR model list over the capability socket.
 * @param home - the Host's DSH_HOME.
 * @returns whether V-Lens answered and its models, falling back to the
 *   automatic selector when the endpoint is unreachable or rejects.
 */
function probeVLens(home: string): Promise<OcrProbe> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (probe: OcrProbe): void => {
      if (settled) return
      settled = true
      resolve(probe)
    }
    const request = httpRequest({
      socketPath: vLensSocketPath(home),
      path: '/api/invoices/ocr-models',
      method: 'GET',
      headers: { accept: 'application/json' },
    }, (response) => {
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size <= VLENS_PROBE_BODY_LIMIT) chunks.push(chunk)
      })
      response.on('end', () => {
        const status = response.statusCode ?? 0
        if (status < 200 || status >= 300 || size > VLENS_PROBE_BODY_LIMIT) {
          finish(unavailableOcrProbe())
          return
        }
        let parsed: unknown
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch (_error) {
          // A 2xx answer that is not JSON cannot name models; treat V-Lens as unavailable.
          finish(unavailableOcrProbe())
          return
        }
        let raw: unknown[] = []
        if (Array.isArray(parsed)) raw = parsed
        else if (isRecord(parsed)) {
          if (Array.isArray(parsed.models)) raw = parsed.models
          else if (Array.isArray(parsed.data)) raw = parsed.data
        }
        const models = raw.map(normalizeOcrModel).filter((model): model is OcrModel => model !== undefined)
        finish({ available: true, models: models.length > 0 ? models : [...FALLBACK_OCR_MODELS] })
      })
      response.on('error', () => { finish(unavailableOcrProbe()) })
      response.on('close', () => {
        if (!response.complete) finish(unavailableOcrProbe())
      })
    })
    request.setTimeout(VLENS_PROBE_TIMEOUT_MS, () => {
      request.destroy()
      finish(unavailableOcrProbe())
    })
    request.on('error', () => { finish(unavailableOcrProbe()) })
    request.end()
  })
}

async function readOcrSettings(): Promise<StoredOcrSettings> {
  try {
    return parseStoredOcrSettings(JSON.parse(await readFile(join(dshHome(), 'reimbursement.json'), 'utf8')))
  } catch (_error) {
    // A missing or unreadable config leaves every switch off.
    return DEFAULT_OCR_SETTINGS
  }
}

async function writeOcrSettings(settings: StoredOcrSettings): Promise<void> {
  const file = join(dshHome(), 'reimbursement.json')
  const config = {
    localCompute: settings.localCompute,
    invoiceOcr: settings.localCompute && settings.invoiceOcr,
    model: settings.model,
    recognition: settings.localCompute && settings.invoiceOcr ? 'local' : 'cloud',
  }
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  await writeFileAtomic(file, `${JSON.stringify(config, undefined, 2)}\n`)
}

/** Register the VOS settings routes on the Host web server. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: '/__vh/skills/toggles',
    handler: async (req, res) => {
      if (req.method === 'GET') {
        sendJson(res, 200, { disabled: await readDisabled(), skills: await listShippedSkills() })
        return
      }
      if (req.method !== 'PUT') {
        sendJson(res, 405, { error: 'method-not-allowed' })
        return
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        sendJson(res, 403, { error: 'cross-site request rejected' })
        return
      }
      let body: Record<string, unknown>
      try {
        body = await readJsonObject(req)
      } catch (_error) {
        sendJson(res, 400, { error: 'invalid-body', message: '请求体不是合法的 JSON 对象' })
        return
      }
      const disabled = body.disabled
      if (!Array.isArray(disabled) || !disabled.every((value): value is string => typeof value === 'string')) {
        sendJson(res, 400, { error: 'invalid-selection', message: 'disabled 必须是字符串数组' })
        return
      }
      const saved = await saveDisabled(disabled)
      sendJson(res, 200, { ok: true, disabled: saved })
    },
  }), 'vos-sections: /__vh/skills/toggles')

  for (const language of ['zh', 'en'] as const) {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      auth: 'required',
      path: `/__vh/api-docs/${language}`,
      handler: async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { error: 'method-not-allowed' })
          return
        }
        sendText(res, 200, await apiDocument(language))
      },
    }), `vos-sections: /__vh/api-docs/${language}`)
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/__vh/specs',
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const home = dshHome()
      if (url.pathname === '/__vh/specs' && req.method === 'GET') {
        sendJson(res, 200, await listSpecState(home))
        return
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        sendJson(res, 403, { error: 'cross-site request rejected' })
        return
      }
      if (url.pathname === '/__vh/specs/upload' && req.method === 'POST') {
        const upload = url.searchParams.get('name') ?? ''
        if (!isSafeUploadName(upload)) {
          sendJson(res, 400, { error: 'invalid-name', message: '文件名不合法（仅支持 .docx、.md、.txt）' })
          return
        }
        let body: Buffer
        try {
          body = await readRawBody(req, MAX_SPEC_UPLOAD_BYTES)
        } catch (error) {
          if ((error as { code?: string }).code === 'too-large') sendJson(res, 413, { error: 'too-large', message: '文件超过大小限制' })
          else sendJson(res, 400, { error: 'invalid-body', message: '上传内容读取失败' })
          return
        }
        try {
          sendJson(res, 200, await saveSpecUpload(home, upload, body))
        } catch (error) {
          sendJson(res, 400, { error: 'upload-rejected', message: error instanceof Error ? error.message : '上传失败' })
        }
        return
      }
      if (url.pathname === '/__vh/specs/upload' && req.method === 'DELETE') {
        const upload = url.searchParams.get('name') ?? ''
        if (!isSafeUploadName(upload)) {
          sendJson(res, 400, { error: 'invalid-name', message: '文件名不合法' })
          return
        }
        sendJson(res, 200, { ok: await deleteSpecUpload(home, upload) })
        return
      }
      if (url.pathname === '/__vh/specs/pack' && req.method === 'DELETE') {
        const unit = url.searchParams.get('unit') ?? ''
        const scene = url.searchParams.get('scene') ?? ''
        try {
          sendJson(res, 200, { ok: await deleteSpecPack(home, unit, scene) })
        } catch (error) {
          sendJson(res, 400, { error: 'invalid-pack', message: error instanceof Error ? error.message : '规范包名不合法' })
        }
        return
      }
      sendJson(res, 404, { error: 'not found' })
    },
  }), 'vos-sections: /__vh/specs')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: '/__vh/reimbursement/ocr',
    handler: async (req, res) => {
      const stored = await readOcrSettings()
      if (req.method === 'GET') {
        const probe = await probeVLens(dshHome())
        sendJson(res, 200, {
          ...stored,
          models: probe.models,
          available: probe.available,
          enabled: stored.localCompute && stored.invoiceOcr,
        })
        return
      }
      if (req.method !== 'PUT') {
        sendJson(res, 405, { error: 'method-not-allowed' })
        return
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        sendJson(res, 403, { error: 'cross-site request rejected' })
        return
      }
      let body: Record<string, unknown>
      try {
        body = await readJsonObject(req)
      } catch (_error) {
        sendJson(res, 400, { error: 'invalid-body', message: '请求体不是合法的 JSON 对象' })
        return
      }
      const validated = validateOcrUpdate(body)
      if ('error' in validated) {
        sendJson(res, 400, validated)
        return
      }
      await writeOcrSettings(validated.settings)
      sendJson(res, 200, {
        ok: true,
        ...validated.settings,
        enabled: validated.settings.localCompute && validated.settings.invoiceOcr,
      })
    },
  }), 'vos-sections: /__vh/reimbursement/ocr')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: '/__vh/services',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'method-not-allowed' })
        return
      }
      sendJson(res, 200, { services: [] })
    },
  }), 'vos-sections: /__vh/services')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/__vh/services',
    handler: async (req, res) => {
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        sendJson(res, 403, { error: 'cross-site request rejected' })
        return
      }
      sendJson(res, 501, { error: 'unsupported', message: 'Desktop 不支持服务面板操作' })
    },
  }), 'vos-sections: /__vh/services/')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/__vh/svc',
    handler: async (_req, res) => {
      sendJson(res, 501, { error: 'unsupported', message: 'Desktop 不支持服务面板代理' })
    },
  }), 'vos-sections: /__vh/svc/')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/__vh/office',
    handler: async (req, res) => {
      if (req.method === 'GET' && req.url?.split('?')[0] === '/__vh/office/list') {
        sendJson(res, 200, { ok: true, total: 0, files: [] })
        return
      }
      sendJson(res, 501, { error: 'unsupported', message: 'Desktop 不支持 V-Office 在线文档' })
    },
  }), 'vos-sections: /__vh/office')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/__vh/weknora',
    handler: async (_req, res) => {
      sendJson(res, 501, { error: 'unsupported', message: 'Desktop 不支持知识库面板' })
    },
  }), 'vos-sections: /__vh/weknora')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/__vh/vos-ops',
    handler: async (_req, res) => {
      sendJson(res, 501, { error: 'unsupported', message: 'Desktop 不支持 VOS 运维面板' })
    },
  }), 'vos-sections: /__vh/vos-ops')
}
