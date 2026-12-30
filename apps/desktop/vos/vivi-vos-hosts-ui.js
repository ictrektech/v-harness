const chinese = window.viviVos.chinese;
document.documentElement.lang = chinese ? 'zh-CN' : 'en';
if (window.viviVos.platform) document.documentElement.dataset.platform = window.viviVos.platform;
if (window.viviVos.standalone) document.documentElement.dataset.standalone = 'true';
const t = (en, zh) => chinese ? zh : en;
const byId = (id) => document.getElementById(id);
const form = byId('host-form');
const filter = byId('filter');
const notice = byId('notice');
const list = byId('hosts');
const save = byId('save-button');
for (const [id, en, zh] of [
  ['title', 'VOS hosts', 'VOS 主机'], ['add-title', 'Add or update a host', '添加或更新主机'],
  ['address-label', 'IP address or HTTPS URL', 'IP 地址或 HTTPS URL'], ['name-label', 'Name', '名称'],
  ['user-label', 'VOS username', 'VOS 用户名'], ['password-label', 'VOS password', 'VOS 密码'],
  ['web-label', 'HTTPS port for VOS and models', 'VOS 网页与模型端口（HTTPS）'],
  ['port-help','Use 1180 or its external mapping. SSH and internal HTTP are optional.', '默认 1180，远程填映射到 1180 的外部端口。无需开放 SSH 或内部 HTTP。'],
  ['ports-label','Optional diagnostics', '可选诊断端口'],
  ['ssh-auth-label','SSH authentication','SSH 认证方式'],
  ['ssh-none','Connect later','稍后连接'], ['ssh-pass','Password','密码'], ['ssh-key','Private key','私钥'],
  ['remember-label','Remember SSH access on this device','在本机记住 SSH 认证信息'],
  ['ssh-label','SSH port','SSH 端口'], ['ssh-user-label','SSH user','SSH 账号'],
  ['debug-label','Internal HTTP port','内部 HTTP 调试端口'],
  ['tls-label', 'Custom VOS certificate', '自定义 VOS 证书'], ['pin-label', 'Certificate SHA-256 fingerprint', '证书 SHA-256 指纹'],
  ['save-button', 'Connect', '连接'], ['hosts-title', 'Connected hosts', '已配置的主机'],
  ['filter-label', 'Find a host, app, or model', '查找主机、应用或模型'],
  ['nearby-title', 'Nearby VOS hosts', '附近的 VOS 主机'], ['scan-nearby', 'Refresh', '刷新'],
]) byId(id).textContent = t(en, zh);

let hosts = [];
const status = new Map();
const tasks = new Map();
const locale = chinese ? 'zh-CN' : 'en';
const request = (command, payload) => window.viviVos.request(command, payload);

function friendlyError(error) {
  const message = String(error.message).replace(/^Error invoking remote method .*?: Error: /, '');
  if (message.includes('VOS_TRUST_CANCELLED')) return t('Connection cancelled. Nothing was saved.', '已取消连接，未保存更改。');
  if (message.includes('VOS_LOGIN_REQUIRED')) return t('Enter your VOS password.', '请填写 VOS 密码。');
  if (message.includes('VOS_PORT_INVALID')) return t('Use a port between 1 and 65535.', '端口范围为 1 到 65535。');
  if (message.includes('VOS_SSH_FAILED')) return t('SSH unavailable or cancelled. Check the port, account and key.', 'SSH 未连接或已取消，请核对端口、账号和凭据。');
  if (message.includes('VOS_PIN_REENTER_PASSWORD')) return t('Re-enter the password after changing the fingerprint.', '更新指纹后，请重新输入密码。');
  if (/VOS_PIN_MISMATCH|ERR_INSECURE_RESPONSE|ERR_CERT_INVALID/.test(message)) {
    return t('Certificate mismatch. Verify the new fingerprint with your administrator before editing this host.',
      '主机证书不匹配，已阻止连接。请向管理员核实新指纹后再编辑主机。');
  }
  if (message.includes('ERR_CERT_')) return t('Check the VOS certificate and system clock.', '请检查 VOS 证书和系统时间。');
  if (/VOS HTTP 40[13]/.test(message)) return t('Check your VOS account and permissions.', '请检查 VOS 账号、密码和权限。');
  if (/AbortError|timeout|timed out/i.test(message)) return t('VOS did not respond in time. Check the connection and refresh.', 'VOS 响应超时，请检查网络后刷新。');
  if (message.includes('net::ERR_')) return t('Cannot reach VOS. Check the address, port and network.', '无法连接 VOS，请检查地址、端口和网络。');
  return message;
}

