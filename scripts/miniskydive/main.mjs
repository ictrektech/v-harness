import { taskRunner } from './windows-task.mjs';
import { visionSession } from './vision.mjs';
import { explainPermission, preflight, workerAccess } from './permissions.mjs';
import { floatingOptions, isLayer, mountBar } from './desktop.mjs';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, safeStorage, shell, systemPreferences } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { catalog } from './models.mjs';

const base = import.meta.dirname;
const page = join(base, 'settings.html');
const directory = join(app.getPath('userData'), 'MiniSkydive');
const file = join(directory, 'settings.bin');
const mac = process.platform === 'darwin';
const exe = join(base, 'runtime', 'MiniSkydive', mac ? 'MiniSkydive' : 'MiniSkydive.exe');
const panels = new Map();
let consoleWindow, worker, pending, companion, emergency;
let phase = 'idle';
let revision = 0;
function state() {
  return { phase, revision, running: phase === 'running' };
}
function notify(next) {
  if (phase === next) return;
  phase = next;
  revision++;
  for (const wc of panels.keys()) if (!wc.isDestroyed()) wc.send('vivi:control-state', state());
}

export const ownsMini = win => Boolean(win && (isLayer(win) || win === consoleWindow || win === settingsWindow));

export function attachMini(wc, bridge, codeDir, blocked = () => false, providers) {
  panels.set(wc, { bridge, codeDir, blocked, providers });
  wc.once('destroyed', () => panels.delete(wc));
  wc.on('will-navigate', event => event.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  return wc.loadFile(page);
}

let consoleLanguage;
function setConsoleLanguage(locale) {
  consoleLanguage = locale;
  if (worker?.stdin.writable) worker.stdin.write(JSON.stringify({ locale }) + '\n');
  if (consoleWindow && !consoleWindow.isDestroyed()) {
    void consoleWindow.webContents.executeJavaScript("document.documentElement.lang = " + JSON.stringify(consoleLanguage)).catch(() => {});
  }
}
export function updateLocale(locale) {
  if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(locale)) return;
  setConsoleLanguage(locale);
  for (const wc of panels.keys()) if (!wc.isDestroyed()) wc.send('vivi:locale', locale);
}

let settingsWindow;
export function showMini(bridge, codeDir, locale) {
  updateLocale(locale);
  if (settingsWindow) return settingsWindow.focus();
  settingsWindow = new BrowserWindow({ width: 760, height: 790, title: 'MiniSkydive / Freefall',
    webPreferences: { sandbox: true, contextIsolation: true, preload: join(base, 'preload.cjs'),
      additionalArguments: ['--vivi-language=' + locale] } });
  settingsWindow.once('closed', () => { settingsWindow = undefined; });
  return attachMini(settingsWindow.webContents, bridge, codeDir);
}

let shutdown;
export function stop() {
  if (phase === 'stopping') return shutdown;
  const children = [companion,worker].filter(child => child?.pid && child.exitCode === null && child.signalCode === null);
  notify('stopping');
  shutdown = Promise.all(children.map(child => new Promise(resolve => child.once('exit', resolve))))
    .then(() => { notify('idle'); });
  if (emergency) globalShortcut.unregister('Control+Shift+F12');
  emergency = false;
  companion?.kill();
  companion = undefined;
  const closing = consoleWindow;
  consoleWindow = undefined;
  closing?.destroy();
  worker?.kill();
  worker = undefined;
  return shutdown;
}
app.on('before-quit', stop);

