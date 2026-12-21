import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { Context } from '@deepseek-ai/cordis'
import SpeechToText from '@deepseek-ai/dsh-experimental-speech-to-text'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vosVoice from '../src/vos-voice.ts'

let server: Server
let base: string
const seen: { path: string; authorization: string | undefined }[] = []

beforeEach(async () => {
  seen.length = 0
  server = createServer((req, res) => {
    seen.push({ path: req.url ?? '', authorization: req.headers.authorization })
    if (req.url === '/v1/audio/models') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'v-voice/sensevoice', name: 'SenseVoice' }] }))
      return
    }
    if (req.url === '/v1/audio/placements') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ items: [] }))
      return
    }
    if (req.url === '/v1/audio/transcriptions') {
      req.resume()
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ text: 'hello' }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('server did not bind')
  base = `http://127.0.0.1:${String(address.port)}`
  vi.stubEnv('VH_SCHEDULER_URL', base)
  vi.stubEnv('VH_SCHEDULER_KEY', 'bridge-key')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  server.closeAllConnections()
})

it('registers V-Voice and transcribes through the scheduler bridge', async () => {
  const ctx = new Context()
  new SpeechToText(ctx, SpeechToText.Config({ defaultProvider: 'v-scheduler-voice', autoOrder: ['v-scheduler-voice'], language: 'auto' }))
  try {
    await ctx.plugin(vosVoice)
    await vi.waitFor(() => {
      const provider = ctx.speechToText.snapshot().providers.find(entry => entry.id === 'v-scheduler-voice')
      expect(provider?.preparation).toMatchObject({ phase: 'ready' })
    })
    const audio = new Uint8Array(144)
    new DataView(audio.buffer).setUint32(28, 16_000, true)
    const spec = ctx.speechToText.resolve({ audio, language: 'zh' })
    const transcript = await ctx.speechToText.transcribe(spec, new AbortController().signal)
    expect(transcript).toMatchObject({ text: 'hello', audioSeconds: 100 / 16_000 })
    expect(seen.map(entry => entry.path)).toEqual(['/v1/audio/models', '/v1/audio/placements', '/v1/audio/models', '/v1/audio/transcriptions'])
    expect(seen.every(entry => entry.authorization === 'Bearer bridge-key')).toBe(true)
  } finally {
    await ctx.fiber.dispose()
  }
})