function localized(value, fallback) {
  if (typeof value === 'string') return value;
  return value?.[locale] || value?.en || Object.values(value || {}).find((label) => typeof label === 'string') || fallback;
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function actionButton(label, onClick, className) {
  const button = element('button', label, className);
  button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await onClick(); }
    catch (error) { (operationPanel.open ? byId('operation-status') : notice).textContent = friendlyError(error); }
    finally { button.disabled = false; }
  });
  return button;
}

function action(label, onClick, variant) {
  return actionButton(label, onClick, variant ? 'btn ' + variant : 'btn');
}

function menuAction(label, onClick, danger = false) {
  const button = actionButton(label, onClick, danger ? 'menu-item danger' : 'menu-item');
  button.setAttribute('role', 'menuitem');
  return button;
}

let openMenu;
function closeMenu() {
  if (!openMenu) return;
  openMenu.menu.hidden = true;
  openMenu.trigger.setAttribute('aria-expanded', 'false');
  openMenu = undefined;
}

function openMenuFor(wrap, menu, trigger) {
  const opening = menu.hidden;
  closeMenu();
  if (!opening) return;
  menu.hidden = false;
  trigger.setAttribute('aria-expanded', 'true');
  openMenu = { wrap, menu, trigger };
}

function overflowMenu(entries) {
  const wrap = element('div', undefined, 'menu-wrap');
  const menu = element('div', undefined, 'menu');
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  const trigger = element('button', '⋯', 'menu-trigger');
  trigger.type = 'button';
  trigger.setAttribute('aria-label', t('More actions', '更多操作'));
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    openMenuFor(wrap, menu, trigger);
  });
  for (const entry of entries) {
    if (entry === 'separator') {
      menu.append(element('div', undefined, 'menu-separator'));
      continue;
    }
    menu.append(menuAction(entry.label, async () => {
      closeMenu();
      await entry.onClick();
    }, entry.danger === true));
  }
  wrap.append(trigger, menu);
  return wrap;
}

document.addEventListener('click', (event) => {
  if (openMenu && !openMenu.wrap.contains(event.target)) closeMenu();
});

document.addEventListener('keydown', (event) => {
  if (!openMenu) return;
  if (event.key === 'Escape') {
    const trigger = openMenu.trigger;
    closeMenu();
    trigger.focus();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const items = [...openMenu.menu.querySelectorAll('.menu-item:not(:disabled)')];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next].focus();
  }
});

function itemName(app) {
  return localized(app.name, app.id);
}

function modelName(model) {
  return model.name || model.qualified || model.id || model.model_id || model.model || t('Unnamed model', '未命名模型');
}

async function refresh(host, refreshModels = false) {
  try { status.set(host.id, await request('probe', { id: host.id, refreshModels: refreshModels === true })); }
  catch (error) { status.set(host.id, { error: friendlyError(error) }); }
  render();
}

