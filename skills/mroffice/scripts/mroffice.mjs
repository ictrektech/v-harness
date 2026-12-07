import { request } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'

const socketPath = process.env.VH_OFFICE_SOCK ?? join(homedir(), '.dsh', 'voffice.sock')
let session
let protocol
let id = 0

function rpc(method, params, notification = false) {
  const payload = JSON.stringify({ jsonrpc: '2.0', ...(!notification && { id: ++id }), method, params })
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath,
      path: '/mroffice/mcp',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
        ...(session && { 'mcp-session-id': session }),
        ...(protocol && { 'mcp-protocol-version': protocol }),
      },
    }, async (response) => {
      try {
        session = response.headers['mcp-session-id'] ?? session
        if (response.statusCode === 202) { response.resume(); resolve(); return }
        const chunks = []
        for await (const chunk of response) chunks.push(chunk)
        const answer = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (response.statusCode >= 400 || answer.error) throw new Error(answer.error?.message ?? answer.error ?? `HTTP ${response.statusCode}`)
        resolve(answer.result)
      } catch (error) {
        reject(error)
      }
    })
    req.setTimeout(120_000, () => req.destroy(new Error('MROffice request timed out')))
    req.on('error', reject)
    req.end(payload)
  })
}

async function close() {
  if (!session) return
  await new Promise((resolve) => {
    const req = request({
      socketPath, path: '/mroffice/mcp', method: 'DELETE',
      headers: { 'mcp-session-id': session, 'mcp-protocol-version': protocol },
    }, (response) => {
      response.resume()
      response.on('end', resolve)
      response.on('error', resolve)
    })
    req.setTimeout(5000, () => req.destroy())
    req.on('error', resolve)
    req.end()
  })
}

try {
  const [command, tool, args = '{}'] = process.argv.slice(2)
  if (command !== 'list' && (command !== 'call' || !tool)) {
    throw new Error('Usage: mroffice.mjs list | call TOOL [ARGUMENTS_JSON]')
  }
  const initialized = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'v-harness', version: '1' },
  })
  protocol = initialized.protocolVersion
  await rpc('notifications/initialized', {}, true)
  const result = command === 'list'
    ? await rpc('tools/list', {})
    : await rpc('tools/call', { name: tool, arguments: JSON.parse(args) })
  if (result.isError) process.exitCode = 1
  console.log(JSON.stringify(result))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await close()
}
