import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { schedulerModels } from './vivi-vos-chat.mjs';
import { sessionIdOf } from './vivi-vos-session-hosts.mjs';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_CHAT_BYTES = 16 * 1024 * 1024;
const routePrefix = '/api/com.ictrek.v-scheduler';
const transcriptionPath = '/v1/audio/transcriptions';

const hostLabel = host => [host.name, host.username, host.origin && new URL(host.origin).host].filter(Boolean).join(' · ');

const dshApi = api => ({
  'openai-chat-completions': 'openai-completions',
  'openai-responses': 'openai-responses',
  'anthropic-messages': 'anthropic-messages',
  'text-completions': 'text-completions',
}[api] ?? null);

function schedulerAsrModels(catalog) {
  if (!Array.isArray(catalog?.models)) throw new Error('Invalid V-Scheduler model catalog.');
  return catalog.models.flatMap(({ id, qualified, name, kind, endpoints, capabilities, upstream_id }) => {
    const methods = Array.isArray(endpoints) ? endpoints.map(entry => String(entry).replace(/^\/?(?:v1\/)?/, '').toLowerCase()) : [];
    const kinds = [kind, ...(Array.isArray(capabilities) ? capabilities : [])].map(entry => String(entry).toLowerCase());
    const isVoice = upstream_id === 'app-v-voice'
      ? methods.includes('audio/transcriptions')
      : methods.includes('audio/transcriptions') && !methods.length;
    if (!isVoice && !(methods.includes('audio/transcriptions') && kinds.some(entry => ['asr', 'transcription'].includes(entry)))) return [];
    const qualifiedId = qualified ?? id;
    return typeof qualifiedId === 'string' && qualifiedId ? [{ id: qualifiedId, name: name || qualifiedId }] : [];
  });
}

function schedulerVoiceModels(catalog) {
  if (!Array.isArray(catalog?.models)) throw new Error('Invalid V-Scheduler model catalog.');
  return catalog.models.filter(row => typeof row.id === 'string' && row.upstream_id === 'app-v-voice'
    && Array.isArray(row.endpoints) && row.endpoints.some(endpoint => String(endpoint).replace(/^\/?(?:v1\/)?/, '').toLowerCase() === 'audio/transcriptions'))
    .flatMap(row => {
      const id = row.qualified ?? row.id;
      return typeof id === 'string' && id.length <= 460 && id ? [{ id, name: row.name ?? id }] : [];
    });
}

async function audioForm(req) {
  const contentType = req.headers['content-type'] || '';
  if (!contentType.startsWith('multipart/form-data;')) throw new Error('Audio must be submitted as multipart form data.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_AUDIO_BYTES) throw new Error('Audio exceeds the transcription size limit.');
    chunks.push(chunk);
  }
  return new Response(Buffer.concat(chunks), { headers: { 'content-type': contentType } }).formData();
}

async function readJsonBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_CHAT_BYTES) throw new Error('V-Scheduler request exceeds the size limit.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function splitHostModel(model) {
  if (typeof model !== 'string') return null;
  const separator = model.indexOf(':');
  if (separator <= 0) return null;
  return { hostId: model.slice(0, separator), model: model.slice(separator + 1) };
}