async function followTask(host, app, taskId) {
  for (let i = 0; i < 60 && hosts.some((entry) => entry.id === host.id); i++) {
    const task = await request('task', { id: host.id, taskId });
    const progress = [itemName(app), task.status, task.stage, task.error].filter(Boolean).join(' · ');
    tasks.set(host.id, progress);
    if (byId('operations').open) byId('operation-status').textContent = progress;
    render();
    if (['Completed', 'Failed', 'Canceled', 'Cancelled', 'TimedOut', 'Terminated'].includes(task.status)) {
      await refresh(host);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

async function runLifecycle(host, app, action, extra = {}) {
  const task = await request('lifecycle', { id: host.id, appId: app.id, action, ...extra });
  if (task?.task_id) await followTask(host, app, task.task_id);
}

const operationPanel = byId('operations');
const operationTitle = byId('operation-title');
const operationBody = byId('operation-body');
byId('close-operations').textContent = t('Close', '关闭');

function showOperation(title, ...content) {
  operationTitle.textContent = title;
  operationBody.replaceChildren(...content);
  byId('operation-status').textContent = '';
  if (!operationPanel.open) operationPanel.showModal();
}

async function showDiagnosis(host, app) {
  const current = await request('app-status', { id: host.id, appId: app.id });
  const summary = element('p', [current.version, current.state, current.status, current.stage].filter(Boolean).join(' · '));
  const diagnostic = current.error ? element('pre', current.error) : element('p',
    t('VOS has no recorded app error. Copy the diagnostic prompt into your current chat.',
      'VOS 暂无应用错误记录。可将诊断指令复制到当前对话。'));
  const assist = action(t('Copy a diagnostic prompt', '复制诊断指令'), async () => {
    await request('diagnostic-prompt', { id: host.id, appId: app.id });
    assist.textContent = t('Copied', '已复制');
  });
  showOperation(host.name + ' · ' + itemName(app), summary, diagnostic, assist);
}

async function configureInstall(host, app, sourceId) {
  const selection = { appId: app.id, version: app.version, sourceId };
  const options = await request('install-options', { id: host.id, ...selection });
  const volumeLabel = element('label', t('Storage volume', '存储卷'));
  const volume = element('select');
  const placeholder = element('option', t('Choose a volume', '选择存储卷'));
  placeholder.value = '';
  volume.append(placeholder);
  for (const entry of options.volumes) {
    const option = element('option', entry.name);
    option.value = entry.id;
    volume.append(option);
  }
  volumeLabel.append(volume);
  const profiles = element('div', undefined, 'profile-options');
  const selected = new Set();
  for (const profile of options.profiles) {
    const name = localized(profile.title, profile.name);
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.disabled = profile.compatible === false;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(profile.name);
      else selected.delete(profile.name);
    });
    const label = element('label');
    label.append(checkbox, name);
    profiles.append(label);
  }
  const install = action(t('Install', '安装'), () => runLifecycle(host, app, 'install',
    { version: app.version, sourceId, volumeId: volume.value, profiles: [...selected] }), 'primary');
  install.disabled = true;
  volume.addEventListener('change', () => { install.disabled = !volume.value || options.compatible === false; });
  const hint = element('p', options.compatible === false
    ? t('This release is incompatible with the host.', '此版本与主机不兼容。')
    : t('Select compatible profiles when required. Use the VOS portal for app-specific installation settings.',
      '应用要求配置档案时请选择兼容项。应用需要额外安装参数时可在 VOS 门户配置。'));
  showOperation(host.name + ' · ' + itemName(app), volumeLabel, profiles, hint, install);
}

async function openStore(host) {
  const keyword = element('input');
  keyword.placeholder = t('App name or ID', '应用名称或 ID');
  keyword.setAttribute('aria-label', keyword.placeholder);
  const results = element('div');
  const search = async () => {
    const catalog = await request('store', { id: host.id, keyword: keyword.value });
    const rows = element('ul', undefined, 'rows');
    for (const entry of catalog.apps) {
      const app = { id: entry.appId, name: entry.name, version: entry.version };
      const row = element('li', [itemName(app), app.version, entry.state].filter(Boolean).join(' · '));
      if (entry.compatible !== false && entry.state === 'not_installed') {
        row.append(action(t('Configure installation', '配置安装'), () => configureInstall(host, app, catalog.sourceId)));
      } else if (entry.compatible !== false && entry.upgradable) {
        row.append(action(t('Upgrade', '升级'), () => runLifecycle(host, app, 'upgrade',
          { version: app.version, sourceId: catalog.sourceId })));
      }
      rows.append(row);
    }
    const summary = t('Showing ' + catalog.apps.length + ' of ' + catalog.total, '显示 ' + catalog.apps.length + ' 项，共 ' + catalog.total + ' 项');
    const status = catalog.stale ? t(' · Cached catalog', ' · 缓存目录') : '';
    results.replaceChildren(element('p', summary + status), rows);
  };
  const form = element('form', undefined, 'actions');
  const submit = element('button', t('Search', '搜索'), 'btn primary');
  form.append(keyword, submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void search().catch((error) => { results.textContent = friendlyError(error); });
  });
  showOperation(host.name + ' · ' + t('App Store', '应用商店'), form, results);
  await search();
}

