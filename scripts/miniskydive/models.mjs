import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const wire = 'openai-chat-completions';
export function directModels(config, auth = {}) {
  const models = [];
  function add(provider, model, url, token) {
    if (!model || !url || url.includes('/_vivicode/scheduler/') || !/^https?:\/\//.test(url)) return;
    if (token !== String(token) || token.startsWith('{')) return;
    models.push({ id: JSON.stringify([provider, model, url]), label: provider + ' · ' + model, model, url, token });
  }
  for (const rule of config.config?.providerConfigRules?.providerRules ?? []) {
    const { api, access, personalModelIds, builtinModelIds, enabled } = rule.config;
    if (enabled === false || api?.type !== wire) continue;
    for (const id of new Set([...(personalModelIds ?? []), ...(builtinModelIds ?? [])])) add(rule.providerName || rule.providerId, id, api.baseUrl, access?.apiKey ?? '');
  }
  for (const [id, provider] of Object.entries({ ...config.provider, ...config.providers })) {
    if (provider.activation === 'disabled' || /anthropic|responses/.test(provider.package ?? provider.npm)) continue;
    if (config.disabled_providers?.includes(id) || (config.enabled_providers && !config.enabled_providers.includes(id))) continue;
    const options = provider.options ?? provider.settings ?? {};
    for (const [key, model] of Object.entries(provider.models ?? {})) {
      const inputs = model.modalities?.input ?? model.capabilities?.input;
      if (inputs && !inputs.includes('image')) continue;
      add(id, model.modelID ?? model.id ?? key, options.baseURL, options.apiKey ?? auth[id]?.key ?? '');
    }
  }
  return models;
}

export function schedulerModels(body, { origin, key }) {
  if (Array.isArray(body.data)) return body.data.flatMap(host =>
    (host.models ?? []).filter(m => m.api === wire && m.vision).map(m => ({
      id: host.id + ':' + m.id, label: host.name + ' · ' + m.name,
      model: m.id, url: origin + '/_vivicode/scheduler/' + host.id + '/v1', token: key,
    })));
  return Object.entries(body).flatMap(([id, p]) =>
    id.endsWith('-chat') && p.settings.baseURL.startsWith(origin + '/hosts/')
      ? Object.values(p.models).filter(m => m.capabilities.input.includes('image')).map(m => ({
          id: id + ':' + m.modelID, label: p.name + ' · ' + m.name, model: m.modelID,
          url: p.settings.baseURL, token: key,
        })) : []);
}

async function read(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return {}; }
}

export async function catalog(bridge, codeDir, providers) {
  const env = process.env;
  const dir = env.OPENCODE_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode');
  const direct = codeDir
    ? directModels(await read(env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE || join(codeDir, 'provider_config.json')))
    : directModels(providers ?? await read(env.OPENCODE_CONFIG || join(dir, 'opencode.json')),
        await read(join(env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'opencode', 'auth.json')));
  async function get(route) {
    if (!bridge) return {};
    const res = await fetch(bridge.origin + route, { headers: { authorization: 'Bearer ' + bridge.key },
      redirect: 'error', signal: AbortSignal.timeout(8000) });
    return res.ok ? res.json() : {};
  }
  const [chat, audio] = await Promise.all(['chat', 'audio'].map(kind =>
    get('/v1/' + kind + (kind === 'chat' ? '/providers' : '/models')).catch(() => ({}))));
  return { vision: [...direct, ...schedulerModels(chat, bridge ?? {})],
    speech: (audio.data ?? []).map(m => ({ id: m.id, label: m.name, model: m.id,
      url: bridge.origin + '/v1/audio/transcriptions', token: bridge.key })) };
}
