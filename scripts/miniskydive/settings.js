const { request, zh, dark } = window.mini;
const t = (cn, en) => zh ? cn : en;
document.documentElement.lang = zh ? 'zh' : 'en';
document.documentElement.classList.toggle('dark', dark);
const byId = id => document.getElementById(id);
const statusLine = byId('status');
const message = t('请检查模型、系统权限和运行组件。', 'Check the model, OS permissions and desktop runtime.');
const element = (parent, tag, text = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
};
function field(parent, label, obj, key, options, secret = false) {
  const row = element(parent, 'label', label);
  const input = element(row, options ? 'select' : 'input');
  const value = obj[key] ?? '';
  if (options) {
    for (const option of options) element(input, 'option', option.label).value = option.id;
    if (value && !options.some(o => o.id === value)) {
      element(input, 'option', t('模型不可用，请重新选择', 'Unavailable. Select another model')).value = value;
    }
  } else if (value === true || value === false) {
    input.type = 'checkbox';
    input.checked = value;
  } else if (Number.isFinite(value)) {
    input.type = 'number';
    input.step = 'any';
    input.required = true;
  } else input.type = secret ? 'password' : 'text';
  input.value = String(value);
  input.oninput = () => {
    obj[key] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value;
  };
}
async function load() {
  statusLine.textContent = t('正在读取模型…', 'Loading models…');
  const { data, vision, speech, mac, defaults } = await request('load');
  data.zh = zh;
  byId('help').textContent = t(
    '仅支持兼容 OpenAI Chat Completions 的视觉模型。启动后屏幕内容会发送给所选模型，首次使用本地语音识别需下载模型。关闭控制台即可停止。 ',
    'Choose a vision model compatible with OpenAI Chat Completions. Screens are sent to that model. Local speech recognition downloads weights on first use. Close the console to stop. ') +
    (mac ? t('请允许屏幕录制、辅助功能和麦克风，授权后重启。', 'Allow Screen Recording, Accessibility and Microphone, then restart.')
      : t('请允许桌面应用使用麦克风。无法控制权限更高的窗口。', 'Allow desktop microphone access. Elevated windows cannot be controlled.'));
  const models = byId('models');
  models.replaceChildren();
  field(models, t('视觉模型','Vision model'), data, 'vision', [{ id:'', label:t('手动配置','Manual') }, ...vision]);
  field(models, t('语音识别','Speech recognition'), data, 'audio', [{ id:'', label:t('下方 ASR 配置','ASR settings below') }, ...speech]);
  element(models, 'p', t('选择已有模型会覆盖下方对应的地址、模型和密钥。已选视觉模型不使用备用接口。', 'Selected models override the corresponding endpoint, model and key below. Linked vision models disable fallback.'));
  const titles = { llm:t('模型与备用接口','Model and fallback'), agent:t('设备与控制','Device and control'),
    context:t('上下文与记忆','Context and memory'), asr:t('语音识别','Speech recognition'), vad:t('语音活动检测','Voice activity detection') };
  const choices = { dialect:['deepseek','qwen4'], mode:['local','http','ws','auto','mock'], backend:['silero','auto','energy'],
    device_target:['auto','macos','windows','android','phone'], reflect_mode:['always','smart'], coord_space:['pixel','normalized'] };
  const connection = element(models, 'details');
  element(connection, 'summary', t('运行服务连接','Runtime connection'));
  field(connection, t('后端 WebSocket 地址','Backend WebSocket URL'), data, 'websocket');
  element(connection, 'p', t('留空使用内置服务和本机的模型设置。外部服务使用自己的模型和目标设备，地址示例为 wss://example.org/v1/session。仅本机支持 ws。', 'Leave blank for the built-in service and linked models. External services use their own models and target devices. Example wss://example.org/v1/session. Plain ws is limited to localhost.'));
  const reconnect = element(connection, 'button', t('重新连接','Reconnect'));
  reconnect.type = 'button';
  reconnect.onclick = async () => {
    if (!document.querySelector('form').reportValidity()) return;
    try {
      await request('stop');
      await request('start', data);
      await refresh();
    } catch { statusLine.textContent = message; }
  };
  data.shortcuts ??= false;
  field(models, t('全局快捷键（控制台打开期间）','Global shortcuts while the console is open'), data, 'shortcuts');
  element(models, 'p', t('Ctrl+空格切换语音，Alt+空格显示或隐藏控制台，Alt+D 切换画笔。', 'Ctrl+Space toggles voice. Alt+Space shows or hides the console. Alt+D toggles drawing.'));
  data.captions ??= true;
  data.showOwnWindow ??= false;
  field(models, t('底部显示回复和转录字幕','Caption replies and transcripts'), data, 'captions');
  field(models, t('允许模型看到控制台窗口','Allow the model to see the console'), data, 'showOwnWindow');
  element(models, 'p', t('Esc 停止当前任务，连按两次暂停监听。','Esc stops the current task. Press twice to pause listening.'));
  const permissions = element(models, 'details');
  element(permissions, 'summary', t('权限与运行状态','Permissions and runtime'));
  const state = element(permissions, 'p');
  async function refresh() {
    const current = await request('status');
    const yes = t('已允许','Allowed'), no = t('未允许','Not allowed');
    state.textContent = [current.running ? t('运行中','Running') : t('未运行','Stopped'),
      t('麦克风 ','Microphone ') + current.mic,
      ...(mac ? [t('屏幕录制 ','Screen Recording ') + (current.screen ? yes : no),
        t('辅助功能 ','Accessibility ') + (current.access ? yes : no)] : [])].join(' · ');
  }
  const actions = { refresh:t('刷新','Refresh'), mic:t('麦克风','Microphone') };
  if (mac) {
    actions.access = t('辅助功能','Accessibility');
    actions.screen = t('屏幕录制','Screen Recording');
  }
  for (const [action, label] of Object.entries(actions)) {
    const button = element(permissions, 'button', label);
    button.type = 'button';
    button.onclick = () => action === 'refresh' ? refresh() : request('permissions', action);
  }
  await refresh();
  const help = element(models, 'details');
  element(help, 'summary', t('使用与 API','Usage and API'));
  element(help, 'p', t('先选模型并保留演练模式，点击启动，确认模型后输入任务。实控前关闭演练，关闭控制台并重新启动。运行记录保存在 runs dir 指定的位置，可能包含屏幕和语音转录。', 'Choose a model and start in dry run. Confirm the destination and enter a task. For live control, turn off dry run and restart the console. The runs dir can contain screen history and transcripts.'));
  element(help, 'p', t('桌面功能使用私有会话，不开放公共控制 API。视觉接口为 POST <base_url>/chat/completions，要求支持 image_url。HTTP 语音识别向 endpoint 发送含 file 和 model 的 multipart/form-data。手动填写时使用独立的 Bearer 密钥。', 'Desktop sessions are private. No public control API is exposed. POST <base_url>/chat/completions requires image_url. HTTP ASR posts multipart/form-data with file and model to endpoint. Use separate Bearer keys for manual configuration.'));
  const fields = byId('fields');
  fields.replaceChildren();
  for (const [group, title] of Object.entries(titles)) {
    const details = element(fields, 'details');
    element(details, 'summary', title);
    details.open = group === 'agent';
    for (const key of Object.keys(defaults[group])) {
      const label = key === 'dry_run' ? t('演练模式（不执行操作）','Dry run (no actions)') :
        key === 'allow_slow_bash' ? t('允许执行 Shell 命令','Allow shell commands') : key.replaceAll('_', ' ');
      field(details, label, data[group], key, choices[key]?.map(id => ({ id, label:id })));
    }
    for (const key of group === 'llm' ? ['token','fallback'] : group === 'asr' ? ['speech'] : []) {
      data[key] ??= '';
      field(details, key + ' API key', data, key, null, true);
    }
  }
  byId('actions').replaceChildren();
  for (const [key, label] of Object.entries({ start:t('启动','Start'), save:t('保存','Save'), stop:t('停止','Stop'),
    permissions:t('系统权限','Permissions'), refresh:t('重新加载','Reload') })) {
    const button = element(byId('actions'), 'button', label);
    button.type = 'button';
    button.onclick = async () => {
      button.disabled = true;
      try {
        if (key === 'refresh') return await load();
        if (['save','start'].includes(key) && !document.querySelector('form').reportValidity()) return;
        statusLine.textContent = '…';
        const result = await request(key, data);
        await refresh();
        statusLine.textContent = result === 'permissions' ? byId('help').textContent : result === false ? '' :
          key === 'save' ? t('已保存，重启控制台后生效','Saved. Restart the console to apply.') :
          key === 'stop' ? t('已停止','Stopped') : '';
      } catch { statusLine.textContent = message; }
      finally { button.disabled = false; }
    };
  }
  statusLine.textContent = '';
}
load().catch(() => { statusLine.textContent = message; });