function checks(host) {
  const secret = element('input');
  secret.type = 'password';
  secret.autocomplete = 'off';
  secret.placeholder = t('SSH password or key passphrase', 'SSH 密码或私钥口令');
  const run = async (key, saved = false) => {
    const password = secret.value;
    secret.value = '';
    const ok = await request('check-ssh', { id: host.id, key, password, saved });
    hosts = await request('list');
    render();
    byId('operation-status').textContent = ok ? t('Connected for 15 minutes. Type @SSH in chat.', '已连接 15 分钟，可在当前对话输入 @SSH。') : t('Cancelled', '已取消');
  };
  const buttons = element('div', undefined, 'actions');
  if (host.sshUser) buttons.append(action(t('Connect with password','密码连接 SSH'), () => run(false)),
    action(t('Choose SSH key','选择 SSH 私钥'), () => run(true)));
  if (host.hasSavedSsh) buttons.append(
    action(t('Use saved SSH access', '使用已保存的 SSH 认证'), () => run(false,true)),
    action(t('Forget SSH access', '清除 SSH 认证'), async () => {
      hosts = await request('forget-ssh', {id:host.id});
      operationPanel.close();
      render();
    }));
  buttons.append(action('HTTP ' + host.debugPort + ' /ping', async () => {
      const result = await request('debug-ping', { id: host.id });
      byId('operation-status').textContent = result ? 'HTTP ' + result : t('Internal HTTP unreachable', '内部 HTTP 不可达');
    }));
  if (!host.sshUser) {
    showOperation(host.name, element('p', t('To enable SSH, edit the host and enter a system username under Optional diagnostics.', '如需启用 SSH，请编辑主机，在「可选诊断端口」中填写系统账号。')), buttons);
    return;
  }
  showOperation(host.sshUser + '@' + new URL(host.origin).hostname + ':' + host.sshPort,
    element('p', t('Connect for 15 minutes. Approve each command individually. SSH credentials are not saved.', 'SSH 连接保留 15 分钟，每条命令需单独确认。不保存 SSH 密码或私钥。')), secret, buttons);
  operationPanel.addEventListener('close', () => { secret.value = ''; }, {once:true});
}

