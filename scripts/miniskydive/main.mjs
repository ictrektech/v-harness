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
const panels = new Map();
let settingsWindow, consoleWindow, worker, pending;
export const ownsMini = win => Boolean(win && (win === settingsWindow || win === consoleWindow));

export function attachMini(wc, bridge, codeDir, blocked = () => false, providers) {
  panels.set(wc, { bridge, codeDir, blocked, providers });
  wc.once('destroyed', () => panels.delete(wc));
  wc.on('will-navigate', event => event.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  return wc.loadFile(page);
}

export function showMini(bridge, codeDir, locale) {
  if (settingsWindow) return settingsWindow.focus();
  settingsWindow = new BrowserWindow({ width: 760, height: 790, title: 'MiniSkydive',
    webPreferences: { sandbox: true, contextIsolation: true, preload: join(base, 'preload.cjs'),
      additionalArguments: ['--vivi-language=' + (locale.startsWith('zh') ? 'zh' : 'en')] } });
  settingsWindow.once('closed', () => { settingsWindow = undefined; });
  return attachMini(settingsWindow.webContents, bridge, codeDir);
}

function stop() {
  consoleWindow?.destroy();
  worker?.kill();
  worker = undefined;
}
app.on('before-quit', stop);

async function launch(config) {
  const nonce = randomUUID();
  const exe = join(base, 'runtime', 'MiniSkydive', mac ? 'MiniSkydive' : 'MiniSkydive.exe');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(home|userprofile|systemroot|windir|appdata|localappdata|path|temp|tmp|tmpdir|lang|comspec)$/i.test(key)));
  const child = spawn(exe, [], { cwd: directory, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  worker = child;
  child.stdin.on('error', () => child.kill());
  child.once('exit', () => {
    if (worker === child) { worker = undefined; consoleWindow?.destroy(); }
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('timeout')); }, 60000);
    const fail = () => { clearTimeout(timer); reject(new Error('startup')); };
    child.once('error', fail);
    child.once('exit', fail);
    createInterface({ input: child.stdout }).on('line', line => {
      if (/^READY [0-9]+$/.test(line)) { clearTimeout(timer); resolve(line.slice(6)); }
    });
    child.stdin.write(JSON.stringify({ nonce, config }) + '\n');
  });
  if (worker !== child) return;
  const host = '127.0.0.1:' + port;
  const win = new BrowserWindow({ width: 860, height: 670, title: 'MiniSkydive',
    webPreferences: { sandbox: true, contextIsolation: true, partition: 'mini-' + randomUUID() } });
  consoleWindow = win;
  win.setContentProtection(!config.showOwnWindow);
  const wc = win.webContents;
  wc.on('will-navigate', event => event.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.session.setPermissionRequestHandler((sender, permission, callback, details) =>
    callback(sender === wc && permission === 'media' && details.mediaTypes?.every(type => type === 'audio') === true));
  wc.session.webRequest.onBeforeSendHeaders((details, callback) => {
    const url = new URL(details.url);
    if (url.host !== host || !['ws:', 'http:'].includes(url.protocol)) return callback({ cancel: true });
    callback({ requestHeaders: { ...details.requestHeaders, 'X-Vivi-Session': nonce } });
  });
  const shortcuts = [];
  function register(key, callback) {
    if (globalShortcut.register(key, callback)) shortcuts.push(key);
  }
  win.once('closed', () => {
    for (const key of shortcuts) globalShortcut.unregister(key);
    consoleWindow = undefined;
    child.kill();
  });
  await win.loadURL('http://' + host + '/console');
  if (!win.isDestroyed()) await wc.executeJavaScript(await readFile(join(base, 'draw.js'), 'utf8'));
  if (config.shortcuts && !win.isDestroyed()) {
    register('Alt+Space', () => win.isVisible() ? win.hide() : win.show());
    register('Control+Space', () => { void wc.executeJavaScript('document.getElementById("micBtn").click()'); });
    register('Alt+D', () => {
      win.show();
      void wc.executeJavaScript('document.getElementById("mini-draw").click()');
    });
    if (shortcuts.length < 3) dialog.showErrorBox('MiniSkydive', config.zh
      ? '部分快捷键已被系统占用，请使用控制台按钮。' : 'Some shortcuts are already in use. Use the console buttons.');
  }
}

