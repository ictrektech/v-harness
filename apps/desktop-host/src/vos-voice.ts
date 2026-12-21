/** V-Voice dictation through the Desktop V-Scheduler bridge. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-experimental-speech-to-text'
import type {
  SpeechInput,
  SpeechPreparation,
  SpeechPreparationState,
  SpeechProviderId,
  Transcript,
} from '@deepseek-ai/dsh-experimental-speech-to-text/types'

export const name = 'v-scheduler-speech'
export const inject = ['speechToText']

interface VoiceModel {
  readonly id: string
  readonly name: string
}

interface VoicePlacement {
  readonly deployment_id: string
  readonly executor_id: string
  readonly node_id: string
  readonly model_id: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Register V-Voice providers that talk to the local Desktop bridge.
 * @param ctx - Host context carrying the speech registry.
 */
export function apply(ctx: Context): void {
  const base = process.env.VH_SCHEDULER_URL
  const key = process.env.VH_SCHEDULER_KEY
  if (base === undefined || key === undefined || base === '' || key === '') return
  const lifetime = new AbortController()
  const listeners = new Set<() => void>()
  const placements = new Map<string, () => Promise<void>>()
  const languages = ['auto', 'zh', 'en', 'ja', 'ko', 'yue']
  const automaticId = 'v-scheduler-voice' as SpeechProviderId
  let modelCount = 0
  let state: SpeechPreparationState = { phase: 'checking', startedAt: Date.now() }
  let preparing: Promise<void> | undefined
  let preparationAbort: AbortController | undefined

  const update = (value: SpeechPreparationState): void => {
    state = value
    for (const listener of listeners) listener()
  }

  const get = async (path: string, signal: AbortSignal): Promise<unknown> => {
    const response = await fetch(base + path, { headers: { authorization: `Bearer ${key}` }, signal })
    if (!response.ok) {
      throw new Error(`V-Voice discovery failed (HTTP ${String(response.status)}). Check V-Voice and V-Scheduler on the connected VOS host.`)
    }
    return await response.json()
  }

  const models = async (signal: AbortSignal): Promise<VoiceModel[]> => {
    const payload = await get('/v1/audio/models', signal)
    if (!isRecord(payload) || !Array.isArray(payload.data)) return []
    return payload.data.flatMap((entry) => {
      if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '') return []
      return [{ id: entry.id, name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id }]
    })
  }

  const placementList = async (signal: AbortSignal): Promise<VoicePlacement[]> => {
    const payload = await get('/v1/audio/placements', signal)
    if (!isRecord(payload) || !Array.isArray(payload.items)) return []
    return payload.items.flatMap((entry) => {
      if (!isRecord(entry)) return []
      const fields = ['deployment_id', 'executor_id', 'node_id', 'model_id'] as const
      if (!fields.every(field => typeof entry[field] === 'string' && entry[field] !== '')) return []
      return [{
        deployment_id: entry.deployment_id as string,
        executor_id: entry.executor_id as string,
        node_id: entry.node_id as string,
        model_id: entry.model_id as string,
      }]
    })
  }

  const transcribe = async (input: SpeechInput, signal: AbortSignal, chosen?: VoicePlacement): Promise<Transcript> => {
    const timeout = AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(120_000)])
    const body = new FormData()
    if (chosen !== undefined) {
      const available = await placementList(timeout)
      if (!available.some(row => ['deployment_id', 'executor_id', 'node_id', 'model_id'].every(field => row[field as keyof VoicePlacement] === chosen[field as keyof VoicePlacement]))) {
        throw new Error('The selected V-Voice compute node is unavailable. Refresh recognition services and select an available node.')
      }
      body.set('deployment_id', chosen.deployment_id)
      body.set('executor_id', chosen.executor_id)
    } else {
      const available = await models(timeout)
      const model = available.find(item => /sensevoice/iu.test(item.id)) ?? available[0]
      if (model === undefined) {
        throw new Error('No automatic V-Voice ASR model is available. Select a prepared compute node or enable an ASR model in V-Voice.')
      }
      body.set('model', model.id)
      body.set('response_format', 'json')
    }
    body.set('file', new Blob([new Uint8Array(input.audio)], { type: 'audio/wav' }), 'recording.wav')
    if (input.language !== 'auto') body.set('language', input.language)
    const started = performance.now()
    const response = await fetch(base + (chosen === undefined ? '/v1/audio/transcriptions' : '/v1/audio/compute/transcriptions'), {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body,
      signal: timeout,
    })
    if (!response.ok) {
      throw new Error(`V-Voice transcription failed (HTTP ${String(response.status)}). Check the selected model, compute node, and scheduling resources.`)
    }
    const result: unknown = await response.json()
    if (!isRecord(result)) throw new Error('V-Voice returned an invalid transcription response.')
    if (chosen !== undefined && (
      result.node_id !== chosen.node_id
      || result.executor_id !== chosen.executor_id
      || result.deployment_id !== chosen.deployment_id
    )) {
      throw new Error('V-Voice returned a different execution placement. The transcription was rejected.')
    }
    const transcript = chosen === undefined ? result : result.transcription
    if (!isRecord(transcript) || typeof transcript.text !== 'string') {
      throw new Error('V-Voice returned an invalid transcription response.')
    }
    const wave = new DataView(input.audio.buffer, input.audio.byteOffset, input.audio.byteLength)
    const audioSeconds = input.audio.byteLength >= 44 ? (input.audio.byteLength - 44) / wave.getUint32(28, true) : 0
    return {
      text: transcript.text,
      audioSeconds: Number.isFinite(audioSeconds) ? audioSeconds : 0,
      inferenceSeconds: (performance.now() - started) / 1000,
    }
  }

  const prepare = (): void => {
    if (preparing !== undefined) return
    update({ phase: 'checking', startedAt: Date.now() })
    preparationAbort = new AbortController()
    const signal = AbortSignal.any([lifetime.signal, preparationAbort.signal, AbortSignal.timeout(15_000)])
    preparing = (async () => {
      const [automatic, roster] = await Promise.all([models(signal), placementList(signal)])
      modelCount = automatic.length
      const current = new Set<string>()
      for (const row of roster) {
        const id = `v-scheduler-voice/${encodeURIComponent(row.deployment_id)}/${encodeURIComponent(row.executor_id)}`
        current.add(id)
        if (placements.has(id)) continue
        placements.set(id, ctx.speechToText.register({
          info: { id: id as SpeechProviderId, name: `V-Voice · ${row.model_id} · ${row.node_id}`, location: 'cloud', languages },
          preparation: preparation(false),
          transcribe: async (input, transcribeSignal) => await transcribe(input, transcribeSignal, row),
        }))
      }
      for (const [id, remove] of placements) {
        if (current.has(id)) continue
        await remove()
        placements.delete(id)
      }
      if (modelCount === 0 && placements.size === 0) {
        throw new Error('No V-Voice ASR model or prepared compute node is available. Prepare a model in V-Voice, then retry.')
      }
      update({ phase: 'ready' })
    })().catch((error: unknown) => {
      if (!lifetime.signal.aborted) update({ phase: 'failed', message: errorMessage(error) })
    }).finally(() => {
      preparing = undefined
      preparationAbort = undefined
    })
  }

  const preparation = (automatic: boolean): SpeechPreparation => ({
    snapshot: () => automatic && state.phase === 'ready' && modelCount === 0
      ? { phase: 'failed', message: 'No automatic ASR model is available. Select a prepared V-Voice compute node.' }
      : state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    prepare: () => { prepare() },
    cancel: async () => {
      preparationAbort?.abort()
      await preparing
      update({ phase: 'cancelled' })
    },
  })

  ctx.effect(async () => {
    const remove = ctx.speechToText.register({
      info: { id: automaticId, name: 'V-Voice · V-Scheduler', location: 'cloud', languages },
      preparation: preparation(true),
      transcribe: async (input, signal) => await transcribe(input, signal),
    })
    const selection = ctx.speechToText.snapshot().selection
    if (selection.mode === 'auto' || selection.providerId === 'sensevoice-local') {
      try {
        await ctx.speechToText.configure({ providerId: automaticId })
      } catch (error) {
        console.warn('desktop speech: could not select V-Voice provider:', error)
      }
    }
    prepare()
    return async () => {
      lifetime.abort()
      await preparing
      await Promise.all([remove(), ...[...placements.values()].map(dispose => dispose())])
      placements.clear()
      listeners.clear()
    }
  }, 'v-scheduler-speech: V-Voice providers')
}