function render() {
  closeMenu();
  const query = filter.value.trim().replace(/^@/, '').toLowerCase();
  const matches = (...values) => values.some((value) => String(value || '').toLowerCase().includes(query));
  const rows = [];
  for (const host of hosts) {
    const current = status.get(host.id);
    const whole = matches(host.name, host.origin, host.username);
    const apps = (current?.apps || []).filter((app) => whole || matches(app.id, itemName(app)));
    const models = (current?.models || []).filter((model) => whole || matches(modelName(model), model.qualified, model.id, model.kind));
    if (!whole && apps.length === 0 && models.length === 0) continue;
    const section = element('article', undefined, 'host');
    const header = element('div', undefined, 'host-header');
    const identity = element('div', undefined, 'host-identity');
    identity.append(element('h3', host.name || host.origin));
    const meta = [host.origin, host.username].filter(Boolean).join(' · ');
    if (meta) identity.append(element('p', meta, 'host-meta'));
    const statusLine = element('p', current?.error || (current?.online
      ? (current.signedIn ? t('Connected', '已连接') : t('Online · sign in to read apps', '在线 · 登录后可读取应用'))
      : t('Checking…', '检查中…')), 'host-status');
    statusLine.dataset.state = current?.error ? 'error' : current?.online ? (current.signedIn ? 'connected' : 'online') : 'checking';
    const entries = [
      { label: t('Open VOS', '打开 VOS'), onClick: () => request('portal', { id: host.id }) },
      { label: t('Reconnect', '重新连接'), onClick: async () => {
        hosts = await request('reconnect', { id: host.id });
        render();
        await refresh(host, true);
      } },
      { label: t('Refresh', '刷新'), onClick: () => refresh(host, true) },
      { label: t('Check ports', '检查端口'), onClick: () => checks(host) },
      { label: t('Edit', '编辑'), onClick: () => {
        resetForm();
        for (const key of ['origin', 'name', 'username', 'pin', 'sshUser', 'sshPort', 'debugPort']) form.elements[key].value = host[key] || '';
        form.elements.password.required = false;
        form.elements.webPort.value = new URL(host.origin).port || '443';
        form.elements.webPort.readOnly = true;
        form.elements.origin.readOnly = true;
        form.elements.username.readOnly = true;
        byId('cancel-edit').hidden = false;
        form.elements.name.focus();
      } },
    ];
    if (current?.signedIn) entries.push({ label: t('App Store', '应用商店'), onClick: () => openStore(host) });
    if (host.sshConnected) entries.push({ label: t('Disconnect SSH','断开 SSH'), onClick: async () => {
      hosts = await request('disconnect-ssh', {id:host.id});
      render();
    } });
    entries.push('separator');
    entries.push({ label: t('Remove', '移除'), danger: true, onClick: async () => {
      if (!window.confirm(t('Remove this saved VOS host?', '移除此已保存的 VOS 主机？'))) return;
      hosts = await request('delete', { id: host.id });
      status.delete(host.id);
      tasks.delete(host.id);
      render();
    } });
    const side = element('div', undefined, 'host-side');
    side.append(statusLine, overflowMenu(entries));
    header.append(identity, side);
    section.append(header);
    if (tasks.has(host.id)) section.append(element('p', tasks.get(host.id), 'host-task'));
    if (apps.length) {
      const details = element('details');
      details.open = Boolean(query);
      details.append(element('summary', t('Apps', '应用') + ' · ' + apps.length));
      const entries = element('ul', undefined, 'rows');
      for (const app of apps) {
        const row = element('li');
        row.append(element('span', [itemName(app), app.version, app.state].filter(Boolean).join(' · '), 'row-text'));
        row.append(overflowMenu([
          { label: t('Inspect', '排查'), onClick: () => showDiagnosis(host, app) },
          { label: t('Restart', '重启'), onClick: () => runLifecycle(host, app, 'restart') },
          { label: t('Uninstall', '卸载'), danger: true, onClick: () => runLifecycle(host, app, 'uninstall') },
        ]));
        entries.append(row);
      }
      details.append(entries);
      section.append(details);
    }
    if (models.length || current?.catalogError) {
      const details = element('details');
      details.open = Boolean(query);
      details.append(element('summary', 'V-Scheduler · ' + models.length));
      if (current?.catalogError) details.append(element('p', current.catalogError));
      const entries = element('ul', undefined, 'rows');
      for (const model of models) {
        const capabilities = Array.isArray(model.capabilities) ? model.capabilities.filter((capability) => typeof capability === 'string') : [];
        entries.append(element('li', [modelName(model), model.kind, ...capabilities].filter(Boolean).join(' · ')));
      }
      details.append(entries);
      section.append(details);
    }
    rows.push(section);
  }
  list.replaceChildren(...rows);
}

let selectedKey;
const chooseKey = byId('choose-key');
chooseKey.textContent = t('Choose private key file…', '选择私钥文件…');
chooseKey.addEventListener('click', async () => {
  chooseKey.disabled = true;
  try {
    const picked = await request('pick-ssh-key');
    if (picked && form.elements.sshAuth.value === 'key') {
      selectedKey = picked;
      byId('key-name').textContent = picked.name;
      form.elements.sshSecret.value = '';
      notice.textContent = '';
    }
  } catch (error) {
    notice.textContent = friendlyError(error);
  } finally {
    chooseKey.disabled = false;
  }
});
function authFields() {
  selectedKey = undefined;
  byId('key-field').hidden = form.elements.sshAuth.value !== 'key';
  byId('key-name').textContent = t('No file selected', '尚未选择文件');
  const method = form.elements.sshAuth.value;
  const connect = method !== 'later';
  byId('secret-field').hidden = byId('remember-field').hidden = !connect;
  byId('secret-label').textContent = method === 'key' ? t('Key passphrase (optional)','私钥口令（可选）') : t('SSH password','SSH 密码');
  form.elements.sshSecret.value = '';
  form.elements.sshSecret.required = method === 'password';
  form.elements.sshUser.required = connect;
  form.elements.remember.checked = false;
}
form.elements.sshAuth.addEventListener('change', authFields);
function resetForm() {
  form.reset();
  authFields();
  form.elements.password.required = true;
  form.elements.webPort.placeholder = '1180';
  form.elements.webPort.readOnly = false;
  form.elements.origin.readOnly = false;
  form.elements.username.readOnly = false;
  byId('cancel-edit').hidden = true;
}