async function launch(config, session) {
  notify('starting');
  delete config.modelProfiles;
  setConsoleLanguage(config.locale || (config.zh ? 'zh' : 'en'));
  const local = !config.websocket && ['auto',mac ? 'macos':'windows'].includes(config.agent.device_target);
  const native = local && (mac || config.engine !== 'freefall');
  const winMini = native && !mac;
  let peer;
  config.interface = native ? 'native' : 'vivi';
  config.floating = local && !native;
  const nonce = randomUUID();

  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(home|userprofile|systemroot|windir|appdata|localappdata|path|temp|tmp|tmpdir|lang|comspec)$/i.test(key)));
  const child = spawn(exe, [], { cwd: directory, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  worker = child;
  child.stdin.on('error', () => child.kill());
  child.once('exit', () => {
    session?.close();
    if (worker === child) stop();
  });
  const runTask = !mac && config.engine === 'freefall' && ['background','guide','dry-run'].includes(config.controlMode)
    ? taskRunner(child,config,env,nonce) : undefined;
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('timeout')); }, 60000);
    const fail = () => { clearTimeout(timer); reject(new Error('startup')); };
    child.once('error', fail);
    child.once('exit', fail);
    createInterface({ input: child.stdout }).on('line', line => {
      if (worker === child) runTask?.(line);
      if (/^READY [0-9]+$/.test(line)) { clearTimeout(timer); resolve(line.slice(6)); }
    });
    child.stdin.write(JSON.stringify({ nonce, config }) + '\n');
  });
  if (worker !== child) return;
  const host = '127.0.0.1:' + port;
  if (native) {
    const name = config.engine === 'freefall' ? 'Freefall' : 'MiniSkydive';
    const endpoint = 'ws://' + host + '/v1/session';
    const environment = { ...env, VIVI_ENDPOINT: endpoint, VIVI_SESSION: nonce, VIVI_LANG:config.zh ? "zh" : "en" };
    if (name === 'Freefall') {
      environment.VIVI_MODEL = config.llm.model;
      environment.VIVI_DESTINATION = config.destination;
    }
    if (mac) emergency = globalShortcut.register('Control+Shift+F12', stop);
    environment.VIVI_CAPTIONS = config.captions === false ? '0' : '1';
    const binary = mac ? join(base,'runtime',name + '.app','Contents','MacOS',name) : exe;
    const ui = spawn(binary, mac ? [] : ['--native-mini'], { cwd:directory, env:environment, windowsHide:true, stdio:winMini ? ['pipe','pipe','ignore'] : 'ignore' });
    companion = ui;
    ui.once('exit', () => { if (companion === ui) stop(); });
    await new Promise((resolve,reject) => { ui.once('spawn',resolve); ui.once('error',reject); });
    if (companion !== ui) return;
    if (mac) { notify('running'); return; }
    peer = ui;
    ui.stdin.on('error', () => ui.kill());
  }
  const win = new BrowserWindow({ width: 860, height: 670, title: config.engine === 'freefall' ? 'Freefall' : 'MiniSkydive',
    ...(local && floatingOptions()),
    webPreferences: { sandbox: true, contextIsolation: true, ...(local && {preload: join(base,'bar.cjs')}), partition: 'mini-' + randomUUID() } });
  consoleWindow = win;
  win.setContentProtection(!config.showOwnWindow);
  const wc = win.webContents;
  wc.on('will-navigate', event => event.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.session.setPermissionRequestHandler((sender, permission, callback, details) => {
    if (sender !== wc || permission !== 'media' || !details.mediaTypes?.length ||
        !details.mediaTypes.every(type => type === 'audio')) return callback(false);
    if (!mac) return callback(true);
    void systemPreferences.askForMediaAccess('microphone').then(ok => {
      if (wc.isDestroyed()) return;
      callback(ok);
      if (!ok) void explainPermission('mic',consoleLanguage?.startsWith('zh'));
    }, () => callback(false));
  });
  wc.session.webRequest.onBeforeSendHeaders((details, callback) => {
    const url = new URL(details.url);
    if (url.host !== host || !['ws:', 'http:'].includes(url.protocol)) return callback({ cancel: true });
    callback({ requestHeaders: { ...details.requestHeaders, 'X-Vivi-Session': nonce } });
  });
  const shortcuts = [];
  function register(key, callback) {
    if (!globalShortcut.register(key, callback)) return false;
    shortcuts.push(key);
    return true;
  }
  win.once('closed', () => {
    for (const key of shortcuts) globalShortcut.unregister(key);
    if (consoleWindow === win) {
      consoleWindow = undefined;
      stop();
    }
  });
  wc.once('render-process-gone', () => { if (consoleWindow === win) stop(); });
  await win.loadURL('http://' + host + '/console');
  if (!win.isDestroyed()) await wc.executeJavaScript('document.documentElement.lang = ' + JSON.stringify(consoleLanguage) + ';\n' + await readFile(join(base, 'locale.js'), 'utf8') + '\n' + await readFile(join(base, 'draw.js'), 'utf8'));
  if (local && !win.isDestroyed()) {
    await mountBar(win, config, register, peer);
    if (peer) {
      createInterface({input:peer.stdout}).on('line', line => {
        if (!line.startsWith('VIVI ') || wc.isDestroyed()) return;
        try { wc.send('vivi:paint',{native:JSON.parse(line.slice(5))}); } catch {}
      });
    }
  }
  if (!local && !win.isDestroyed()) await wc.executeJavaScript("document.getElementById('stopBtn')?.addEventListener('click',()=>window.close())");
  if (worker === child && !win.isDestroyed()) notify('running');
  if (config.shortcuts && !win.isDestroyed()) {
    const previousCount = shortcuts.length;
    register('Alt+Space', () => win.isVisible() ? win.hide() : win.show());
    register('Control+Space', () => { void wc.executeJavaScript('document.getElementById("micBtn").click()'); });
    register('Alt+D', () => {
      win.show();
      void wc.executeJavaScript('(document.getElementById("palette") || document.getElementById("mini-draw")).click()');
    });
    if (shortcuts.length - previousCount < 3) dialog.showErrorBox('MiniSkydive', config.zh
      ? '部分快捷键已被系统占用，请使用控制台按钮。' : 'Some shortcuts are already in use. Use the console buttons.');
  }
}

