const appIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,149}$/;
const releasePattern = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,149}$/;

export function vosAppId(value) {
  if (typeof value !== 'string' || !appIdPattern.test(value)) throw new Error('Invalid VOS app ID.');
  return value;
}

function text(value, limit = 2000) {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

export async function vosAppStatus(call, id) {
  const query = new URLSearchParams({ app_id: vosAppId(id) });
  const { data } = await call('/v1000/app/status?' + query);
  const workflow = data.workflow;
  return {
    appId: data.app_id, state: data.state, version: data.version,
    error: text(data.last_error), taskId: workflow?.task_id,
    stage: workflow?.current_stage, status: workflow?.status,
  };
}

export async function vosStoreSearch(call, keyword) {
  const query = new URLSearchParams({ keyword: text(keyword, 100), page_size: '20' });
  const { data } = await call('/v1000/app-store/catalog/list_apps?' + query);
  return {
    sourceId: data.source_id, stale: data.cache_summary?.stale === true, total: data.total,
    apps: data.items.map(({ app_id, name, state, latest_version, upgradable, caps_compatible }) => ({
      appId: app_id, name, state, version: latest_version, upgradable, compatible: caps_compatible,
    })),
  };
}

function release(appId, version, sourceId) {
  if (typeof version !== 'string' || !releasePattern.test(version)) throw new Error('Invalid application version.');
  if (sourceId && (typeof sourceId !== 'string' || !appIdPattern.test(sourceId))) throw new Error('Invalid app store source.');
  return { app_id: vosAppId(appId), version, ...(sourceId ? { source_id: sourceId } : {}) };
}

export async function vosInstallOptions(call, { appId, version, sourceId }) {
  const selection = release(appId, version, sourceId);
  const [detail, volumes] = await Promise.all([
    call('/v1000/app-store/catalog/app_detail', { json: selection }),
    call('/v1000/nas/volumes/list', { json: { page_num: 1, page_size: 100 } }),
  ]);
  return {
    compatible: detail.data.caps_compatible,
    profiles: (detail.data.profiles ?? []).map(({ name, title, caps_compatible }) => ({
      name, title, compatible: caps_compatible,
    })),
    volumes: (volumes.data.items ?? []).filter((volume) => volume.state === 'Running')
      .map(({ uuid, name, nick_name }) => ({ id: uuid, name: nick_name || name || uuid })),
  };
}

export function vosLifecycleRequest(action, input) {
  if (action === 'restart' || action === 'uninstall') {
    return {
      path: '/v1000/app/' + action + '_async',
      json: { app_id: vosAppId(input.appId), ...(action === 'uninstall' ? { remove_data: false } : {}) },
    };
  }
  if (action !== 'install' && action !== 'upgrade') throw new Error('Invalid VOS application action.');
  const json = release(input.appId, input.version, input.sourceId);
  if (action === 'install') {
    if (typeof input.volumeId !== 'string' || !appIdPattern.test(input.volumeId)) throw new Error('Select an available storage volume.');
    if (!Array.isArray(input.profiles) || input.profiles.length > 30 || input.profiles.some((name) =>
      typeof name !== 'string' || !appIdPattern.test(name))) throw new Error('Invalid VOS profiles.');
    json.volume_id = input.volumeId;
    if (input.profiles.length) json.profiles = [...new Set(input.profiles)];
  }
  return { path: '/v1000/app-store/' + action + '_async', json };
}

export function vosTaskResult(data) {
  const status = data?.status;
  const failed = data?.result?.state === 'error';
  return {
    status: failed ? 'Failed' : status,
    stage: text(data?.current_stage, 200),
    error: text(data?.failure?.message ?? data?.result?.error_msg),
  };
}