form.elements.origin.addEventListener('input', () => {
  form.elements.webPort.placeholder = form.elements.origin.value.match(/:(\d+)\/?$/)?.[1] || '1180';
});
filter.addEventListener('input', render);
byId('cancel-edit').textContent = t('Cancel edit', '取消编辑');
byId('cancel-edit').addEventListener('click', resetForm);
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const keyId = selectedKey?.id;
  if (form.elements.sshAuth.value === 'key' && !keyId) {
    notice.textContent = t('Choose an SSH private key file first.', '请先选择 SSH 私钥文件。');
    chooseKey.focus();
    return;
  }
  save.disabled = true;
  notice.textContent = t('Connecting…', '连接中…');
  try {
    const {sshSecret, sshAuth, remember, ...data} = Object.fromEntries(new FormData(form));
    form.elements.sshSecret.value = '';
    form.elements.password.value = '';
    hosts = await request('save', data);
    resetForm();
    notice.textContent = '';
    render();
    const saved = hosts.at(-1);
    if (sshAuth !== 'later') {
      try {
        const connected = await request('check-ssh', {
          id: saved.id, password: sshSecret, key: sshAuth === 'key', keyId, remember: remember === 'on',
        });
        notice.textContent = connected ? t('Connected. Type @SSH in chat.', '已连接，在当前对话输入 @SSH。') : t('VOS saved. SSH cancelled.', 'VOS 已保存，SSH 已取消。');
        hosts = await request('list');
      } catch (error) {
        notice.textContent = t('VOS saved. ', 'VOS 已保存。') + friendlyError(error);
      }
    }
    await Promise.allSettled(hosts.map(refresh));
  } catch (error) {
    notice.textContent = friendlyError(error);
  } finally {
    save.disabled = false;
  }
});

request('list').then((saved) => {
  hosts = saved;
  render();
  return Promise.allSettled(hosts.map(refresh));
}).catch((error) => { notice.textContent = friendlyError(error); });

const scan = byId('scan-nearby');
const nearbyRows = byId('nearby-rows');
async function findNearby() {
  scan.disabled = true;
  nearbyRows.textContent = t('Looking for devices…','正在查找设备…');
  try {
    const devices = await request('discover');
    const previous = hosts;
    hosts = await request('list');
    if (JSON.stringify(previous) !== JSON.stringify(hosts)) {
      render();
      void Promise.allSettled(hosts.map(refresh));
    }
    nearbyRows.replaceChildren();
    for (const item of devices) {
      const row = element('button', undefined, 'nearby-row');
      row.type = 'button';
      row.disabled = Boolean(item.conflict);
      const copy = element('span', undefined, 'nearby-copy');
      copy.append(element('span', item.device, 'nearby-name'), element('span', item.address, 'nearby-address'));
      const trailing = element('span', item.conflict ? t('Certificate changed', '证书已变更') : '›',
        item.conflict ? 'nearby-note' : 'nearby-chevron');
      row.append(copy, trailing);
      row.addEventListener('click', () => {
        resetForm();
        form.elements.origin.value = item.address;
        form.elements.name.value = item.device;
        form.elements.username.value = 'admin';
        for (const other of nearbyRows.querySelectorAll('.nearby-row')) other.removeAttribute('data-selected');
        row.setAttribute('data-selected', 'true');
        form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        form.elements.password.focus();
      });
      nearbyRows.append(row);
    }
    if (!devices.length) nearbyRows.textContent = t('No new hosts found. You can still add one manually.','未发现新主机，也可以手动添加。');
  } catch {
    nearbyRows.textContent = t('Discovery unavailable. Add a host manually.','暂时无法发现设备，请手动添加。');
  } finally { scan.disabled = false; }
}
scan.onclick = findNearby;
void findNearby();
