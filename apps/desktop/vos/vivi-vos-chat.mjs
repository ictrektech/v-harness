import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const normalized = value => String(value).trim().toLowerCase().replace(/^\/?(?:v1\/)?/, '').replaceAll('-', '_');

/** Model kinds that cannot serve a Session request. */
const NON_CHAT_KINDS = new Set(['embedding', 'rerank', 'tts', 'asr', 'ocr', 'image_generation', 'video_structure', 'decision']);

const THINKING_ORDER = ['off', 'on', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

function schedulerReasoning(row, api) {
  const prefix = String(row.upstream_id ?? '');
  const ollama = prefix.startsWith('v-scheduler/ollama-') || prefix.startsWith('ollama-node-') || row.upstream_source === 'ollama-node';
  const control = row.reasoning_control;
  const choices = control?.format === 'openai' && api !== 'anthropic-messages'
    ? THINKING_ORDER.filter(level => {
      const wire = control.efforts?.[level];
      return wire === null ? level === 'off' : typeof wire === 'string' && /^\S{1,32}$/.test(wire);
    })
    : [];
  // Ollama 的档位以实际能力声明为准，旧目录或非思考模型不能继承型号猜测的档位。
  if (!choices.some(level => level !== 'off')) {
    return ollama ? { values: ['off'], map: '{}' } : undefined;
  }
  const values = choices.filter(level => level !== control.default);
  if (choices.includes(control.default)) values.push(control.default);
  const map = choices.reduceRight((fallback, level) => {
    const wire = control.efforts[level];
    const fields = wire === null ? {} : api === 'openai-responses'
      ? { reasoning: { effort: wire } }
      : { reasoning_effort: wire };
    return `reasoningLevel == ${JSON.stringify(level)} ? ${JSON.stringify(fields)} : (${fallback})`;
  }, '{}');
  return { values, map };
}

/** Select a supported wire API from declared endpoints, then capabilities. */
export function schedulerModels(payload) {
  if (!payload || !Array.isArray(payload.models)) throw new Error('Invalid V-Scheduler model catalog');
  return payload.models.flatMap(row => {
    const endpoints = (row.endpoints ?? []).map(normalized);
    const capabilities = (row.capabilities ?? []).map(normalized);
    const kind = normalized(row.kind);
    // OCR, embedding, rerank, speech and media models belong to their own
    // settings; the conversation model picker must not offer them.
    if (NON_CHAT_KINDS.has(kind)) return [];
    const upstream = `${row.upstream_id ?? ''} ${row.upstream_name ?? ''} ${row.upstream_source ?? ''}`.toLowerCase();
    if (upstream.includes('v-lens') || upstream.includes('ocr')) return [];
    // The scheduler's auto chat route also advertises OCR.
    const auto = (row.qualified ?? row.id) === 'auto' && kind === 'chat';
    if (!auto && (capabilities.includes('ocr') || endpoints.includes('ocr'))) return [];
    let api;
    if (endpoints.some(e => ['chat', 'chat/completions', 'chat_completions'].includes(e))) api = 'openai-chat-completions';
    else if (endpoints.some(e => ['responses', 'response'].includes(e))) api = 'openai-responses';
    else if (endpoints.some(e => ['messages', 'message', 'anthropic_messages', 'anthropic/messages'].includes(e))) api = 'anthropic-messages';
    else if (endpoints.some(e => ['completions', 'completion'].includes(e))) api = 'text-completions';
    else if (!endpoints.length && (capabilities.some(c => ['chat', 'completion', 'completions', 'generate', 'generation', 'tools', 'thinking'].includes(c))
      || !capabilities.length && ['chat', 'completion', 'completions'].includes(normalized(row.kind)))) api = 'openai-chat-completions';
    // An upstream-routed model of undeclared kind is still a chat model: the
    // scheduler answers it through its upstream, so inference works even
    // though neither endpoints nor capabilities say anything usable.
    else if (!endpoints.length && !capabilities.length && normalized(row.kind) === 'unknown' && row.upstream_id) api = 'openai-chat-completions';
    const id = row.qualified ?? row.id;
    if (!api || typeof id !== 'string' || !id) return [];
    const reasoningLevel = schedulerReasoning(row, api);
    return [{ id, name: row.name ?? id, api, vision: capabilities.includes('vision'), ...(reasoningLevel ? { reasoningLevel } : {}) }];
  });
}


const schedulerGateway = '/api/com.ictrek.v-scheduler';
const operations = new Map([
  ['/chat/completions', 'openai-chat-completions'],
  ['/responses', 'openai-responses'],
  ['/messages', 'anthropic-messages'],
]);

export function createDesktopChatRoute(request) {
  async function catalog(host, signal) {
    const upstream = await request(host, schedulerGateway + '/api/v1/models', { signal });
    if (!upstream.ok) throw new Error('Could not load the V-Scheduler catalog.');
    return schedulerModels(await upstream.json());
  }

  return async (req, res, hosts, reply) => {
    if (req.method === 'GET' && req.url === '/v1/chat/providers') {
      const data = await Promise.all(hosts.map(async (host) => ({
        id: host.id, name: [host.name, host.username].filter(Boolean).join(' · '), models: await catalog(host).catch(() => null),
      })));
      return reply(200, { data });
    }
    const match = /^\/_vivicode\/scheduler\/([0-9a-f-]{36})\/v1(\/(?:chat\/completions|responses|messages))$/u.exec(req.url.split("?", 1)[0]);
    if (req.method !== 'POST' || !match) return reply(404, { error: 'Unknown V-Scheduler model route.' });
    const [, hostId, operation] = match;
    const host = hosts.find((entry) => entry.id === hostId);
    if (!host) return reply(404, { error: 'The selected VOS host was removed.' });

    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.byteLength;
      if (size > 16 * 1024 * 1024) return reply(413, { error: 'V-Scheduler request exceeds the size limit.' });
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    let input;
    try {
      input = JSON.parse(body);
    } catch {
      return reply(400, { error: 'V-Scheduler request body must be valid JSON.' });
    }
    if (!(await catalog(host, controller.signal)).some((model) => model.id === input?.model && model.api === operations.get(operation))) {
      return reply(404, { error: 'The model or protocol is unavailable on the selected VOS host.' });
    }
    const headers = { 'content-type': 'application/json' };
    // Auto pins tool continuations to the backend chosen on the first request.
    const session = req.headers['x-session-id'];
    if (input.model === 'auto' && typeof session === 'string' && session.trim()) {
      headers['x-vscheduler-session-id'] = createHash('sha256')
        .update(JSON.stringify([host.id, session])).digest('hex');
    }
    const anthropicVersion = req.headers['anthropic-version'];
    if (typeof anthropicVersion === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(anthropicVersion)) {
      headers['anthropic-version'] = anthropicVersion;
    }
    const upstream = await request(host, schedulerGateway + '/v1' + operation, {
      method: 'POST', headers, body, signal: controller.signal,
    });
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' });
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res);
    else res.end();
  };
}