ipcMain.handle('vivi:mini', async (event, action, input) => {
  const owner = panels.get(event.sender);
  if (!owner || !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== pathToFileURL(page).href) throw new Error('Local settings required');
  if (action === 'stop') return stop();
  if (action === 'status') {
    const actual = mac && input?.probe ? await workerAccess(exe) : {};
    return {
      input:actual.input,
      ...state(),
      screen: !mac || (actual.screen !== false && systemPreferences.getMediaAccessStatus('screen') === 'granted'),
      access: !mac || (actual.access !== false && systemPreferences.isTrustedAccessibilityClient(false)),
      mic: systemPreferences.getMediaAccessStatus('microphone'),
    };
  }
  if (action === 'permissions') {
    if (mac) return explainPermission(['access','input','mic'].includes(input?.kind) ? input.kind : 'screen', (input?.zh ?? consoleLanguage?.startsWith('zh')));
    return shell.openExternal('ms-settings:privacy-microphone');
  }
  if (owner.blocked()) throw new Error('enterprise_mode');
  if (action === 'load') {
    const defaults = JSON.parse(await readFile(join(base, 'runtime', 'defaults.json'), 'utf8'));
    const saved = await readFile(file).catch(err => { if (err.code !== 'ENOENT') throw err; });
    const data = saved ? JSON.parse(safeStorage.decryptString(saved)) : {};
    for (const key of Object.keys(defaults)) data[key] = { ...defaults[key], ...data[key] };
    // Ignore the retired simulation preference in encrypted profiles.
    defaults.agent.dry_run = data.agent.dry_run = false;
    owner.models = await catalog(owner.bridge, owner.codeDir, await Promise.resolve(owner.providers?.()).catch(() => []));
    const labels = rows => rows.map(({ id, label }) => ({ id, label }));
    return { data, defaults, vision: labels(owner.models.vision), speech: labels(owner.models.speech), mac };
  }
  if (!['save','start'].includes(action)) throw new Error('Unsupported action');
  input.agent.dry_run = false;
  input.token ??= '';
  input.fallback ??= '';
  input.speech ??= '';
  input.engine ??= 'miniskydive';
  if (!['freefall','miniskydive'].includes(input.engine)) throw new Error('Unsupported engine');
  if (action === 'start' && (phase !== 'idle' || pending || worker)) return 'busy';
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID();
  await writeFile(temp, safeStorage.encryptString(JSON.stringify(input)), { mode: 0o600 });
  await rename(temp, file);
  if (action === 'save') return;
  if (consoleWindow) { consoleWindow.show(); return true; }
  if (phase !== 'idle' || pending || worker) throw new Error('Busy');
  const freefall = input.engine === 'freefall';
  const windowsTask = freefall && !mac && ['guide','background','dry-run'].includes(input.controlMode);
  if (freefall && !mac) {
    input.interface = 'vivi';
    input.privateApp = (input.privateApp || '').trim();
    if (windowsTask && ![30,60,120,300].includes(Number(input.timeLimit || 30))) throw new Error('Time limit');
    if (windowsTask && (!/^[\p{L}\p{N} _.-]{0,100}$/u.test(input.privateApp) ||
        (input.controlMode === 'background' && !input.privateApp))) throw new Error('Invalid target');
  }
  if (freefall) {
    input.websocket = '';
    input.agent.device_target = 'auto';
    input.agent.allow_slow_bash = false;
    input.llm.fallback_base_url = input.llm.fallback_model = input.fallback = '';
  }
  if (input.websocket?.trim()) {
    const target = new URL(input.websocket.trim());
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if ((target.protocol !== 'wss:' && !(local && target.protocol === 'ws:')) ||
        target.username || target.password || target.search || target.hash || target.pathname !== '/v1/session') {
      throw new Error('Invalid MiniSkydive endpoint');
    }
    const { zh, captions, shortcuts, showOwnWindow } = input;
    pending = true;
    try {
      const answer = await dialog.showMessageBox({ type: 'warning', title: 'MiniSkydive',
        message: zh ? '允许外部 MiniSkydive 服务实际控制目标设备？' : 'Allow live device control through this external MiniSkydive service?',
        detail: target.origin + '\n' + (zh
          ? '该服务接收任务和语音，使用它自己的模型并控制其目标设备。只连接你信任的服务。'
          : 'This service receives tasks and voice, uses its own models and controls its target device. Connect only to a trusted service.'),
        buttons: zh ? ['取消','连接'] : ['Cancel','Connect'], defaultId: 0, cancelId: 0 });
      if (!answer.response || event.sender.isDestroyed() || owner.blocked()) return false;
      await launch({ zh, captions, shortcuts, showOwnWindow, websocket: target.href, agent: { dry_run: false } });
      return true;
    } catch { stop(); throw new Error('Connection failed'); }
    finally { pending = false; }
  }
  input.websocket = '';
  const vision = owner.models.vision.find(m => m.id === input.vision);
  const speech = owner.models.speech.find(m => m.id === input.audio);
  if ((input.vision && !vision) || (input.audio && !speech)) throw new Error('Unavailable');
  if (vision) {
    Object.assign(input.llm, { base_url: vision.url, model: vision.model, fallback_base_url: '', fallback_model: '' });
    input.token = vision.token;
  }
  if (speech) {
    Object.assign(input.asr, { mode: 'http', endpoint: speech.url, model: speech.model });
    input.speech = speech.token;
  }
  input.llm.base_url = input.llm.base_url.replace(/\/+$/, '');
  const url = new URL(input.llm.base_url);
  const realtime = !freefall && !vision && ['openai_realtime','gemini_live'].includes(input.llm.dialect);
  if (!input.llm.model || (!['https:', 'http:'].includes(url.protocol) && !(realtime && url.protocol === 'wss:'))) throw new Error('Model required');
  const zh = input.zh;
  pending = true;
  try {
    const engine = freefall ? 'Freefall' : 'MiniSkydive';
    const result = await dialog.showMessageBox({ type: 'warning', title: engine,
      message: zh ? `允许 ${engine} 读取屏幕并执行任务？` : `Allow ${engine} to read the screen and run tasks?`,
      detail: [vision?.label || url.origin + ' · ' + input.llm.model, speech?.label || input.asr.mode,
        windowsTask ? [input.controlMode,input.privateApp || (zh ? '整个主屏幕' : 'Primary display'),zh ? '每次任务开始前确认共享。' : 'Confirm sharing for each task.'].join(' · ') :
        zh ? '实控模式 · 将实际操作设备。按 Esc 中断任务。' : 'Live control · Actions affect your device. Press Esc to interrupt.',
        input.agent.allow_slow_bash ? 'Shell enabled' : '', input.llm.fallback_base_url].filter(Boolean).join('\n'),
      buttons: zh ? ['取消','启动'] : ['Cancel','Start'], defaultId: 0, cancelId: 0 });
    if (!result.response || event.sender.isDestroyed()) return false;
    const missing = input.interface === 'vivi' || !['auto',mac?'macos':'windows'].includes(input.agent.device_target) ? await preflight(input,exe) : false;
    if (missing) return missing;
    if (event.sender.isDestroyed()) return false;
    if (input.llm.fallback_base_url && !input.fallback && input.token &&
        new URL(input.llm.fallback_base_url).origin !== url.origin) throw new Error('Separate fallback key required');
    if (owner.blocked()) throw new Error('enterprise_mode');
    let session;
    if (mac && freefall) {
      input.destination = [url.origin, input.llm.model, speech?.label || input.asr.mode].join(' · ');
    }
    if (freefall && (windowsTask || input.interface !== 'vivi')) {
      const row = { api:'openai-chat-completions', ...(vision || { id:'manual', model:input.llm.model, url:input.llm.base_url, token:input.token }) };
      row.api ||= 'openai-chat-completions';
      session = await visionSession(row, async () => row.runtime ? (await owner.providers(row.id)).find(r => r.id === row.id) : row, owner.blocked);
      input.llm.base_url = session.url;
      input.token = session.token;
    } else if (vision?.runtime || (vision?.api && vision.api !== 'openai-chat-completions')) {
      const resolve = async () => {
        if (!vision.runtime) return vision;
        const rows = await owner.providers(vision.id);
        return Array.isArray(rows) ? rows.find(row => row.id === vision.id) : undefined;
      };
      session = await visionSession(vision, resolve, owner.blocked);
      input.llm.base_url = session.url;
      input.token = session.token;
    }
    try { await launch(input, session); }
    catch (error) { session?.close(); throw error; }
    return true;
  } catch { stop(); throw new Error('MiniSkydive startup failed'); }
  finally { pending = false; }
});
