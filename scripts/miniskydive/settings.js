function glyph(name) {
  const paths = {
    miniskydive:'m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
    freefall:'M5 19C1 6 14 3 22 2c-1 9-5 21-17 17ZM2 22 19 5',
    vision:'M4 3h16q1 0 1 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 1-2Zm-1 14 5-5 4 4 5-6 4 5M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
    audio:'M2 10v4m5-8v12m5-15v18m5-14v10m5-7v4',
    shortcuts:'M3 5h18v14H3ZM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8',
    captions:'M3 4h18v16H3ZM6 12h4m3 0h5M6 16h12',
    showOwnWindow:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 9h8v6H8Z',
    permissions:'M12 2 3 6v6q0 6 9 10 9-4 9-10V6ZM8 12l3 3 5-6',
    advanced:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    refresh:'M21 4v6h-6m6 0A9 9 0 1 0 20 16',
    start:'M6 3 20 12 6 21Z',stop:'M5 5h14v14H5Z',
  };
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns,'svg');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('aria-hidden','true');
  icon.setAttribute('class','glyph '+name);
  const path = document.createElementNS(ns,'path');
  path.setAttribute('d',paths[name]);
  icon.append(path);
  return icon;
}
const { request, dark } = window.mini;
let locale = window.mini.locale;
let zh = window.mini.zh;
const t = (cn, en) => window.controlText(locale, en, zh ? cn : en);
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|he)/.test(locale) ? 'rtl' : 'ltr';
document.documentElement.classList.toggle('dark', dark);
const byId = id => document.getElementById(id);
const statusLine = byId('status');
const message = () => t('请检查模型、系统权限和运行组件。', 'Check the model, OS permissions and desktop runtime.');
const element = (parent, tag, text = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
};
const chineseFields = {
  dialect:'模型协议', base_url:'接口地址', model:'模型', fallback_base_url:'备用接口地址', fallback_model:'备用模型',
  timeout_s:'超时（秒）', action_max_tokens:'操作最大令牌数', reflect_max_tokens:'复盘最大令牌数',
  reflect_reasoning_effort:'复盘推理强度', reflect_effort_int:'复盘推理强度数值', max_tokens:'上下文最大令牌数',
  reserve_output_tokens:'预留输出令牌数', evict_high_ratio:'触发清理的占用比例', rollover_idle_ratio:'空闲时切换上下文的比例',
  evict_target_ratio:'清理后目标占用比例', pin_prefix_tokens:'固定前缀令牌数', keep_initial_frame:'保留首帧',
  compact_evicted_summary:'压缩已清理内容的摘要', prefill_on_rollover:'切换上下文时预填充', max_summary_chars:'摘要最大字符数',
  image_token_estimate:'单张图片预计令牌数', runs_dir:'运行记录目录', persistent_desktop_memory:'持久保存桌面记忆',
  desktop_memory_id:'桌面记忆标识', restore_recent_memory:'恢复最近记忆', backend:'检测引擎', sample_rate:'采样率（Hz）',
  frame_ms:'帧长（毫秒）', speech_dbfs:'语音阈值（dBFS）', silero_threshold:'Silero 识别阈值', silero_model_path:'Silero 模型路径',
  start_ms:'语音起始时长（毫秒）', hangover_ms:'语音结束延时（毫秒）', streaming_partial:'流式显示中间结果',
  partial_min_ms:'中间结果最短时长（毫秒）', partial_interval_ms:'中间结果间隔（毫秒）', mode:'识别模式',
  endpoint:'服务地址', local_model_dir:'本地模型目录', language:'语音识别语言', max_steps_per_task:'每个任务的最大步数',
  fast_burst_max_steps:'快速连续操作最大步数', reflect_mode:'复盘模式', coord_space:'坐标系', device_target:'目标设备',
  adb_serial:'ADB 设备序列号', adb_path:'ADB 路径', post_action_settle_ms:'操作后等待时间（毫秒）',
  post_action_fresh_timeout_ms:'操作后获取新画面的超时（毫秒）', auto_capture_screen:'自动截屏',
  proactive_screen_watch:'主动观察屏幕', watch_min_interval_s:'观察最短间隔（秒）', watch_min_change_ratio:'画面最小变化比例',
  watch_post_action_cooldown_s:'操作后观察冷却时间（秒）', active_stream_min_interval_s:'连续采集最短间隔（秒）',
  active_stream_min_change_ratio:'连续采集最小变化比例', think_frame_interval_ms:'思考时采集画面间隔（毫秒）',
  watch_max_edge:'画面最长边（像素）', jpeg_quality:'JPEG 质量', early_action_on_partial:'根据语音中间结果提前操作',
  early_action_min_chars:'提前操作所需最少字符数', early_action_max_per_utterance:'每句话最多提前操作次数',
  slow_bash_timeout_s:'Shell 命令超时（秒）', slow_max_tool_rounds:'规划模式最大工具调用轮数',
};
const chineseChoices = {auto:'自动',local:'本地',mock:'模拟',http:'HTTP',ws:'WebSocket',energy:'能量检测',
  windows:'Windows 桌面',macos:'macOS 桌面',android:'安卓设备',phone:'手机',always:'始终复盘',smart:'智能复盘',
  pixel:'像素坐标',normalized:'归一化坐标'};