export async function startVosAsrBridge({ reservedPorts, hosts, request, hostForSession }) {
  const key = randomBytes(32).toString('hex');
  const catalogs = new Map();
  const placements = new Map();
  const readCatalog = async (host) => {
    const previous = catalogs.get(host.id);
    if (previous && previous.host === host.origin && previous.until > Date.now()) return previous.pending;
    const pending = (async () => {
      const response = await request(host, routePrefix + '/api/v1/models');
      if (!response.ok) throw new Error('V-Scheduler model discovery failed.');
      return response.json();
    })();
    catalogs.set(host.id, { host: host.origin, until: Date.now() + 30_000, pending });
    try { return await pending; }
    catch (error) {
      if (catalogs.get(host.id)?.pending === pending) catalogs.delete(host.id);
      throw error;
    }
  };
  const readModels = async (host) => schedulerModels(await readCatalog(host));
  const readVoiceModels = async (host) => schedulerVoiceModels(await readCatalog(host));
  const readPlacements = async (host) => {
    const response = await request(host, routePrefix + '/api/v1/voice/compute/placements');
    if (response.status === 404) return [];
    if (!response.ok) throw new Error('V-Voice compute discovery failed.');
    const payload = await response.json();
    const items = Array.isArray(payload?.items) ? payload.items : [];
    return items.filter(row => row.task_type === 'voice.transcribe'
      && ['deployment_id', 'executor_id', 'node_id', 'model_id'].every(name =>
        typeof row[name] === 'string' && row[name].length > 0 && row[name].length <= 256))
      .map(({ deployment_id, executor_id, node_id, model_id }) => ({ deployment_id, executor_id, node_id, model_id }));
  };
  const available = async () => (await hosts()).filter(host => host.password);
  const origin = () => 'http://127.0.0.1:' + server.address().port;

  async function forwardDialect(req, res, host, operation, input, reply) {
    const headers = { 'content-type': 'application/json' };
    const session = req.headers['x-session-id'];
    if (input.model === 'auto' && typeof session === 'string' && session.trim()) {
      headers['x-vscheduler-session-id'] = createHash('sha256')
        .update(JSON.stringify([host.id, session])).digest('hex');
    }
    const version = req.headers['anthropic-version'];
    if (typeof version === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(version)) headers['anthropic-version'] = version;
    const beta = req.headers['anthropic-beta'];
    if (typeof beta === 'string' && beta.length <= 1024) headers['anthropic-beta'] = beta;
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const upstream = await request(host, routePrefix + '/v1' + operation, {
      method: 'POST', headers, body: JSON.stringify(input), signal: controller.signal,
    });
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' });
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res);
    else res.end();
    return reply;
  }

  async function forwardChatDsh(req, res, hostsList, path, reply) {
    const input = await readJsonBody(req);
    const selected = splitHostModel(input?.model);
    const host = selected ? hostsList.find(entry => entry.id === selected.hostId) : undefined;
    if (!host) return reply(404, { error: 'The selected VOS host was removed.' });
    const wire = { '/v1/chat/completions': 'openai-chat-completions', '/v1/responses': 'openai-responses', '/v1/messages': 'anthropic-messages' }[path];
    if (!(await readModels(host)).some(model => model.id === selected.model && model.api === wire)) {
      return reply(404, { error: 'The model or protocol is unavailable on the selected VOS host.' });
    }
    input.model = selected.model;
    return forwardDialect(req, res, host, path.slice('/v1'.length), input, reply);
  }

  async function forwardTextCompletion(input, res, host) {
    const model = typeof input.model === 'string' ? input.model : '';
    const prompt = input.messages.map(message => `${message.role}: ${typeof message.content === 'string' ? message.content : JSON.stringify(message.content)}\n`).join('') + 'assistant:';
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const upstream = await request(host, routePrefix + '/v1/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: input.stream, max_tokens: input.max_tokens ?? input.max_completion_tokens, temperature: input.temperature, top_p: input.top_p, stop: input.stop }),
      signal: controller.signal,
    });
    if (!upstream.ok) {
      res.writeHead(upstream.status, { 'content-type': 'application/json' });
      res.end(await upstream.text()); return;
    }
    const convert = (value, stream) => ({ ...value, object: stream ? 'chat.completion.chunk' : 'chat.completion', choices: value.choices.map(choice => ({
      index: choice.index, finish_reason: choice.finish_reason,
      [stream ? 'delta' : 'message']: { role: 'assistant', content: choice.text ?? '' },
    })) });
    if (!input.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(convert(await upstream.json(), false))); return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    let pending = '';
    const decoder = new TextDecoder();
    for await (const chunk of upstream.body) {
      pending += decoder.decode(chunk, { stream: true }).replaceAll('\r\n', '\n');
      let split;
      while ((split = pending.indexOf('\n\n')) !== -1) {
        const event = pending.slice(0, split); pending = pending.slice(split + 2);
        const data = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
        if (!data) continue;
        res.write(`data: ${data === '[DONE]' ? data : JSON.stringify(convert(JSON.parse(data), true))}\n\n`);
      }
    }
    res.end();
  }

  const mcpInitBodies = new Map();
  const mcpUpstreams = new Map();
  const mcpKey = (hostId, sessionId) => hostId + ':' + sessionId;
  function rememberMcpSession(sessionId, body) {
    if (mcpInitBodies.size >= 256 && !mcpInitBodies.has(sessionId)) mcpInitBodies.delete(mcpInitBodies.keys().next().value);
    mcpInitBodies.set(sessionId, body);
  }
  function mcpInitBody(sessionId) { return mcpInitBodies.get(sessionId); }
  function rememberMcpUpstream(hostId, clientSessionId, upstreamSessionId) {
    if (mcpUpstreams.size >= 256 && !mcpUpstreams.has(mcpKey(hostId, clientSessionId))) mcpUpstreams.delete(mcpUpstreams.keys().next().value);
    mcpUpstreams.set(mcpKey(hostId, clientSessionId), upstreamSessionId);
  }
  function mcpUpstream(hostId, clientSessionId) { return mcpUpstreams.get(mcpKey(hostId, clientSessionId)); }
  function forgetMcpUpstream(hostId, clientSessionId) { mcpUpstreams.delete(mcpKey(hostId, clientSessionId)); }
  async function openMcpUpstream(host, route, clientSessionId, initText, signal) {
    const init = await request(host, route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: Buffer.from(initText), signal, timeoutMs: 15000,
    });
    const upstreamSession = init.headers.get('mcp-session-id');
    await init.body?.cancel().catch(() => {});
    if (!upstreamSession) return undefined;
    const initialized = await request(host, route, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'mcp-session-id': upstreamSession,
      },
      body: Buffer.from(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })),
      signal, timeoutMs: 15000,
    });
    await initialized.body?.cancel().catch(() => {});
    rememberMcpUpstream(host.id, clientSessionId, upstreamSession);
    return upstreamSession;
  }
  async function sendMcpUpstream(res, upstream, clientSessionId) {
    const outgoing = { 'cache-control': 'no-store' };
    const contentType = upstream.headers.get('content-type');
    if (contentType) outgoing['content-type'] = contentType;
    const protocol = upstream.headers.get('mcp-protocol-version');
    if (protocol) outgoing['mcp-protocol-version'] = protocol;
    const session = clientSessionId ?? upstream.headers.get('mcp-session-id');
    if (session) outgoing['mcp-session-id'] = session;
    res.writeHead(upstream.status, outgoing);
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res);
    else res.end();
  }
  const server = createServer(async (req, res) => {
    function reply(status, body) {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    }
    try {
      const authorization = req.headers.authorization;
      if (authorization !== 'Bearer ' + key && req.headers['x-api-key'] !== key) {
        return reply(401, { error: 'Invalid desktop VOS authorization.' });
      }
      const path = req.url.split('?', 1)[0];

      if (path.startsWith('/__vh/mcphub/agent/')) {
        const rest = path.slice('/__vh/mcphub/agent'.length);
        if (!/^\/mcp(?:\/[\w.$~%-]+)*$/u.test(rest)) return reply(403, { error: 'route-not-allowed' });
        if (!['GET', 'HEAD', 'POST', 'DELETE'].includes(req.method)) return reply(405, { error: 'method-not-allowed' });
        const hostsList = await available();
        let host;
        try {
          host = hostForSession === undefined
            ? hostsList.at(-1)
            : await hostForSession(sessionIdOf(req.headers['x-dsh-session-id']));
        } catch (error) {
          if (error?.code === 'VOS_SESSION_HOST_UNAVAILABLE') return reply(409, { error: 'vos-host-unavailable', message: error.message });
          throw error;
        }
        if (!host) return reply(401, { error: 'vos-login-required', message: 'Connect a VOS host to use this feature.' });
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 16 * 1024 * 1024) return reply(413, { error: 'request-too-large' });
          chunks.push(chunk);
        }
        const headers = {};
        for (const name of ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version']) {
          const value = req.headers[name];
          if (typeof value === 'string' && value) headers[name] = value;
        }
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        const bodyText = chunks.length === 0 ? undefined : Buffer.concat(chunks).toString('utf8');
        const body = bodyText === undefined ? undefined : new Uint8Array(Buffer.from(bodyText));
        const route = '/app/com.ictrek.mcphub' + rest + query;
        let input;
        if (bodyText !== undefined) {
          try { input = JSON.parse(bodyText); } catch (_error) { input = undefined; }
        }
        const clientSessionId = typeof headers['mcp-session-id'] === 'string' && headers['mcp-session-id'] !== ''
          ? headers['mcp-session-id'] : undefined;
        const method = typeof input?.method === 'string' ? input.method : '';
        if (method === 'initialize' && bodyText !== undefined) {
          const initial = await request(host, route, {
            method: req.method, headers, body, signal: controller.signal, timeoutMs: 0,
          });
          const issued = initial.headers.get('mcp-session-id');
          if (issued) {
            rememberMcpSession(issued, bodyText);
            rememberMcpUpstream(host.id, issued, issued);
          }
          return await sendMcpUpstream(res, initial, issued ?? clientSessionId);
        }
        let upstreamSession = clientSessionId === undefined ? undefined : mcpUpstream(host.id, clientSessionId);
        if (clientSessionId !== undefined && upstreamSession === undefined) {
          const initText = mcpInitBody(clientSessionId);
          if (initText !== undefined) {
            upstreamSession = await openMcpUpstream(host, route, clientSessionId, initText, controller.signal);
          }
        }
        const forward = async () => {
          const forwardHeaders = { ...headers };
          if (upstreamSession !== undefined) forwardHeaders['mcp-session-id'] = upstreamSession;
          else if (clientSessionId === undefined) delete forwardHeaders['mcp-session-id'];
          return await request(host, route, {
            method: req.method, headers: forwardHeaders, ...(body === undefined ? {} : { body }),
            signal: controller.signal, timeoutMs: 0,
          });
        };
        let upstream = await forward();
        if (upstream.status === 404 && clientSessionId !== undefined && upstreamSession !== undefined) {
          await upstream.body?.cancel().catch(() => {});
          forgetMcpUpstream(host.id, clientSessionId);
          const initText = mcpInitBody(clientSessionId);
          if (initText !== undefined) {
            upstreamSession = await openMcpUpstream(host, route, clientSessionId, initText, controller.signal);
            upstream = await forward();
          }
        }
        if (req.method === 'DELETE' && clientSessionId !== undefined) forgetMcpUpstream(host.id, clientSessionId);
        return await sendMcpUpstream(res, upstream, clientSessionId);
      }

      if (req.method === 'GET' && path === '/v1/chat/providers') {
        const hostsList = await available();
        const data = await Promise.all(hostsList.map(async host => ({
          id: host.id, name: hostLabel(host),
          models: await readModels(host).then(models => models.map(model => ({
            id: model.id, name: model.name, api: model.api, vision: model.vision,
          }))).catch(() => null),
        })));
        return reply(200, { data });
      }

      if (req.method === 'POST' && path.startsWith('/_vivicode/scheduler/')) {
        const match = /^\/_vivicode\/scheduler\/([0-9a-f-]{36})\/v1(\/(?:chat\/completions|responses|messages))$/u.exec(path);
        if (!match) return reply(404, { error: 'Unknown V-Scheduler model route.' });
        const hostsList = await available();
        const host = hostsList.find(entry => entry.id === match[1]);
        if (!host) return reply(404, { error: 'The selected VOS host was removed.' });
        const input = await readJsonBody(req);
        const wire = { '/chat/completions': 'openai-chat-completions', '/responses': 'openai-responses', '/messages': 'anthropic-messages' }[match[2]];
        if (!(await readModels(host)).some(model => model.id === input?.model && model.api === wire)) {
          return reply(404, { error: 'The model or protocol is unavailable on the selected VOS host.' });
        }
        return forwardDialect(req, res, host, match[2], input, reply);
      }

      if (req.method === 'GET' && path === '/v1/models') {
        const hostsList = await available();
        const results = await Promise.allSettled(hostsList.map(async host => (await readModels(host)).flatMap(model => {
          const api = dshApi(model.api);
          if (api === null) return [];
          return [{ id: host.id + ':' + model.id, name: hostLabel(host) + ' · ' + model.name, api,
            input: model.vision ? ['text', 'image'] : ['text'] }];
        })));
        const rows = results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
        return reply(200, { data: rows });
      }

      if (req.method === 'POST' && ['/v1/chat/completions', '/v1/responses', '/v1/messages'].includes(path)) {
        return await forwardChatDsh(req, res, await available(), path, reply);
      }

      if (req.method === 'POST' && path === '/text/v1/chat/completions') {
        const body = await readJsonBody(req);
        const selected = splitHostModel(body?.model);
        const host = selected ? (await available()).find(entry => entry.id === selected.hostId) : undefined;
        if (!host) return reply(404, { error: 'The selected VOS host was removed.' });
        body.model = selected.model;
        return await forwardTextCompletion(body, res, host);
      }

      if (req.method === 'GET' && path === '/v1/audio/models') {
        const hostsList = await available();
        const results = await Promise.allSettled(hostsList.map(async host => (await readVoiceModels(host)).map(model => ({
          id: host.id + ':' + model.id,
          name: hostLabel(host) + ' · ' + model.name + (model.id === model.name ? '' : ' (' + model.id + ')'),
        }))));
        if (results.length && results.every(result => result.status === 'rejected')) {
          return reply(502, { error: 'No configured VOS host answered the V-Scheduler model request.' });
        }
        return reply(200, { data: results.flatMap(result => result.status === 'fulfilled' ? result.value : []) });
      }

      if (req.method === 'GET' && path === '/v1/audio/placements') {
        const hostsList = await available();
        placements.clear();
        const results = await Promise.allSettled(hostsList.map(async host => {
          const rows = await readPlacements(host);
          for (const row of rows) {
            const placementKey = row.deployment_id + ':' + row.executor_id;
            if (!placements.has(placementKey)) placements.set(placementKey, host);
          }
          return rows;
        }));
        if (results.length && results.every(result => result.status === 'rejected')) {
          return reply(502, { error: 'No configured VOS host answered the V-Voice compute discovery request.' });
        }
        const items = results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
        return reply(200, { items });
      }

      if (req.method === 'POST' && path === transcriptionPath) {
        const incoming = await audioForm(req);
        const selection = incoming.get('model');
        const separator = typeof selection === 'string' ? selection.indexOf(':') : -1;
        const host = separator > 0 ? (await available()).find(entry => entry.id === selection.slice(0, separator)) : null;
        if (!host) return reply(404, { error: 'The selected VOS host is unavailable.' });
        const model = selection.slice(separator + 1);
        if (!(await readVoiceModels(host)).some(entry => entry.id === model)) {
          return reply(404, { error: 'The selected ASR model is unavailable on this VOS host.' });
        }
        const file = incoming.get('file');
        if (!(file instanceof Blob) || file.size === 0) return reply(400, { error: 'The audio file is missing.' });
        const body = new FormData();
        body.set('file', file, 'recording.wav');
        body.set('model', model);
        for (const name of ['language', 'prompt', 'response_format']) {
          const value = incoming.get(name);
          if (typeof value === 'string' && value) body.set(name, value.slice(0, 2000));
        }
        const response = await request(host, routePrefix + transcriptionPath, { method: 'POST', body });
        if (!response.ok) return reply(response.status, { error: 'V-Scheduler transcription failed on ' + host.name + '.' });
        const result = await response.json();
        if (typeof result.text !== 'string') return reply(502, { error: 'V-Scheduler returned an invalid transcription.' });
        return reply(200, { text: result.text });
      }

      if (req.method === 'POST' && path === '/v1/audio/compute/transcriptions') {
        const incoming = await audioForm(req);
        const deployment = incoming.get('deployment_id');
        const executor = incoming.get('executor_id');
        const host = typeof deployment === 'string' && typeof executor === 'string'
          ? placements.get(deployment + ':' + executor) : undefined;
        if (!host) return reply(404, { error: 'The selected V-Voice compute node is unavailable.' });
        const file = incoming.get('file');
        if (!(file instanceof Blob) || file.size === 0) return reply(400, { error: 'The audio file is missing.' });
        const body = new FormData();
        body.set('file', file, 'recording.wav');
        body.set('deployment_id', deployment);
        body.set('executor_id', executor);
        for (const name of ['language', 'prompt', 'response_format']) {
          const value = incoming.get(name);
          if (typeof value === 'string' && value) body.set(name, value.slice(0, 2000));
        }
        const response = await request(host, routePrefix + '/api/v1/voice/compute/transcriptions', { method: 'POST', body });
        if (!response.ok) return reply(response.status, { error: 'V-Voice compute transcription failed.' });
        return reply(200, await response.json());
      }

      return reply(404, { error: 'Unknown desktop VOS route.' });
    } catch (error) {
      if (!res.headersSent && !res.destroyed) reply(502, { error: String(error?.message || 'Could not connect to the VOS host.') });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  server.unref();
  return {
    origin: origin(), key, invalidateModels: () => catalogs.clear(),
    close: () => { server.close(); catalogs.clear(); placements.clear(); },
  };
}
