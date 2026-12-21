/** VOS deployment adapter over the tenant's inference-only gateway capability. */
import type { Context } from '@deepseek-ai/cordis'
import { LlmError, resolveImageAttachmentAccess } from '@deepseek-ai/dsh-llm'
import type { LlmModelInfo, LlmResolvedModelInfo, PreparedAdapterCall } from '@deepseek-ai/dsh-llm'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { PiAiAdapter } from './adapter.ts'
import { authContextFrom, credentialStoreFrom } from './auth.ts'
import { resolveProfiles } from './config.ts'
import type { PiAiModelProfile } from './config.ts'
import type { PiAiModality } from './catalog.ts'

const ROUTES = [
  ['v-scheduler', 'openai-completions', '/v1'],
  ['v-scheduler-responses', 'openai-responses', '/v1'],
  ['v-scheduler-messages', 'anthropic-messages', ''],
  ['v-scheduler-completion', 'text-completions', '/text/v1'],
] as const

/** The catalog fields one discoverable V-Scheduler model must supply. */
interface SchedulerModelRow {
  readonly id: string
  readonly api: string
  readonly input: PiAiModality[]
  readonly name?: string
  readonly reasoningEfforts?: Record<string, unknown>
}

/**
 * One unvalidated JSON object, when the value is a non-array object.
 * @param value - still unvalidated catalog field.
 * @returns the same object as a plain record, or undefined.
 */
function plainRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/**
 * Narrow one element of the discovery catalog's `data` array.
 * @param value - one catalog element, still unvalidated.
 * @returns the usable descriptor, or undefined when the row is not one.
 */
function schedulerModelRow(value: unknown): SchedulerModelRow | undefined {
  const row = plainRecord(value)
  if (row === undefined) return undefined
  const { id, api, input } = row
  if (typeof id !== 'string' || typeof api !== 'string' || !Array.isArray(input)) return undefined
  const items: unknown[] = input
  const modalities = items.filter((item: unknown): item is PiAiModality => item === 'text' || item === 'image')
  if (modalities.length !== items.length) return undefined
  const efforts = plainRecord(row.reasoningEfforts)
  return {
    id,
    api,
    input: modalities,
    ...typeof row.name === 'string' ? { name: row.name } : {},
    ...efforts === undefined ? {} : { reasoningEfforts: efforts },
  }
}

/**
 * Register managed discovery when the VOS gateway supplies an inference capability.
 * @param ctx - Host context owning the adapter registration.
 * @returns the route IDs reserved by the VOS adapter.
 */
export function applyScheduler(ctx: Context): readonly string[] {
  const environment = launchEnvironmentOf(ctx)
  const base = environment.get('VH_SCHEDULER_URL')?.value
  if (!base) return []
  const key = environment.get('VH_SCHEDULER_KEY')?.value
  if (!key) throw new LlmError('V-Scheduler inference capability is missing', 'MISSING_CREDENTIAL')
  let profiles: ReturnType<typeof resolveProfiles> = new Map()
  let loaded = false
  let pending: Promise<void> | undefined
  const refresh = (): Promise<void> => {
    if (pending) return pending
    pending = (async () => {
      const response = await fetch(`${base}/v1/models`, {
        headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000),
      })
      if (!response.ok) throw new LlmError(`V-Scheduler model discovery: HTTP ${response.status}`, 'DISCOVERY_FAILED')
      const payload: unknown = await response.json()
      if (!payload || typeof payload !== 'object' || !('data' in payload) || !Array.isArray(payload.data)) {
        throw new LlmError('Invalid V-Scheduler model catalog', 'DISCOVERY_FAILED')
      }
      const models = new Map<string, PiAiModelProfile[]>()
      const catalog: unknown[] = payload.data
      for (const value of catalog) {
        const row = schedulerModelRow(value)
        if (row === undefined || !ROUTES.some(([, api]) => api === row.api)) {
          throw new LlmError('Invalid V-Scheduler model descriptor', 'DISCOVERY_FAILED')
        }
        const group = models.get(row.api) ?? []
        const efforts = row.reasoningEfforts
        const model: PiAiModelProfile = { id: row.id, name: row.name ?? row.id, input: [...row.input] }
        if (row.api === 'openai-completions' && efforts !== undefined
          && efforts.off === 'none' && efforts.low === 'low' && efforts.high === 'high' && efforts.max === 'max') {
          model.reasoningEfforts = { off: 'none', low: 'low', high: 'high', max: 'max' }
          model.compat = { supportsDeveloperRole: false, supportsReasoningEffort: true, thinkingFormat: 'openai' }
        }
        group.push(model)
        models.set(row.api, group)
      }
      profiles = resolveProfiles(Object.fromEntries(ROUTES.flatMap(([provider, api, suffix]) => models.get(api)?.length ? [[provider, {
        displayName: 'V-Scheduler', api: api === 'text-completions' ? 'openai-completions' : api,
        baseURL: `${base}${suffix}`, apiKeyEnv: 'VH_SCHEDULER_KEY', models: models.get(api) ?? [],
        ...api === 'openai-completions' || api === 'text-completions' ? { compat: { supportsStore: false } } : {},
      }]] : [])))
      loaded = true
    })().finally(() => { pending = undefined })
    return pending
  }
  class SchedulerAdapter extends PiAiAdapter {
    override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
      await refresh()
      return profiles.has(provider) ? super.listModels(provider) : []
    }
    override async resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
      if (!loaded) await refresh()
      return super.resolveModel(provider, model, signal)
    }
    override async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
      await refresh()
      return super.prepareCall(provider, model, signal)
    }
  }
  const adapter = new SchedulerAdapter({
    profiles: () => profiles,
    resolveApiKey: () => Promise.resolve(key),
    defaultReasoning: model => model.thinkingLevelMap?.high === 'high' ? 'high' : undefined,
    auth: { credentials: credentialStoreFrom(ctx), authContext: authContextFrom(ctx) },
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
      attachments, path => ctx.get('fs')?.processPathFromHostPath(path), ref,
    ),
  })
  const providers = ROUTES.map(([provider]) => provider)
  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    // The desktop VOS loopback bridge pins auto-model tool continuations to one V-Scheduler backend.
    if (process.env.DSH_DESKTOP_FLAVOR === 'vos' && request.sessionId !== undefined && request.provider.startsWith('v-scheduler')) {
      headers.set('x-session-id', String(request.sessionId))
    }
    return next()
  })
  ctx.llm.registerAdapter(providers, adapter)
  return providers
}