function field(parent, label, obj, key, options, secret = false) {
  const row = element(parent, 'label');
  row.dataset.key = key;
  if (['vision','audio','shortcuts','captions','showOwnWindow'].includes(key)) row.append(glyph(key));
  element(row,'span',label);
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
  if (options && ['vision','audio'].includes(key)) {
    const valueLabel = element(row,'span');
    valueLabel.className = 'choice';
    valueLabel.ariaHidden = 'true';
    const sync = () => { valueLabel.textContent = input.selectedOptions[0]?.textContent || ''; };
    input.addEventListener('change',() => {
      sync();
      if (input.value) return;
      byId('advanced').open = true;
      const group = document.querySelector(key === 'vision' ? '[data-group=llm]' : '[data-group=asr]');
      group.open = true;
      group.querySelector('input,select')?.focus();
    });
    sync();
  }
  input.oninput = () => {
    obj[key] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value;
  };
}
let snapshot;
let refreshState, renderState;
let latest;
window.mini.onState(current => {
  if (latest && current.revision < latest.revision) return;
  latest = current;
  renderState?.(current);
});
async function load(reuse = false) {
  statusLine.textContent = t('正在读取模型…', 'Loading models…');
  if (!reuse) snapshot = await request('load');
  const { data, vision, speech, mac, defaults } = snapshot;
  data.zh = zh;
  data.locale = locale;
  data.engine ??= 'miniskydive';
  const freefall = data.engine === 'freefall';
  byId('title').textContent = t('桌面控制','Desktop control');
  byId('more').textContent = t('高级设置','Advanced settings');
  const guidance = t(
    '请选择可接收截图的视觉模型。启动后屏幕内容会发送给所选模型，首次使用本地语音识别需下载模型。关闭悬浮条或控制台即可停止。 ',
    'Choose a model that supports screenshots. Screens are sent to that model. Local speech recognition downloads weights on first use. Close the bar or console to stop. ') +
    (mac ? t('实控需要屏幕录制、辅助功能和输入监控，语音另需麦克风。', 'Live control needs Screen Recording, Accessibility and Input Monitoring. Voice needs Microphone.')
      : t('请允许桌面应用使用麦克风。无法控制权限更高的窗口。', 'Allow desktop microphone access. Elevated windows cannot be controlled.'));
  const models = byId('models');
  models.replaceChildren();

  const engines = element(models,'div');
  engines.className = 'engines';
  engines.setAttribute('role','group');
  engines.ariaLabel = t('控制引擎','Control engine');
  for (const [key,name,description] of [
    ['miniskydive','MiniSkydive',t('支持本机、安卓设备和外部服务','Desktop, Android and external services')],
    ['freefall','Freefall',t('使用流式视觉模型控制本机','Local desktop with streaming vision')],
  ]) {
    const option = element(engines,'button');
    option.type = 'button';
    option.setAttribute('aria-pressed',String(data.engine === key));
    option.dataset.engine = key;
    option.append(glyph(key),name);
    if (data.engine === key) element(models,'p',description);
    option.onclick = async () => {
      if (data.engine === key) return;
      // Keep both sets of fields in the encrypted settings file, including unsaved edits.
      const profiles = data.modelProfiles ??= {};
      const profile = () => Object.fromEntries(['vision','llm','token','fallback','audio','asr','speech','interface']
        .map(field => [field, structuredClone(data[field])]));
      profiles[data.engine] = profile();
      const next = profiles[key];
      if (next) {
        for (const field of Object.keys(profiles[data.engine])) data[field] = next[field];
        delete profiles[key];
      }
      if (!next) delete data.interface;
      data.engine = key;
      try { await load(true); } catch { statusLine.textContent = message(); }
      models.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    };
  }
  element(models,'h2',t('模型','Models'));
  const picks = element(models,'div');
  picks.className = 'surface';
  field(picks, t('视觉模型','Vision model'), data, 'vision', [{ id:'', label:t('手动配置','Manual') }, ...vision]);
  field(picks, t('语音识别','Speech recognition'), data, 'audio', [{ id:'', label:t('下方 ASR 配置','ASR settings below') }, ...speech]);
  element(models,'p',t('两个引擎分别保存模型。可使用主应用账号、VOS 主机，或选择「手动配置」填写独立地址和密钥。','Each engine remembers its own models. Choose an app account, a VOS host or Manual for a separate endpoint and key.'));
  const override = t('选择已有模型会覆盖下方对应的地址、模型和密钥。已选视觉模型不使用备用接口。', 'Selected models override the corresponding endpoint, model and key below. Linked vision models disable fallback.');
  const titles = { llm:t('模型与备用接口','Model and fallback'), agent:t('设备与控制','Device and control'),
    context:t('上下文与记忆','Context and memory'), asr:t('语音识别','Speech recognition'), vad:t('语音活动检测','Voice activity detection') };
  const choices = { dialect:['deepseek','qwen4','openai_realtime','gemini_live'], mode:['local','http','ws','auto','mock'], backend:['silero','auto','energy'],
    device_target:['auto','macos','windows','android','phone'], reflect_mode:['always','smart'], coord_space:['pixel','normalized'] };
  const fields = byId('fields');
  fields.replaceChildren();
  const connection = element(fields, 'details');
  connection.hidden = freefall;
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
    } catch { statusLine.textContent = message(); }
  };
  data.shortcuts ??= false;
  data.agent.dry_run = false;
  element(models,'h2',t('使用设置','Preferences'));
  const prefs = element(models,'div');
  prefs.className = 'surface';
  element(models,'p',t('实控会将屏幕发送给所选模型。Esc 中断任务，Ctrl+Shift+F12 退出。','Live control shares your screen with the selected model. Esc interrupts a task. Ctrl+Shift+F12 exits.'));
  if (!mac && freefall) {
    data.controlMode ??= 'drive';
    field(prefs,t('操作模式','Control mode'),data,'controlMode',[
      {id:'drive',label:t('实控','Live control')},{id:'dry-run',label:t('演练','Dry run')},
      {id:'guide',label:t('引导','Guide')},{id:'background',label:t('后台操作','Background')}
    ]);
    prefs.querySelector('select').onchange = () => load(true);
    if (data.controlMode !== 'drive') {
      field(prefs,t('应用名（后台必填）','App name (required in background)'),data,'privateApp');
      field(prefs,t('时间上限（秒）','Time limit (seconds)'),data,'timeLimit',[30,60,120,300].map(n=>({id:String(n),label:String(n)})));
      data.timeLimit ??= '30';
      data.sharePasswordManagers ??= false;
      field(prefs,t('允许共享密码管理器窗口（敏感内容）','Share password manager windows (sensitive)'),data,'sharePasswordManagers');
    }
  } else {
    data.interface = 'native';
  }
  field(prefs, t('全局快捷键（会话期间）','Global shortcuts during the session'), data, 'shortcuts');
  const shortcuts = t('Ctrl+空格切换语音，Alt+空格显示或隐藏悬浮条或控制台，Alt+D 切换画笔。', 'Ctrl+Space toggles voice. Alt+Space shows or hides the bar or console. Alt+D toggles drawing.');
  data.captions ??= true;
  data.showOwnWindow ??= false;
  field(prefs, t('底部显示回复和转录字幕','Caption replies and transcripts'), data, 'captions');
  field(prefs, t('允许模型看到控制窗口','Allow the model to see control windows'), data, 'showOwnWindow');
  const escape = t('Esc 停止当前任务，连按两次暂停监听。','Esc stops the current task. Press twice to pause listening.');
  const permissions = element(models, 'details');
  permissions.className = 'surface permissions';
  const summary = element(permissions, 'summary', t('系统权限','Permissions'));
  summary.prepend(glyph('permissions'));
  const warning = element(summary,'small'); warning.hidden = true;
  byId('more').prepend(glyph('advanced'));
  const state = element(permissions, 'p');
  element(permissions,'p',guidance);
  const syncState = current => {
    if (latest && current.revision < latest.revision) current = latest;
    latest = current;
    const phase = current.phase || (current.running ? 'running' : 'idle');
    byId('live').textContent = {
      idle:t('未启动','Stopped'), starting:t('启动中…','Starting…'),
      running:t('运行中','Running'), stopping:t('停止中…','Stopping…')
    }[phase];
    byId('live').classList.toggle('online',current.running);
    for (const btn of byId('actions').children) {
      if (btn.dataset.key === 'stop') btn.hidden = !current.running;
      if (btn.dataset.key === 'start') {
        btn.hidden = current.running;
        btn.disabled = phase !== 'idle';
      }
    }
  };
  renderState = syncState;
  async function refresh() {
    const current = await request('status',{probe:permissions.open});
    if (!permissions.isConnected) return;
    syncState(current);
    warning.hidden = !mac || Boolean(current.access && current.screen && current.input !== false);
    warning.textContent = mac && (!current.access || !current.screen || current.input === false)
      ? t('需要授权','Access needed') : '';
    const yes = t('已允许','Allowed'), no = t('未允许','Not allowed');
    state.textContent = [
      t('麦克风 ','Microphone ') + t(({granted:yes,denied:no,'not-determined':'待授权',restricted:'受限制',unknown:'未知'})[current.mic] || current.mic, current.mic),
      ...(mac && current.input != null ? [t('输入监控 ','Input Monitoring ') + (current.input ? yes : no)] : []),
      ...(mac ? [t('屏幕录制 ','Screen Recording ') + (current.screen ? yes : no),
        t('辅助功能 ','Accessibility ') + (current.access ? yes : no)] : [])].join(' · ');
  }
  permissions.ontoggle = () => { if (permissions.open) refresh().catch(() => { statusLine.textContent = message(); }); };
  const actions = { refresh:t('刷新','Refresh'), mic:t('麦克风','Microphone') };
  if (mac) {
    actions.input = t('输入监控','Input Monitoring');
    actions.access = t('辅助功能','Accessibility');
    actions.screen = t('屏幕录制','Screen Recording');
  }
  for (const [action, label] of Object.entries(actions)) {
    const button = element(permissions, 'button', label);
    button.type = 'button';
    button.onclick = async () => {
      button.disabled = true;
      try {
        const result = action === 'refresh' ? null : await request('permissions', {kind:action,zh});
        if (result === 'granted') statusLine.textContent = t('已允许使用麦克风','Microphone access granted');
        if (result === 'restricted') statusLine.textContent = t('麦克风受系统策略限制，请联系管理员','Microphone restricted by system policy. Contact your administrator.');
        await refresh();
      } catch { statusLine.textContent = message(); }
      finally { button.disabled = false; if (latest) syncState(latest); }
    };
  }
  const help = element(fields, 'details');
  element(help, 'summary', t('使用与 API','Usage and API'));
  element(help, 'p', t('选择视觉模型，点击启动，确认实控后输入任务。运行记录保存在 runs dir 指定的位置，可能包含屏幕和语音转录。', 'Choose a vision model, start and confirm live control. The runs dir can contain screen history and transcripts.'));
  element(help,'p',t('悬浮条和设置中的停止键都结束会话。Esc 中断当前任务。麦克风切换语音，输入文字按回车发送。','Stop in either view ends control. Esc interrupts the task. Toggle voice with the microphone or type and press Enter.'));
  element(help,'p',mac
    ? t('Mac 上点更多打开历史与设置。MiniSkydive 的画笔打开屏幕标注。Freefall 的工具打开命令面板，可设置共享范围、控制模式和按住说话快捷键。','On Mac, use More for history and settings. MiniSkydive has a pen for annotations. Freefall controls open its command panel with sharing scope, modes and push-to-talk settings.')
    : t('Windows 上点画笔展开标注，点预览查看画面。MiniSkydive 设备选项可调整虚拟光标和画质。Freefall 后台操作要求填写已运行的应用名，例如 notepad。','On Windows, open the pen for annotations and Preview for the screen. MiniSkydive device options include virtual cursor and image quality. Freefall Background needs a running app name such as notepad.'));
  element(help, 'p', t('桌面功能使用私有会话，不开放公共控制 API。主应用或 VOS 可使用 Chat Completions、Responses 和 Messages。手动视觉接口为 POST <base_url>/chat/completions，要求支持 image_url。HTTP 语音识别向 endpoint 发送含 file 和 model 的 multipart/form-data。手动填写时使用独立的 Bearer 密钥。', 'Desktop sessions are private. No public control API is exposed. App and VOS models support Chat Completions, Responses and Messages. Manual POST <base_url>/chat/completions requires image_url. HTTP ASR posts multipart/form-data with file and model to endpoint. Use separate Bearer keys for manual configuration.'));
  element(help, 'p', t('切换引擎前先停止会话。Freefall 仅使用本机桌面，要求流式返回，无法确认的操作会被拒绝。外部连接、备用模型、手机和长期记忆仅用于 MiniSkydive。', 'Stop the session before switching. Freefall uses a local desktop and a streaming model. Actions are denied when required confirmation is unavailable. External sessions, fallback models, phones and long-term memory apply only to MiniSkydive.'));
  for (const line of [override,shortcuts,escape]) element(help,'p',line);
  for (const [group, title] of Object.entries(titles)) {
    if (freefall && group === 'context') continue;
    const details = element(fields, 'details');
    details.dataset.group = group;
    element(details, 'summary', title);
    details.open = group === 'llm' && !data.vision;
    for (const key of Object.keys(defaults[group])) {
      if (group === 'agent' && key === 'dry_run') continue;
      if (freefall && group === 'agent' && !['dry_run','max_steps_per_task'].includes(key)) continue;
      if (freefall && group === 'llm' && !['base_url','model','action_max_tokens'].includes(key)) continue;
      const label = key === 'allow_slow_bash' ? t('允许执行 Shell 命令','Allow shell commands') : t(chineseFields[key] || key.replaceAll('_', ' '), key.replaceAll('_', ' '));
      field(details, label, data[group], key, choices[key]?.map(id => ({ id, label:t(chineseChoices[id] ?? id,id) })));
    }
    for (const key of group === 'llm' ? ['token','fallback'] : group === 'asr' ? ['speech'] : []) {
      if (freefall && key === 'fallback') continue;
      data[key] ??= '';
      field(details, t(({token:'视觉模型密钥',fallback:'备用模型密钥',speech:'语音识别密钥'})[key], key + ' API key'), data, key, null, true);
    }
  }
  byId('actions').replaceChildren();
  for (const [key, label] of Object.entries({
    refresh:t('重新加载','Reload'),
    save:t('保存','Save'), start:t('启动控制','Start'), stop:t('停止','Stop'),
  })) {
    const button = element(byId('actions'), 'button', label);
    button.type = 'button';
    button.dataset.key = key;
    if (key === 'refresh') {
      button.title = button.ariaLabel = label;
      button.replaceChildren(glyph(key));
    } else if (key !== 'save') button.prepend(glyph(key));
    if (key === 'start') { button.className = 'primary'; button.hidden = true; }
    if (key === 'stop') { button.hidden = true; button.className = 'danger'; }
    button.onclick = async () => {
      button.disabled = true;
      try {
        if (key === 'refresh') return await load();
        if (['save','start'].includes(key) && !document.querySelector('form').reportValidity()) return;
        statusLine.textContent = '…';
        const result = await request(key, data);
        await refresh();
        statusLine.textContent = result === 'busy' ? t('请先停止当前会话，再启动所选引擎。','Stop the active session before starting the selected engine.') :
          result === 'permissions' ? t('授权后完全退出并重新打开应用，再点启动。','Quit and reopen after granting access, then start again.') : result === false ? '' :
          key === 'save' ? t('已保存，重启控制台后生效','Saved. Restart the console to apply.') :
          key === 'stop' ? t('已停止','Stopped') : '';
      } catch { statusLine.textContent = message(); }
      finally { button.disabled = false; if (latest) syncState(latest); }
    };
  }
  refreshState = refresh;
  await refresh();
  statusLine.textContent = '';
}
window.addEventListener('focus', () => {
  refreshState?.().catch(() => { statusLine.textContent = message(); });
});
load().catch(() => { statusLine.textContent = message(); });

window.mini.onLocale(value => {
  if (locale === value) return;
  locale = value;
  zh = locale.startsWith('zh');
  document.documentElement.lang = locale;
  document.documentElement.dir = /^(ar|he)/.test(locale) ? 'rtl' : 'ltr';
  if (snapshot) load(true).catch(() => { statusLine.textContent = message(); });
});
