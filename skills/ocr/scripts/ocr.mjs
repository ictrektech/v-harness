#!/usr/bin/env node
/**
 * Local V-Lens OCR CLI for the v-harness agent.
 *
 * The agent never holds a VOS token: in a v-harness deployment the gateway
 * listens on `$HOME/.dsh/v-lens.sock`, adds the tenant's Authorization header
 * and forwards to V-Lens. Every command prints one JSON object on stdout and
 * exits 0, or prints an error object on stderr and exits 1.
 *
 *   extract <file> [--outputs text,layout] [--model auto]
 *   models
 */

import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { assertSkillEnabled } from '../../.skill-guard.mjs'
import { capabilitySocket, capabilitySessionHeaders } from '../../.capability-socket.mjs'

await assertSkillEnabled('ocr')

const SOCKET_ENV = 'VH_VLENS_SOCK'
const REQUEST_TIMEOUT_MS = 300_000
const MAX_FILE_BYTES = 10 * 1024 * 1024
const ERROR_BODY_LIMIT = 4_096
const RESULT_BODY_LIMIT = 8 * 1024 * 1024
const ALLOWED_EXTENSIONS = new Map([
  ['pdf', 'application/pdf'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
])

const USAGE = `用法：
  ocr.mjs extract <文件> [--outputs text,layout,tables] [--model auto|<模型ID>]
  ocr.mjs models`

class UsageError extends Error {}

/**
 * Resolve the per-tenant capability socket.
 * @returns {string} absolute socket path.
 */
function socketPath() {
  const path = process.env[SOCKET_ENV] || capabilitySocket('v-lens')
  if (!existsSync(path) && process.platform !== 'win32') {
    throw new UsageError(`V-Lens 能力端点不存在（${path}）。请在 v-harness 页面刷新后重试。`)
  }
  return path
}

/**
 * Read the tenant's local OCR switches from `~/.dsh/reimbursement.json`.
 * @returns {Promise<{ localCompute: boolean, model: string }>} enabled flag and default model.
 */
async function readLocalSettings() {
  const root = process.env.DSH_HOME || join(homedir(), '.dsh')
  try {
    const parsed = JSON.parse(await readFile(join(root, 'reimbursement.json'), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { localCompute: false, model: 'auto' }
    }
    const legacyLocal = parsed.recognition === 'local'
    const localCompute = typeof parsed.localCompute === 'boolean' ? parsed.localCompute : legacyLocal
    const model = typeof parsed.model === 'string' && parsed.model !== '' ? parsed.model : 'auto'
    return { localCompute, model }
  } catch {
    return { localCompute: false, model: 'auto' }
  }
}

/**
 * Send one HTTP request over the capability socket.
 * @param {string} method - HTTP method.
 * @param {string} path - request path.
 * @param {Record<string, string | number>} headers - request headers.
 * @param {Buffer} [body] - request body.
 * @returns {Promise<{ status: number, text: string }>} status and response body.
 */
function send(method, path, headers, body) {
  return new Promise((resolveResponse, reject) => {
    const request = httpRequest({ socketPath: socketPath(), path, method, headers: { ...headers, ...capabilitySessionHeaders() } }, (response) => {
      const chunks = []
      let size = 0
      response.on('data', (chunk) => {
        size += chunk.length
        if (size <= RESULT_BODY_LIMIT) chunks.push(chunk)
      })
      response.on('end', () => resolveResponse({
        status: response.statusCode ?? 0,
        text: Buffer.concat(chunks).toString('utf8'),
      }))
      response.on('error', reject)
    })
    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(new Error(`请求超时（${String(REQUEST_TIMEOUT_MS / 1000)} 秒）`))
    })
    request.on('error', reject)
    request.end(body)
  })
}

/**
 * Parse a JSON body, keeping unparsable text as a diagnostic string.
 * @param {string} text - response body.
 * @returns {unknown} parsed value or the trimmed text.
 */
