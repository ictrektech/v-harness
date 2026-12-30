const { request, zh, dark } = window.mini;
const t = (cn, en) => zh ? cn : en;
document.documentElement.lang = zh ? 'zh' : 'en';
document.documentElement.classList.toggle('dark', dark);
const byId = id => document.getElementById(id);
const form = byId('settings-form');
const statusLine = byId('status');
const failureMessage = t('请检查模型、系统权限和运行组件。', 'Check the model, OS permissions and desktop runtime.');
const stateRows = {};
let fieldId = 0;
let stopButton;
form.addEventListener('submit', event => { event.preventDefault(); });

function element(parent, tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function button(parent, label, variant = 'secondary') {
  const node = element(parent, 'button', label, 'btn ' + variant);
  node.type = 'button';
  return node;
}

function setStatusLine(text, tone = '') {
  statusLine.textContent = text;
  if (tone) statusLine.dataset.tone = tone;
  else delete statusLine.dataset.tone;
}

function sectionCard(parent, title) {
  const node = element(parent, 'section', '', 'card');
  const head = element(node, 'div', '', 'card-head');
  element(head, 'h2', title, 'card-title');
  return { node, head };
}

function detailsCard(parent, title, open = false) {
  const card = element(parent, 'details', '', 'card details-card');
  card.open = open;
  const summary = element(card, 'summary', '', 'details-summary');
  element(summary, 'span', title);
  return element(card, 'div', '', 'details-body');
}

function statusRow(parent, label) {
  const row = element(parent, 'div', '', 'status-row');
  element(row, 'span', label, 'status-label');
  const value = element(row, 'span', '', 'status-value');
  const dot = element(value, 'span', '', 'status-dot');
  dot.setAttribute('aria-hidden', 'true');
  const text = element(value, 'span');
  return { dot, text };
}

function setRow(row, text, tone) {
  row.text.textContent = text;
  row.dot.dataset.tone = tone;
}

function shortcutToggle(parent, label, obj, key, shortcuts) {
  const row = element(parent, 'label', '', 'toggle-row');
  const copy = element(row, 'span', '', 'toggle-copy');
  element(copy, 'span', label, 'toggle-title');
  const keys = element(copy, 'span', '', 'keys');
  for (const [keyText, text] of shortcuts) {
    const item = element(keys, 'span', '', 'key-item');
    element(item, 'kbd', keyText);
    element(item, 'span', text);
  }
  const input = element(row, 'input', '', 'switch');
  input.type = 'checkbox';
  input.checked = Boolean(obj[key]);
  input.oninput = () => { obj[key] = input.checked; };
}

function field(parent, label, obj, key, options, secret = false, hint = '') {
  const value = obj[key] ?? '';
  if (value === true || value === false) {
    const row = element(parent, 'label', '', 'toggle-row');
    const copy = element(row, 'span', '', 'toggle-copy');
    element(copy, 'span', label, 'toggle-title');
    if (hint) element(copy, 'span', hint, 'toggle-desc');
    const input = element(row, 'input', '', 'switch');
    input.type = 'checkbox';
    input.checked = value;
    input.oninput = () => { obj[key] = input.checked; };
    return input;
  }
  const id = 'field-' + (++fieldId);
  const row = element(parent, 'div', '', 'field-row');
  const labelNode = element(row, 'label', label, 'field-label');
  labelNode.htmlFor = id;
  const control = element(row, 'div', '', 'field-control');
  let input;
  if (options) {
    const wrap = element(control, 'div', '', 'select-wrap');
    input = element(wrap, 'select');
    for (const option of options) element(input, 'option', option.label).value = option.id;
    if (value && !options.some(option => option.id === value)) {
      element(input, 'option', t('模型不可用，请重新选择', 'Unavailable. Select another model')).value = value;
    }
    input.value = String(value);
    input.oninput = () => { obj[key] = input.value; };
  } else if (Number.isFinite(value)) {
    input = element(control, 'input');
    input.type = 'number';
    input.step = 'any';
    input.required = true;
    input.value = String(value);
    input.oninput = () => { obj[key] = input.valueAsNumber; };
  } else {
    input = element(control, 'input');
    input.type = secret ? 'password' : 'text';
    input.value = String(value);
    input.oninput = () => { obj[key] = input.value; };
  }
  input.id = id;
  if (hint) element(row, 'p', hint, 'field-hint');
  return input;
}

async function refresh() {
  const current = await request('status');
  const yes = t('已允许', 'Allowed');
  const no = t('未允许', 'Not allowed');
  const running = Boolean(current.running);
  if (stateRows.runtime) setRow(stateRows.runtime, running ? t('运行中', 'Running') : t('未运行', 'Stopped'), running ? 'ok' : 'idle');
  if (stateRows.mic) {
    const allowed = current.mic === 'granted';
    setRow(stateRows.mic, allowed ? yes : no, allowed ? 'ok' : 'bad');
  }
  if (stateRows.screen) setRow(stateRows.screen, current.screen ? yes : no, current.screen ? 'ok' : 'bad');
  if (stateRows.access) setRow(stateRows.access, current.access ? yes : no, current.access ? 'ok' : 'bad');
  byId('run-pill').dataset.running = String(running);
  byId('run-label').textContent = running ? t('运行中', 'Running') : t('未运行', 'Stopped');
  if (stopButton) stopButton.disabled = !running;
}

async function load() {
  setStatusLine(t('正在读取模型…', 'Loading models…'));
  const { data, vision, speech, mac, defaults } = await request('load');
  data.zh = zh;
  byId('subtitle').textContent = t('屏幕视觉与语音控制台', 'Screen vision and voice console');
  byId('help').textContent = t(
    '仅支持兼容 OpenAI Chat Completions 的视觉模型。启动后屏幕内容会发送给所选模型，首次使用本地语音识别需下载模型。关闭控制台即可停止。 ',
    'Choose a vision model compatible with OpenAI Chat Completions. Screens are sent to that model. Local speech recognition downloads weights on first use. Close the console to stop. ') +
    (mac ? t('请允许屏幕录制、辅助功能和麦克风，授权后重启。', 'Allow Screen Recording, Accessibility and Microphone, then restart.')
      : t('请允许桌面应用使用麦克风。无法控制权限更高的窗口。', 'Allow desktop microphone access. Elevated windows cannot be controlled.'));

  const models = byId('models');
  models.replaceChildren();
  const modelCard = sectionCard(models, t('模型', 'Models'));
  field(modelCard.node, t('视觉模型', 'Vision model'), data, 'vision', [{ id: '', label: t('手动配置', 'Manual') }, ...vision]);
  field(modelCard.node, t('语音识别', 'Speech recognition'), data, 'audio', [{ id: '', label: t('下方 ASR 配置', 'ASR settings below') }, ...speech]);
  element(modelCard.node, 'p', t('选择已有模型会覆盖下方对应的地址、模型和密钥。已选视觉模型不使用备用接口。', 'Selected models override the corresponding endpoint, model and key below. Linked vision models disable fallback.'), 'body-text');

  const consoleCard = sectionCard(models, t('控制台', 'Console'));
  data.shortcuts ??= false;
  shortcutToggle(consoleCard.node, t('全局快捷键（控制台打开期间）', 'Global shortcuts while the console is open'), data, 'shortcuts',
    zh
      ? [['Ctrl + Space', '切换语音'], ['Alt + Space', '显示或隐藏控制台'], ['Alt + D', '切换画笔']]
      : [['Ctrl + Space', 'Toggle voice'], ['Alt + Space', 'Show or hide the console'], ['Alt + D', 'Toggle drawing']]);
  data.captions ??= true;
  data.showOwnWindow ??= false;
  field(consoleCard.node, t('底部显示回复和转录字幕', 'Caption replies and transcripts'), data, 'captions');
  field(consoleCard.node, t('允许模型看到控制台窗口', 'Allow the model to see the console'), data, 'showOwnWindow');
  element(consoleCard.node, 'p', t('Esc 停止当前任务，连按两次暂停监听。', 'Esc stops the current task. Press twice to pause listening.'), 'body-text');

  const connection = detailsCard(models, t('运行服务连接', 'Runtime connection'));
  field(connection, t('后端 WebSocket 地址', 'Backend WebSocket URL'), data, 'websocket', undefined, false,
    t('留空使用内置服务和本机的模型设置。外部服务使用自己的模型和目标设备，地址示例为 wss://example.org/v1/session。仅本机支持 ws。', 'Leave blank for the built-in service and linked models. External services use their own models and target devices. Example wss://example.org/v1/session. Plain ws is limited to localhost.'));
  const reconnect = button(connection, t('重新连接', 'Reconnect'), 'secondary small');
  reconnect.onclick = async () => {
    if (!form.reportValidity()) return;
    reconnect.disabled = true;
    try {
      await request('stop');
      await request('start', data);
      await refresh();
      setStatusLine('');
    } catch {
      setStatusLine(failureMessage, 'error');
    } finally {
      reconnect.disabled = false;
    }
  };

  const titles = {
    llm: t('模型与备用接口', 'Model and fallback'), agent: t('设备与控制', 'Device and control'),
    context: t('上下文与记忆', 'Context and memory'), asr: t('语音识别', 'Speech recognition'),
    vad: t('语音活动检测', 'Voice activity detection'),
  };
  const choices = {
    dialect: ['deepseek', 'qwen4'], mode: ['local', 'http', 'ws', 'auto', 'mock'], backend: ['silero', 'auto', 'energy'],
    device_target: ['auto', 'macos', 'windows', 'android', 'phone'], reflect_mode: ['always', 'smart'], coord_space: ['pixel', 'normalized'],
  };
  const fields = byId('fields');
  fields.replaceChildren();
  for (const [group, title] of Object.entries(titles)) {
    const details = detailsCard(fields, title, group === 'agent');
    for (const key of Object.keys(defaults[group])) {
      const label = key === 'dry_run' ? t('演练模式（不执行操作）', 'Dry run (no actions)')
        : key === 'allow_slow_bash' ? t('允许执行 Shell 命令', 'Allow shell commands')
          : key.replaceAll('_', ' ');
      field(details, label, data[group], key, choices[key]?.map(id => ({ id, label: id })));
    }
    for (const key of group === 'llm' ? ['token', 'fallback'] : group === 'asr' ? ['speech'] : []) {
      data[key] ??= '';
      field(details, key + ' API key', data, key, null, true);
    }
  }

  const permissions = byId('permissions');
  permissions.replaceChildren();
  const permissionsCard = sectionCard(permissions, t('权限与运行状态', 'Permissions and runtime'));
  const refreshButton = button(permissionsCard.head, t('刷新', 'Refresh'), 'ghost small');
  stateRows.runtime = statusRow(permissionsCard.node, t('运行状态', 'Runtime'));
  stateRows.mic = statusRow(permissionsCard.node, t('麦克风', 'Microphone'));
  if (mac) {
    stateRows.screen = statusRow(permissionsCard.node, t('屏幕录制', 'Screen Recording'));
    stateRows.access = statusRow(permissionsCard.node, t('辅助功能', 'Accessibility'));
  }
  const permissionActions = element(permissionsCard.node, 'div', '', 'permission-actions');
  const actions = { mic: t('麦克风', 'Microphone') };
  if (mac) {
    actions.access = t('辅助功能', 'Accessibility');
    actions.screen = t('屏幕录制', 'Screen Recording');
  }
  for (const [action, label] of Object.entries(actions)) {
    const trigger = button(permissionActions, label, 'secondary small');
    trigger.onclick = async () => {
      try {
        await request('permissions', action);
        await refresh();
      } catch {
        setStatusLine(failureMessage, 'error');
      }
    };
  }
  refreshButton.onclick = async () => {
    try {
      await refresh();
    } catch {
      setStatusLine(failureMessage, 'error');
    }
  };
  await refresh();

  const usage = byId('usage');
  usage.replaceChildren();
  const usageCard = detailsCard(usage, t('使用与 API', 'Usage and API'));
  element(usageCard, 'p', t('先选模型并保留演练模式，点击启动，确认模型后输入任务。实控前关闭演练，关闭控制台并重新启动。运行记录保存在 runs dir 指定的位置，可能包含屏幕和语音转录。', 'Choose a model and start in dry run. Confirm the destination and enter a task. For live control, turn off dry run and restart the console. The runs dir can contain screen history and transcripts.'), 'body-text');
  element(usageCard, 'p', t('桌面功能使用私有会话，不开放公共控制 API。视觉接口为 POST <base_url>/chat/completions，要求支持 image_url。HTTP 语音识别向 endpoint 发送含 file 和 model 的 multipart/form-data。手动填写时使用独立的 Bearer 密钥。', 'Desktop sessions are private. No public control API is exposed. POST <base_url>/chat/completions requires image_url. HTTP ASR posts multipart/form-data with file and model to endpoint. Use separate Bearer keys for manual configuration.'), 'body-text');

  const actionHost = byId('actions');
  actionHost.replaceChildren();
  stopButton = undefined;
  const definitions = [
    ['refresh', t('重新加载', 'Reload'), 'ghost'],
    ['stop', t('停止', 'Stop'), 'secondary'],
    ['save', t('保存', 'Save'), 'secondary'],
    ['start', t('启动', 'Start'), 'primary'],
  ];
  for (const [key, label, variant] of definitions) {
    const trigger = button(actionHost, label, variant);
    if (key === 'stop') {
      stopButton = trigger;
      trigger.disabled = byId('run-pill').dataset.running !== 'true';
    }
    trigger.onclick = async () => {
      trigger.disabled = true;
      try {
        if (key === 'refresh') {
          await load();
          return;
        }
        if (['save', 'start'].includes(key) && !form.reportValidity()) return;
        setStatusLine('…');
        const result = await request(key, data);
        await refresh();
        if (result === false) setStatusLine('');
        else if (key === 'save') setStatusLine(t('已保存，重启控制台后生效', 'Saved. Restart the console to apply.'));
        else if (key === 'stop') setStatusLine(t('已停止', 'Stopped'));
        else setStatusLine('');
      } catch {
        setStatusLine(failureMessage, 'error');
      } finally {
        if (key === 'stop') trigger.disabled = byId('run-pill').dataset.running !== 'true';
        else trigger.disabled = false;
      }
    };
  }
  setStatusLine('');
}

load().catch(() => { setStatusLine(failureMessage, 'error'); });
