import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { rememberTokens } from './vos-token-store.mjs'

test('MROffice requests through the office capability use the selected tenant identity', async (t) => {
  const seen = []
  const writer = createServer((request, response) => {
    seen.push({ method: request.method, path: request.url, headers: request.headers })
    request.resume()
    response.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'fixture-session' })
    response.end('{}')
  })
  await new Promise((resolve) => writer.listen(0, '127.0.0.1', resolve))
  t.after(() => { writer.closeAllConnections(); writer.close() })
  process.env.VH_MROFFICE_MCP_URL = `http://127.0.0.1:${writer.address().port}/mcp`
  const { handleOfficeEgress } = await import('./office.mjs')
  const gateway = createServer((request, response) => { void handleOfficeEgress('fixture-tenant', request, response) })
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve))
  t.after(() => { gateway.closeAllConnections(); gateway.close() })
  const root = `http://127.0.0.1:${gateway.address().port}`
  assert.equal((await fetch(root + '/mroffice/mcp', { method: 'POST' })).status, 401)
  rememberTokens('fixture-tenant', { access: 'tenant-token', expiresAt: Date.now() + 600_000 })
  const answer = await fetch(root + '/mroffice/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer supplied-by-agent', 'mcp-session-id': 'known-session' },
    body: '{}',
  })
  assert.equal(answer.status, 200)
  assert.equal(answer.headers.get('mcp-session-id'), 'fixture-session')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].path, '/mcp')
  assert.equal(seen[0].headers.authorization, 'Bearer tenant-token')
  assert.equal(seen[0].headers['mcp-session-id'], 'known-session')
  assert.equal((await fetch(root + '/mroffice/mcp?other=1', { method: 'POST' })).status, 403)
})