function parseBody(text) {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

/**
 * Turn one non-2xx answer into an actionable message.
 * @param {number} status - HTTP status.
 * @param {unknown} body - parsed error body.
 * @returns {string} message for stderr.
 */
function explain(status, body) {
  let detail = ''
  if (typeof body === 'string') detail = body.slice(0, ERROR_BODY_LIMIT)
  else if (body && typeof body === 'object') {
    const value = body.detail ?? body.message ?? body.error
    if (typeof value === 'string') detail = value.slice(0, ERROR_BODY_LIMIT)
  }
  switch (status) {
    case 401:
      return 'VOS 登录状态失效：请在 v-harness 页面刷新（F5）后重试'
    case 403:
      return detail || '该请求被网关或 V-Lens 拒绝'
    case 413:
      return '文件超过 10MB 上限'
    case 415:
      return detail || '不支持的文件类型'
    case 400:
    case 422:
      return detail || `文件无法解析（HTTP ${String(status)}）`
    case 502:
      return 'V-Lens 服务暂时不可用'
    case 503:
      return detail || 'OCR 服务暂时不可用，请稍后重试'
    default:
      return `V-Lens 返回 HTTP ${String(status)}${detail ? `：${detail}` : ''}`
  }
}

/**
 * Parse `--key value` / `--key=value` options around positional arguments.
 * @param {string[]} argv - arguments after the command.
 * @returns {{ positionals: string[], options: Record<string, string> }} parsed values.
 */
function parseOptions(argv) {
  const positionals = []
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === undefined) continue
    if (!token.startsWith('--')) {
      positionals.push(token)
      continue
    }
    const [key, inline] = token.slice(2).split('=', 2)
    if (!key) throw new UsageError('选项格式错误')
    const next = argv[index + 1]
    const value = inline ?? (next !== undefined && !next.startsWith('--') ? next : '')
    options[key] = value
    if (inline === undefined && value !== '') index += 1
  }
  return { positionals, options }
}

/**
 * List the OCR models the local runtime can serve.
 * @returns {Promise<void>}
 */
async function listModels() {
  const { status, text } = await send('GET', '/api/invoices/ocr-models', { accept: 'application/json' })
  const body = parseBody(text)
  if (status < 200 || status >= 300) throw new UsageError(explain(status, body))
  process.stdout.write(`${JSON.stringify(body ?? {})}\n`)
}

/**
 * Extract text, tables and layout from one image or PDF.
 * @param {string[]} argv - command arguments.
 * @returns {Promise<void>}
 */
async function extract(argv, defaultModel) {
  const { positionals, options } = parseOptions(argv)
  const target = positionals[0]
  if (target === undefined) throw new UsageError(USAGE)
  const path = resolve(process.cwd(), target)
  const info = await stat(path).catch(() => undefined)
  if (info === undefined || !info.isFile()) throw new UsageError(`找不到文件：${target}`)
  const extension = path.split('.').pop()?.toLowerCase() ?? ''
  const mediaType = ALLOWED_EXTENSIONS.get(extension)
  if (mediaType === undefined) {
    throw new UsageError(`不支持的文件类型：${extension || 'unknown'}（支持 pdf、png、jpg、jpeg）`)
  }
  if (info.size === 0) throw new UsageError('文件内容为空')
  if (info.size > MAX_FILE_BYTES) throw new UsageError('文件超过 10MB 上限')

  const outputs = options.outputs ?? 'text'
  const model = options.model ?? defaultModel ?? 'auto'
  const data = await readFile(path)
  const boundary = `----vhocr${randomBytes(12).toString('hex')}`
  const safeName = basename(path).replace(/["\r\n]/g, '_')
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\n`
      + `Content-Type: ${mediaType}\r\n\r\n`,
      'utf8',
    ),
    data,
    Buffer.from(
      `\r\n--${boundary}\r\nContent-Disposition: form-data; name="outputs"\r\n\r\n${outputs}\r\n`
      + `--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\n${model}\r\n`
      + `--${boundary}--\r\n`,
      'utf8',
    ),
  ])
  const { status, text } = await send('POST', '/api/documents/extract', {
    accept: 'application/json',
    'content-type': `multipart/form-data; boundary=${boundary}`,
    'content-length': body.length,
  }, body)
  const parsed = parseBody(text)
  if (status < 200 || status >= 300) throw new UsageError(explain(status, parsed))
  if (parsed === undefined || typeof parsed === 'string') {
    throw new UsageError(`V-Lens 返回了无法解析的响应（HTTP ${String(status)}）`)
  }
  process.stdout.write(`${JSON.stringify(parsed)}\n`)
}

try {
  const [command, ...rest] = process.argv.slice(2)
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(`${USAGE}\n`)
  } else {
    const settings = await readLocalSettings()
    if (!settings.localCompute) {
      throw new UsageError('本地算力（V-Lens）未开启，请先在 设置 → 模型 → 本地 OCR 中打开本地算力开关')
    }
    if (command === 'models') {
      await listModels()
    } else if (command === 'extract') {
      await extract(rest, settings.model)
    } else {
      throw new UsageError(`未知命令：${command}\n${USAGE}`)
    }
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`)
  process.exitCode = 1
}