ipcMain.handle('vivi:mini', async (event, action, input) => {
  const owner = panels.get(event.sender);
  if (!owner || !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== pathToFileURL(page).href) throw new Error('Local settings required');
  if (action === 'stop') return stop();
  if (action === 'status') return {
    running: Boolean(consoleWindow),
    screen: !mac || systemPreferences.getMediaAccessStatus('screen') === 'granted',
    access: !mac || systemPreferences.isTrustedAccessibilityClient(false),
    mic: systemPreferences.getMediaAccessStatus('microphone'),
  };
  if (action === 'permissions') {
    if (mac && input === 'mic') return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
    if (mac && input === 'access') return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    if (mac) systemPreferences.isTrustedAccessibilityClient(true);
    return shell.openExternal(mac ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture' : 'ms-settings:privacy-microphone');
  }
  if (owner.blocked()) throw new Error('enterprise_mode');
  if (action === 'load') {
    const defaults = JSON.parse(await readFile(join(base, 'runtime', 'defaults.json'), 'utf8'));
    const saved = await readFile(file).catch(err => { if (err.code !== 'ENOENT') throw err; });
    const data = saved ? JSON.parse(safeStorage.decryptString(saved)) : {};
    for (const key of Object.keys(defaults)) data[key] = { ...defaults[key], ...data[key] };
    owner.models = await catalog(owner.bridge, owner.codeDir, owner.providers?.());
    const labels = rows => rows.map(({ id, label }) => ({ id, label }));
    return { data, defaults, vision: labels(owner.models.vision), speech: labels(owner.models.speech), mac };
  }
  if (!['save','start'].includes(action)) throw new Error('Unsupported action');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID();
  await writeFile(temp, safeStorage.encryptString(JSON.stringify(input)), { mode: 0o600 });
  await rename(temp, file);
  if (action === 'save') return;
  if (consoleWindow) { consoleWindow.show(); return true; }
  if (pending || worker) throw new Error('Busy');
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
        message: zh ? '连接外部 MiniSkydive 服务？' : 'Connect to an external MiniSkydive service?',
        detail: target.origin + '\n' + (zh
          ? '该服务接收任务和语音，使用它自己的模型并控制其目标设备。只连接你信任的服务。'
          : 'This service receives tasks and voice, uses its own models and controls its target device. Connect only to a trusted service.'),
        buttons: zh ? ['取消','连接'] : ['Cancel','Connect'], defaultId: 0, cancelId: 0 });
      if (!answer.response || event.sender.isDestroyed() || owner.blocked()) return false;
      await launch({ zh, captions, shortcuts, showOwnWindow, websocket: target.href, agent: { dry_run: input.agent.dry_run } });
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
  if (!input.llm.model || !['https:', 'http:'].includes(url.protocol)) throw new Error('Model required');
  const zh = input.zh;
  pending = true;
  try {
    const result = await dialog.showMessageBox({ type: 'warning', title: 'MiniSkydive',
      message: zh ? '允许 MiniSkydive 读取屏幕并执行任务？' : 'Allow MiniSkydive to read the screen and run tasks?',
      detail: [vision?.label || url.origin + ' · ' + input.llm.model, speech?.label || input.asr.mode,
        input.agent.dry_run ? 'Dry run' : (zh ? '允许控制设备' : 'Device control enabled'),
        input.agent.allow_slow_bash ? 'Shell enabled' : '', input.llm.fallback_base_url].filter(Boolean).join('\n'),
      buttons: zh ? ['取消','启动'] : ['Cancel','Start'], defaultId: 0, cancelId: 0 });
    if (!result.response || event.sender.isDestroyed()) return false;
    if (mac && !input.agent.dry_run && ['macos','auto'].includes(input.agent.device_target) &&
        (!systemPreferences.isTrustedAccessibilityClient(true) || systemPreferences.getMediaAccessStatus('screen') !== 'granted')) {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
      return 'permissions';
    }
    if (input.llm.fallback_base_url && !input.fallback && input.token &&
        new URL(input.llm.fallback_base_url).origin !== url.origin) throw new Error('Separate fallback key required');
    if (owner.blocked()) throw new Error('enterprise_mode');
    await launch(input);
    return true;
  } catch { stop(); throw new Error('MiniSkydive startup failed'); }
  finally { pending = false; }
});
