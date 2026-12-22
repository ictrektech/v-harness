/**
 * Cookie-preserving HTTP transport for the VOS host's own origin.
 *
 * Electron's `session.fetch` adds `Sec-Fetch-Site: none`, which the gateway's
 * VOS operations route refuses, and its cookie store cannot pin one host
 * certificate without sharing a browser partition. This transport keeps its
 * own cookie jar per VOS host and verifies the saved certificate fingerprint.
 */

import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { Readable } from 'node:stream'

function jarKey(host) {
  return JSON.stringify([host.id, host.origin, host.username, host.password ?? ''])
}

function parseSetCookie(line) {
  const parts = line.split(';')
  const first = parts[0]
  const equals = first.indexOf('=')
  if (equals <= 0) return undefined
  const name = first.slice(0, equals).trim()
  const value = first.slice(equals + 1).trim()
  const attributes = new Map()
  for (const part of parts.slice(1)) {
    const index = part.indexOf('=')
    const key = (index < 0 ? part : part.slice(0, index)).trim().toLowerCase()
    attributes.set(key, index < 0 ? '' : part.slice(index + 1).trim())
  }
  const maxAge = attributes.get('max-age')
  const expired = maxAge !== undefined && Number.isFinite(Number(maxAge)) && Number(maxAge) <= 0
  return { name, value, expired }
}

/**
 * Create one transport that keeps cookies per VOS host and pins its TLS certificate.
 * @returns {(host: object, route: string, init?: { method?: string, headers?: Record<string, string>, body?: unknown, signal?: AbortSignal }) => Promise<Response>} transport.
 */
export function createVosHttpTransport() {
  /** @type {Map<string, Map<string, string>>} */
  const jars = new Map()

  function jarFor(host) {
    const key = jarKey(host)
    let jar = jars.get(key)
    if (jar === undefined) {
      jar = new Map()
      jars.set(key, jar)
    }
    return jar
  }

  function rememberCookies(host, lines) {
    if (!Array.isArray(lines)) return
    const jar = jarFor(host)
    for (const line of lines) {
      const cookie = parseSetCookie(line)
      if (cookie === undefined) continue
      if (cookie.expired || cookie.value === '') jar.delete(cookie.name)
      else jar.set(cookie.name, cookie.value)
    }
  }

  return function transport(host, route, init = {}) {
    const url = new URL(route, host.origin)
    if (url.origin !== host.origin) return Promise.reject(new Error('VOS route escaped the host origin'))
    if (init.signal?.aborted) return Promise.reject(init.signal.reason ?? new Error('Request aborted'))
    const headers = new Headers(init.headers ?? {})
    const jar = jarFor(host)
    if (jar.size > 0 && !headers.has('cookie')) {
      headers.set('cookie', [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; '))
    }
    const pin = typeof host.pin === 'string' && host.pin !== '' ? host.pin.toLowerCase() : undefined
    const protocol = url.protocol === 'http:' ? 'http:' : 'https:'
    const request = protocol === 'http:' ? httpRequest : httpsRequest
    const method = (init.method ?? 'GET').toUpperCase()
    const body = init.body === undefined
      ? undefined
      : typeof init.body === 'string' || Buffer.isBuffer(init.body) || init.body instanceof Uint8Array
        ? init.body
        : init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : undefined
    return new Promise((resolve, reject) => {
      const options = {
        method,
        headers: Object.fromEntries(headers.entries()),
        agent: false,
        signal: init.signal,
        ...(protocol === 'https:' && pin !== undefined ? { rejectUnauthorized: false } : {}),
      }
      const outgoing = request(url, options, response => {
        rememberCookies(host, response.headers['set-cookie'])
        const responseHeaders = new Headers()
        for (const [name, value] of Object.entries(response.headers)) {
          if (value === undefined) continue
          if (Array.isArray(value)) for (const item of value) responseHeaders.append(name, item)
          else responseHeaders.set(name, value)
        }
        const status = response.statusCode ?? 502
        const stream = status === 204 || status === 304 || method === 'HEAD' ? null : Readable.toWeb(response)
        if (stream === null) response.resume()
        resolve(new Response(stream, { status, headers: responseHeaders }))
      })
      outgoing.on('error', reject)
      const send = () => {
        if (protocol === 'https:' && pin !== undefined) {
          const socket = outgoing.socket
          const certificate = typeof socket?.getPeerCertificate === 'function' ? socket.getPeerCertificate(true) : undefined
          const raw = certificate?.raw
          const digest = raw === undefined ? '' : createHash('sha256').update(raw).digest('hex')
          if (digest !== pin) {
            outgoing.destroy(new Error('VOS certificate pin mismatch'))
            return
          }
        }
        if (body !== undefined) outgoing.write(body)
        outgoing.end()
      }
      if (protocol === 'https:' && pin !== undefined) {
        outgoing.once('socket', socket => {
          if (socket.connecting && typeof socket.once === 'function') socket.once('secureConnect', send)
          else send()
        })
      } else {
        send()
      }
    })
  }
}
