import { lanMonitor } from './vivi-vos-lan.mjs';
import { createRequire } from 'node:module';
import { checkHttp, checkSsh, connectionOptions, sshSessions } from './vivi-vos-ports.mjs';
import { app, BrowserWindow, WebContentsView, clipboard, dialog, ipcMain, safeStorage, session } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { appSkillName, startAgentSkills } from './vivi-vos-skills.mjs';
import { startVosAsrBridge } from './vivi-vos-asr.mjs';
import { vosAppId, vosAppStatus, vosInstallOptions, vosLifecycleRequest, vosStoreSearch, vosTaskResult } from './vivi-vos-apps.mjs';
import { certFingerprint, vosOrigin, vosRequest } from './vivi-vos-client.mjs';
import { createVosGateway } from './vivi-vos-gateway.mjs';
import { createVosHttpTransport } from './vivi-vos-http.mjs';
import { startVosCapabilityGateway } from './vivi-vos-capabilities.mjs';
import { capabilitySocket } from './skills/.capability-socket.mjs';
import { appendVosLog } from './vivi-vos-log.mjs';
import { createSessionHostStore, hostOptionsOf, selectVosHost } from './vivi-vos-session-hosts.mjs';

function warnVos(message, error) {
  appendVosLog('vos.log', 'WARN', 'vos', message, error);
}
import fsSync from 'node:fs';
import os from 'node:os';

// The VOS logger resolves its directory from the desktop userData logs folder
// shared with the main process (`<userData>/logs/vos.log`).
if (process.env.VH_VOS_LOG_DIR === undefined) {
  try { process.env.VH_VOS_LOG_DIR = app.getPath('userData'); } catch (_error) { /* app not ready; fall back to the default directory */ }
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = () => moduleDir;

const managerPath = () => path.join(projectDir(), 'vivi-vos-hosts.html');
const file = () => path.join(app.getPath('userData'), 'vivi-vos-hosts.json');
let sessionHosts;
const sessionHostStore = () => sessionHosts ??= createSessionHostStore(path.join(app.getPath('userData'), 'vivi-vos-session-hosts.json'));
const instances = new Map();
const contexts = new Map();
let manager;
let selectedKey;
async function pickKey() {
  const { canceled, filePaths } = await dialog.showOpenDialog(manager.owner || manager, {
    title: app.getLocale().startsWith('zh') ? '选择 SSH 私钥' : 'Select SSH private key',
    properties: ['openFile', 'showHiddenFiles'],
  });
  if (canceled || !filePaths[0]) return;
  if (/\.pub$/i.test(filePaths[0])) {
    throw new Error(app.getLocale().startsWith('zh') ? '请选择私钥文件，不要选择 .pub 公钥。' : 'Choose the private key, not its .pub file.');
  }
  return filePaths[0];
}
async function approveSkill(host, id, operation) {
  const zh = app.getLocale().startsWith('zh');
  const { response } = await dialog.showMessageBox({
    type: operation ? 'warning' : 'question',
    message: operation ? {
      restart: zh ? '重启此应用？正在运行的任务可能中断。' : 'Restart this app? Running tasks may stop.',
      reconcile: zh ? '修复此应用的共享目录映射？' : 'Repair the exposed paths of this app?',
      'restart-p2p': zh ? '重启此 P2P 会话？连接将暂时中断。' : 'Restart this P2P session? Connectivity will be interrupted.',
    }[operation] : zh ? '允许本机会话访问此应用的数据？' : 'Allow this local session to access app data?',
    detail: [host.name,host.origin,host.username,id].join(' · '),
    buttons: zh ? ['取消','允许一次'] : ['Cancel','Allow once'], defaultId:0,cancelId:0,
  });
  return response === 1;
}

let agentSkills;
const ssh = sshSessions(refreshSkills);
app.once('before-quit', () => ssh.close());

/**
 * Overlay the packaged capability transport onto the desktop profile.
 *
 * The profile's `node_modules` resolves before the bundled dsh installation,
 * so a packaged application gains an updated `vh-capabilities` transport
 * without rebuilding its sealed ASAR. `resources/vos/capability-transport`
 * carries the compiled package; absent (source and fresh CI builds), the
 * bundled copy wins and this is a no-op.
 */
function stageCapabilityTransport() {
  const source = path.join(moduleDir, 'capability-transport');
  if (!fsSync.existsSync(path.join(source, 'package.json'))) {
    appendVosLog('vos.log', 'INFO', 'vos', `stageCapabilityTransport skipped: no package.json in ${source}`);
    return;
  }
  if (!fsSync.existsSync(path.join(source, 'lib', 'index.js'))) {
    appendVosLog('vos.log', 'WARN', 'vos', `stageCapabilityTransport skipped: missing lib/index.js in ${source}`);
    return;
  }
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
  const target = path.join(home, 'profiles', 'desktop', 'node_modules', '@deepseek-ai', 'dsh-host-vh-capabilities');
  try {
    fsSync.cpSync(source, target, { recursive: true, force: true, dereference: true });
    appendVosLog('vos.log', 'INFO', 'vos', `stageCapabilityTransport copied ${source} -> ${target}`);
  } catch (error) {
    appendVosLog('vos.log', 'ERROR', 'vos', `stageCapabilityTransport failed: ${source} -> ${target}`, error);
    throw error;
  }
}

async function approveSsh(host, command) {
  const zh = app.getLocale().startsWith('zh');
  const { sshUser, sshPort } = connectionOptions(host);
  const choice = await dialog.showMessageBox({
    type: 'warning',
    message: zh ? '允许 Agent 执行以下 SSH 命令并读取输出？' : 'Allow the agent to run this SSH command and read its output?',
    detail: [host.name, sshUser + '@' + new URL(host.origin).hostname + ':' + sshPort, command].join('\n'),
    buttons: zh ? ['取消','执行一次'] : ['Cancel','Run once'], defaultId: 0, cancelId: 0,
  });
  return choice.response === 1;
}
function refreshSkills() {
  void agentSkills?.refresh().catch((error) => { warnVos('refresh local VOS skills failed', error); console.warn('Could not refresh local VOS skills'); });
}
let skillsDirectory;

async function skillCall(host, route, options) {
  let token = await platformToken(host);
  if (route.startsWith('/app/com.ictrek.hybrag/')) {
    const response = await hostSession(host).fetch(host.origin + '/app/com.ictrek.hybrag/api/v1/auth/vos-token-exchange', {
      method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('HybRAG authentication failed');
    token = (await response.json()).token;
    if (!token || typeof token !== 'string') throw new Error('HybRAG token unavailable');
  }
  return client(host, route, { ...options, token });
}

let mail;
export function updateMailLocale(locale) {
  mail?.updateLocale(locale);
  void import('./vivibot/main.mjs').then(bot=>bot.updateLocale(locale)).catch(()=>{});
}
export async function showMail(locale) {
  if (!mail) throw new Error('Mail unavailable');
  await mail.show(locale);
}

async function setupSkills() {
  const entry = app.isPackaged
    ? path.join(process.resourcesPath, 'openmail', 'bridge.mjs')
    : path.resolve(moduleDir, '../../../scripts/openmail/bridge.mjs');
  try {
    mail = await import(pathToFileURL(entry).href);
  } catch (error) {
    warnVos(`load mail adapter failed: ${entry}`, error);
    console.warn('Could not load the mail adapter');
  }
  const root = path.join(app.getPath('userData'), 'agent');
  const staticSkillsDir = app.isPackaged ? path.join(moduleDir, 'skills')
    : path.resolve(moduleDir, '../../../skills');
  const reimbursement = path.join(staticSkillsDir, 'reimbursement');
  agentSkills = await startAgentSkills({
    root, reimbursement, staticSkillsDir, mail: mail?.mailBridge(), hosts: loadHosts, hostForSession, ssh, approveSsh,
    call: skillCall,
    approve: approveSkill,
    approveRepair: approveSkill,
  }).catch((error) => {
    appendVosLog('vos.log', 'ERROR', 'vos', 'setupSkills startAgentSkills failed', error);
    throw error;
  });
  appendVosLog('vos.log', 'INFO', 'vos', `setupSkills ready: dir=${agentSkills.dir} staticSkillsDir=${staticSkillsDir}`);
  skillsDirectory = agentSkills.dir;
  app.once('will-quit', () => agentSkills.close());
  await agentSkills.refresh().catch((error) => { warnVos('initial refresh local VOS skills failed', error); console.warn('Could not refresh local VOS skills'); });
  refreshSkills();
}
let writes = Promise.resolve();

async function loadHosts() {
  await writes;
  try { return JSON.parse(await fs.readFile(file(), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function changeHosts(change) {
  const result = writes.then(async () => {
    let hosts = [];
    try { hosts = JSON.parse(await fs.readFile(file(), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const next = await change(hosts);
    const tmp = file() + '.' + randomUUID();
    try {
      await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600, flag: 'wx' });
      await fs.rename(tmp, file());
    } finally {
      await fs.rm(tmp, { force: true });
    }
    return next;
  });
  writes = result.catch(() => {});
  return result;
}

function publicHosts(hosts) {
  return hosts.map(host => {
    const { id, name, origin, username, pin } = host;
    return { id, name, origin, username, pin, hasSavedSsh: !!host.savedSsh, sshConnected: ssh.has(id), ...connectionOptions(host) };
  });
}

function configureCertificates(partition, host) {
  const hostname = new URL(host.origin).hostname;
  partition.setCertificateVerifyProc(host.pin ? (request, callback) => {
    if (request.hostname !== hostname) return callback(-3);
    const certificate = request.certificate?.data;
    callback(typeof certificate === 'string' && certFingerprint(certificate) === host.pin ? 0 : -2);
  } : null);
}

// Probe without cookies or credentials. Never accept a failed chain in this session.
async function verifyHost(host) {
  const probe = session.fromPartition('vivi-probe-' + randomUUID(), { cache: false });
  const hostname = new URL(host.origin).hostname;
  let observed;
  probe.setCertificateVerifyProc((request, callback) => {
    if (request.hostname !== hostname || !request.certificate?.data) return callback(-2);
    const cert = request.certificate;
    observed = {
      pin: certFingerprint(cert.data), result: request.verificationResult,
      from: cert.validStart * 1000, to: cert.validExpiry * 1000,
    };
    callback(host.pin ? (observed.pin === host.pin ? 0 : -2) : -3);
  });
  try {
    await vosRequest(probe.fetch.bind(probe), host.origin, '/ping', { expectJson: false });
    return host.pin || (host.lanDevice ? observed?.pin : undefined) || '';
  } catch (error) {
    if (!observed) throw error;
    if (host.pin && host.pin !== observed.pin) throw new Error('VOS_PIN_MISMATCH');
    if (host.pin || !['net::ERR_CERT_AUTHORITY_INVALID', 'net::ERR_CERT_COMMON_NAME_INVALID'].includes(observed.result)
        || !(observed.from <= Date.now() && Date.now() < observed.to)) throw error;
  } finally {
    probe.setCertificateVerifyProc(null);
    await probe.closeAllConnections();
  }
  const zh = app.getLocale().startsWith('zh');
  const fingerprint = observed.pin.toUpperCase().match(/../g).join(':');
  const choice = await dialog.showMessageBox(manager.owner || manager, {
    type: 'warning', defaultId: 0, cancelId: 0, noLink: true,
    buttons: zh ? ['取消', '信任并连接'] : ['Cancel', 'Trust and connect'],
    message: zh ? '信任这台 VOS 主机的证书？' : 'Trust this VOS certificate?',
    detail: host.origin + '\n\nSHA-256\n' + fingerprint + '\n\n' + (zh
      ? '系统无法验证此证书。请向管理员核对指纹，确认一致后再发送登录信息。'
      : 'The system cannot verify this certificate. Check the fingerprint with your administrator before sending credentials.'),
  });
  if (choice.response !== 1) throw new Error('VOS_TRUST_CANCELLED');
  return observed.pin;
}

function hostSession(host) {
  const partition = session.fromPartition('persist:vivi-vos-' + host.id + (host.pin ? '-' + host.pin : ''));
  configureCertificates(partition, host);
  return partition;
}

async function login(host, partition) {
  if (!host.password || !safeStorage.isEncryptionAvailable()) throw new Error('Set a VOS username and password first.');
  const password = safeStorage.decryptString(Buffer.from(host.password, 'base64'));
  const response = await vosRequest(partition.fetch.bind(partition), host.origin, '/v1000/user/login', {
    json: { username: host.username, password, application: 'nas' },
  });
  const token = response?.data?.access_token;
  if (!token) throw new Error('VOS did not return an access token.');
  const expires = Number(response.data.expires_in);
  const lifetime = Number.isFinite(expires) && expires > 0 ? Math.min(240, expires / 2) : 120;
  const refreshToken = typeof response.data.refresh_token === 'string' && response.data.refresh_token
    ? response.data.refresh_token : undefined;
  return { token, refreshToken, expiresIn: Number.isFinite(expires) && expires > 0 ? expires : undefined, until: Date.now() + lifetime * 1000 };
}

async function platformCredentials(host) {
  const cached = contexts.get(host.id);
  if (cached && cached.until > Date.now()) return cached;
  const fresh = await login(host, hostSession(host));
  contexts.set(host.id, fresh);
  return fresh;
}

async function refreshCredentials(host) {
  contexts.delete(host.id);
  return await platformCredentials(host);
}

async function hostForSession(sessionId) {
  const hosts = await loadHosts();
  const state = await sessionHostStore().loadState();
  return selectVosHost(hosts, state.sessions, sessionId, state.lastSelected);
}

export async function listVosHostOptions() {
  const state = await sessionHostStore().loadState();
  return hostOptionsOf(await loadHosts(), state.lastSelected);
}

export async function getVosSessionHost(sessionId) {
  return await sessionHostStore().get(sessionId);
}

export async function setVosSessionHost(sessionId, hostId) {
  return await sessionHostStore().set(sessionId, hostId, await loadHosts());
}

async function platformToken(host) {
  return (await platformCredentials(host)).token;
}

function client(host, route, options) {
  const partition = hostSession(host);
  return vosRequest(partition.fetch.bind(partition), host.origin, route, options);
}

const reconnectWindow = new WeakMap();
function openRemote(host, route) {
  const key = host.id + ':' + route;
  const existing = instances.get(key);
  if (existing && !existing.isDestroyed()) { existing.focus(); return; }
  const win = new BrowserWindow({
    title: host.name,
    width: 1280, height: 840,
    webPreferences: {
      session: hostSession(host), contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  instances.set(key, win);
  reconnectWindow.set(win, next => {
    const destination = new URL(route, next.origin);
    if (destination.origin !== next.origin || destination.username || destination.password) return;
    host = next;
    void win.loadURL(destination.href).catch(() => {});
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      if (target.origin === host.origin && !target.username && !target.password) {
        void win.loadURL(target.href);
      }
    } catch { /* ignore invalid destinations */ }
    return { action: 'deny' };
  });
  const sameOrigin = (event, url) => {
    try { if (new URL(url).origin !== host.origin) event.preventDefault(); }
    catch { event.preventDefault(); }
  };
  win.webContents.on('will-navigate', sameOrigin);
  win.webContents.on('will-redirect', sameOrigin);

  win.on('closed', () => { instances.delete(key); });
  void win.loadURL(new URL(route, host.origin).href).catch(() => {
      if (!win.isDestroyed()) void dialog.showMessageBox(win, { message: 'Could not open ' + host.name, detail: 'Check its network and TLS certificate.' });
    });
}


const sidebarViews = new Map();
const sidebarRequests = new WeakMap();
const networkAllowed = () => true;
const lan = lanMonitor({
  load: loadHosts, commit: changeHosts, allowed: networkAllowed,
  async onMove(host) {
    contexts.delete(host.id);
    ssh?.disconnect(host.id);
    await hostSession(host).closeAllConnections();
    try { await platformToken(host); } catch { /* The next request can retry after startup. */ }
    refreshSkills();
    for (const [key, win] of instances) {
      if (key.startsWith(host.id + ':') && !win.isDestroyed()) reconnectWindow.get(win)?.(host);
    }
    for (const pane of sidebarViews.values()) {
      if (pane.id === host.id) pane.open(host);
    }
  },
});
let discoveryTimer;
function monitorLan() {
  if (discoveryTimer) return;
  const refresh = () => {
    void loadHosts().then(hosts => hosts.length && lan.scan()).catch(() => {});
  };
  refresh();
  discoveryTimer = setInterval(refresh, 45000);
  discoveryTimer.unref();
}
app.once('before-quit', () => clearInterval(discoveryTimer));

// Only trusted desktop IPC handlers call this. The renderer never supplies a URL or session.
export async function vosSidebar(owner, input, language) {
  const {op, id, bounds, key} = input || {};
  const previous = sidebarViews.get(owner);
  if (op === 'close') {
    if (sidebarRequests.get(owner) === key) sidebarRequests.delete(owner);
    if (previous?.key === key) previous?.close();
    return;
  }
  if (!networkAllowed()) throw new Error('Network access is disabled');
  if (op === 'open-bot') {
    // The desktop IPC handler verifies the sender and supplies its owning window.
    const allowed = () => networkAllowed() && !owner.isDestroyed() &&
      owner.webContents.getURL().startsWith('dsh-app://app/');
    if (!allowed()) throw new Error('ViviBot requires the desktop application window');
    const { openBot } = await import('./vivibot/main.mjs');
    await openBot(owner, language, allowed, undefined, botAccounts);
    return { ok: true };
  }
  if (op === 'list') {
    monitorLan();
    return (await loadHosts()).map(host => ({
      id:host.id, name:host.name, origin:host.origin, conflict:lan.conflicts.has(host.id),
    }));
  }
  if (!['show','resize'].includes(op) || typeof key !== 'string' || !key ||
      ![bounds?.x,bounds?.y,bounds?.width,bounds?.height].every(Number.isFinite)) throw new Error('Invalid panel');
  const zoom = owner.webContents.getZoomFactor();
  const size = owner.getContentBounds();
  const x = Math.max(0, Math.round(bounds.x * zoom));
  const y = Math.max(0, Math.round(bounds.y * zoom));
  const rect = {x,y,width:Math.max(0,Math.min(size.width-x,Math.round(bounds.width*zoom))),
    height:Math.max(0,Math.min(size.height-y,Math.round(bounds.height*zoom)))};
  if (op === 'resize') {
    if (previous?.key === key) previous.view.setBounds(rect);
    return;
  }
  if (typeof id !== 'string') throw new Error('Invalid host');
  if (!id && manager && !manager.webContents.isDestroyed() && manager.webContents !== previous?.view.webContents) {
    (manager.owner || manager).focus();
    throw new Error('VOS host manager already open');
  }
  sidebarRequests.set(owner, key);
  const host = id ? (await loadHosts()).find(item => item.id === id) : null;
  if (id && !host) throw new Error('Unknown host');
  if (owner.isDestroyed() || sidebarRequests.get(owner) !== key) return;
  previous?.close();

  const locale = String(language || app.getLocale());
  const view = new WebContentsView({webPreferences:{
    contextIsolation:true, sandbox:true, nodeIntegration:false,
    ...(host ? { session:hostSession(host) } : {
      preload:path.join(projectDir(),'vivi-vos-hosts-preload.cjs'),
      additionalArguments:[locale.startsWith('zh') ? '--vivi-language=zh' : '--vivi-language=en'],
    }),
  }});
  const wc = view.webContents;
  const parent = owner.webContents;
  let origin;
  function close() {
    if (sidebarViews.get(owner)?.view !== view) return;
    sidebarViews.delete(owner);
    owner.off('closed',close);
    parent.off('did-start-navigation',navigate);
    parent.off('render-process-gone',close);
    if (!owner.isDestroyed()) owner.contentView.removeChildView(view);
    if (manager?.webContents === wc) { manager = undefined; selectedKey = undefined; }
    if (!wc.isDestroyed()) wc.close();
  }
  function navigate(event) {
    if (event.isMainFrame && !event.isSameDocument) close();
  }
  function open(target) {
    origin = target.origin;
    void wc.loadURL(origin + '/').catch(() => {
      if (!wc.isDestroyed() && origin === target.origin && !owner.isDestroyed()) {
        void dialog.showMessageBox(owner, {type:'warning', message:locale.startsWith('zh')
          ? '无法打开 VOS，请检查网络连接和主机证书。' : 'Cannot open VOS. Check the network and host certificate.'});
      }
    });
  }
  sidebarViews.set(owner,{id,key,view,close,open});
  owner.once('closed',close);
  parent.on('did-start-navigation',navigate);
  parent.once('render-process-gone',close);
  wc.once('destroyed',close);
  wc.setWindowOpenHandler(() => ({action:'deny'}));
  const guard = (event, url) => {
    try {
      const next = new URL(url);
      if (!origin || next.origin !== origin || next.username || next.password) event.preventDefault();
    } catch { event.preventDefault(); }
  };
  wc.on('will-navigate',guard);
  wc.on('will-redirect',guard);
  owner.contentView.addChildView(view);
  view.setBounds(rect);
  if (host) open(host);
  else {
    manager = { webContents: wc, owner }; selectedKey = undefined;
    await wc.loadFile(managerPath());
  }
}

ipcMain.handle('vivi:vos-hosts', async (event, command, data = {}) => {
  if (!manager || event.sender !== manager.webContents || !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pathToFileURL(managerPath()).href) {
    throw new Error('VOS host settings are available only in the desktop manager.');
  }
  const hosts = await loadHosts();
  if (command === 'pick-ssh-key') {
    const file = await pickKey();
    if (!file || manager?.webContents !== event.sender) return null;
    selectedKey = { id: randomUUID(), file };
    return { id: selectedKey.id, name: path.basename(file) };
  }
  if (command === 'discover') {
    const found = await lan.scan();
    const saved = await loadHosts();
    return found.flatMap(item => {
      const known = saved.filter(host => host.lanDevice === item.device || new URL(host.origin).hostname === item.address);
      const conflict = known.some(host => lan.conflicts.has(host.id));
      return known.length && !conflict ? [] : [{ ...item, conflict }];
    });
  }
  if (command === 'list') return publicHosts(hosts);
  if (command === 'save') {
    const origin = vosOrigin(data.origin, data.webPort);
    const name = String(data.name || new URL(origin).hostname).trim().slice(0, 100);
    const username = String(data.username ?? '').trim().slice(0, 200);
    const pin = String(data.pin ?? '').replace(/[:\s]/g, '').toLowerCase();
    if (pin && !/^[0-9a-f]{64}$/.test(pin)) throw new Error('Enter a SHA-256 certificate fingerprint.');
    const password = String(data.password ?? '');
    if (password.length > 1024 || !username) throw new Error('Enter valid VOS credentials.');
    if (password && !safeStorage.isEncryptionAvailable()) throw new Error('The operating-system credential store is unavailable.');
    let previous;
    let updated;
    let fresh;
    const next = await changeHosts(async (items) => {
      const existing = items.find((host) => host.origin === origin && host.username === username);
      previous = existing;
      updated = {
        lanDevice: lan.deviceAt(origin) || (existing?.origin === origin ? existing.lanDevice : undefined),
        ...connectionOptions({ ...existing, ...data }),
        id: existing?.id || randomUUID(), name, origin, username, pin: pin || existing?.pin || '',
        password: password ? safeStorage.encryptString(password).toString('base64') : existing?.password,
      };
      if (existing?.pin && existing.pin !== updated.pin && existing.password && !password) {
        throw new Error('VOS_PIN_REENTER_PASSWORD');
      }
      if (!updated.password) throw new Error('VOS_LOGIN_REQUIRED');
      updated.pin = await verifyHost(updated);
      if (existing?.savedSsh && existing.sshPort === updated.sshPort && existing.sshUser === updated.sshUser && existing.pin === updated.pin) {
        updated.savedSsh = existing.savedSsh;
      }
      const validation = session.fromPartition('vivi-validation-' + randomUUID(), { cache: false });
      configureCertificates(validation, updated);
      try {
        fresh = await login(updated, validation);
      } finally {
        await validation.closeAllConnections();
        await validation.clearStorageData();
      }
      return [...items.filter((item) => item.id !== updated.id), updated];
    });
    if (previous && previous.pin !== updated.pin) {
      for (const [key, win] of instances) if (key.startsWith(previous.id + ':')) win.destroy();
      const old = hostSession(previous);
      await old.closeAllConnections();
      await old.clearStorageData();
    }
    ssh.disconnect(updated.id);
    lan.conflicts.delete(updated.id);
    contexts.delete(updated.id);
    if (fresh) contexts.set(updated.id, fresh);
    hostSession(updated);
    asrBridge?.invalidateModels();
    refreshSkills();
    return publicHosts(next);
  }
  const host = hosts.find((item) => item.id === data.id);
  if (!host) throw new Error('VOS host was removed.');
  if (command === 'debug-ping') return checkHttp(host);
  if (command === 'check-ssh') {
    const { sshUser, sshPort } = connectionOptions(host);
    const zh = app.getLocale().startsWith('zh');
    if (!sshUser) throw new Error('SSH user required');
    let password = String(data.password || '');
    let credential;
    let keyPath;
    if (data.saved) {
      if (!host.savedSsh) throw new Error('SSH credentials unavailable');
      const saved = JSON.parse(safeStorage.decryptString(Buffer.from(host.savedSsh, 'base64')));
      password = saved.password;
      keyPath = saved.keyPath;
    } else if (data.key === true) {
      if (data.keyId !== undefined) {
        if (!selectedKey || data.keyId !== selectedKey.id) {
          throw new Error(zh ? '请重新选择 SSH 私钥文件。' : 'Select the SSH private key file again.');
        }
        keyPath = selectedKey.file;
        selectedKey = undefined;
      } else {
        keyPath = await pickKey();
        if (!keyPath) return false;
      }
    }
    if (keyPath) {
      try {
        const info = await fs.stat(keyPath);
        if (!info.isFile() || info.size > 65536) throw new Error();
        credential = { privateKey: await fs.readFile(keyPath), passphrase: password || undefined };
      } catch { throw new Error('Select a readable SSH private key'); }
    } else {
      if (!password) throw new Error(zh ? '请填写 SSH 密码' : 'Enter an SSH password');
      credential = { password };
    }
    const { Client } = createRequire(app.isPackaged ? path.join(app.getAppPath(), 'package.json') : import.meta.url)('ssh2');
    let connection;
    await checkSsh(Client, host, credential, async fingerprint => {
      const choice = await dialog.showMessageBox(manager.owner || manager, {
        type: 'warning', message: zh ? '请向管理员核对 SSH 主机指纹' : 'Verify the SSH host fingerprint with your administrator',
        detail: sshUser + '@' + new URL(host.origin).hostname + ':' + sshPort + '\n' + fingerprint,
        buttons: zh ? ['取消','核对无误并连接'] : ['Cancel','Verify and connect'], defaultId: 0, cancelId: 0,
      });
      return choice.response === 1;
    }, client => { connection = client; });
    try {
      const same = item => item.id === host.id && item.sshPort === host.sshPort && item.sshUser === host.sshUser && item.pin === host.pin;
      if (data.remember === true) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage unavailable');
        const savedSsh = safeStorage.encryptString(JSON.stringify({ password, keyPath })).toString('base64');
        await changeHosts(async items => items.map(item => same(item) ? {...item, savedSsh} : item));
      }
      if (!(await loadHosts()).some(same)) throw new Error('Host changed');
      ssh.connect(host.id, connection);
      return true;
    } catch (error) { connection.destroy(); throw error; }
  }
  if (command === 'forget-ssh') {
    ssh.disconnect(host.id);
    return publicHosts(await changeHosts(async items => items.map(item => item.id === host.id ? {...item, savedSsh:undefined} : item)));
  }
  if (command === 'disconnect-ssh') {
    ssh.disconnect(host.id);
    return publicHosts(hosts);
  }
  if (command === 'delete') {
    ssh.disconnect(host.id);
    for (const [key, win] of instances) if (key.startsWith(host.id + ':')) win.close();
    contexts.delete(host.id);
    await hostSession(host).clearStorageData();
    const remaining = await changeHosts((items) => items.filter((item) => item.id !== host.id));
    asrBridge?.invalidateModels();
    refreshSkills();
    return publicHosts(remaining);
  }
  if (command === 'reconnect') {
    if (!host.password) throw new Error('VOS_LOGIN_REQUIRED');
    await verifyHost(host);
    contexts.delete(host.id);
    const partition = hostSession(host);
    await partition.closeAllConnections();
    await partition.clearStorageData();
    await partition.clearCache().catch((error) => {
      appendVosLog('vos.log', 'WARN', 'vos', `reconnect clearCache failed for host=${host.id}`, error);
    });
    const fresh = await platformCredentials(host);
    contexts.set(host.id, fresh);
    asrBridge?.invalidateModels();
    refreshSkills();
    for (const [key, win] of instances) {
      if (key.startsWith(host.id + ':') && !win.isDestroyed()) reconnectWindow.get(win)?.(host);
    }
    for (const pane of sidebarViews.values()) {
      if (pane.id === host.id) pane.open(host);
    }
    return publicHosts(await loadHosts());
  }
  if (command === 'probe') {
    if (data.refreshModels === true) asrBridge?.invalidateModels();
    await client(host, '/ping', { expectJson: false });
    if (!host.password) return { online: true, apps: [], models: [], signedIn: false };
    const token = await platformToken(host);
    const response = await client(host, '/v1000/app/list?page_num=1&page_size=200', { token });
    const items = Array.isArray(response.data) ? response.data : response.data?.data;
    if (!Array.isArray(items)) throw new Error('Unexpected VOS app list response.');
    const apps = items.filter((item) =>
      /^[a-zA-Z0-9._-]{1,150}$/.test(item.app_id) && item.state !== 'uninstalled'
    ).map(({ app_id, name, version, state }) => ({ id: app_id, name, version, state }));
    let models = [];
    let catalogError = '';
    try {
      const response = await client(host, '/api/com.ictrek.v-scheduler/api/v1/models', { token });
      const catalog = response.models ?? response.data?.models ?? response.data;
      if (!Array.isArray(catalog)) throw new Error('Unexpected V-Scheduler catalog response.');
      models = catalog;
    } catch (error) { catalogError = error.message; }
    refreshSkills();
    return { online: true, signedIn: true, apps, models, catalogError };
  }
  if (command === 'portal') return openRemote(host, '/');
  const call = async (route, options) => client(host, route, { ...options, token: await platformToken(host) });
  if (command === 'diagnostic-prompt') {
    const id = vosAppId(data.appId);
    const skill = appSkillName(id);
    const prompt = app.getLocale().startsWith('zh')
      ? `请用技能 ${skill} 排查 ${host.origin} 的应用 ${id}。读取应用状态、工作流阶段和最近错误，列出依据和修复建议。不要直接执行变更。`
      : `Use skill ${skill} to diagnose ${id} on ${host.origin}. Inspect app state, workflow stage and last error. Report evidence and propose a repair without applying changes.`;
    clipboard.writeText(prompt);
    return;
  }
  if (command === 'app-status') return vosAppStatus(call, data.appId);
  if (command === 'store') return vosStoreSearch(call, data.keyword);
  if (command === 'install-options') return vosInstallOptions(call, data);
  if (command === 'lifecycle') {
    const operation = vosLifecycleRequest(data.action, data);
    if (data.action === 'install' || data.action === 'upgrade') {
      const { volume_id: _, ...selection } = operation.json;
      const reply = await call('/v1000/app-store/check_compatibility', { json: selection });
      if (reply.data?.compatible === false) throw new Error('The selected release or profile is incompatible with this VOS host.');
    }
    const localized = app.getLocale().startsWith('zh');
    const actions = { restart: ['Restart', '重启'], install: ['Install', '安装'], upgrade: ['Upgrade', '升级'], uninstall: ['Uninstall', '卸载'] };
    const label = actions[data.action][localized ? 1 : 0];
    const { response } = await dialog.showMessageBox(manager.owner || manager, {
      type: 'warning', message: localized ? `在 ${host.name} 上${label} ${data.appId}？` : `${label} ${data.appId} on ${host.name}?`,
      detail: data.action === 'uninstall'
        ? (localized ? '卸载将保留应用的持久化数据。' : 'Uninstalling keeps the app’s persistent data.')
        : data.version ? `${host.origin} · ${data.version}` : host.origin,
      buttons: [localized ? '取消' : 'Cancel', label], defaultId: 0, cancelId: 0,
    });
    if (response !== 1) return null;
    return (await call(operation.path, { json: operation.json })).data;
  }
  if (command === 'task') {
    const taskId = String(data.taskId ?? '');
    if (!/^[a-zA-Z0-9_-]{1,150}$/.test(taskId)) throw new Error('Invalid VOS task ID.');
    const response = await call('/v1000/async-task/get?task_id=' + encodeURIComponent(taskId));
    return vosTaskResult(response.data);
  }
  throw new Error('Unknown VOS hosts command.');
});

export function showVosHosts() {
  try {
    if (manager && !manager.webContents.isDestroyed()) { (manager.owner || manager).focus(); return; }
    manager = new BrowserWindow({
      title: 'ViviHarness · VOS',
      width: 930, height: 765, minWidth: 650, minHeight: 520, autoHideMenuBar: true,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 } } : {}),
      webPreferences: {
        additionalArguments: [
          app.getLocale().startsWith('zh') ? '--vivi-language=zh' : '--vivi-language=en',
          '--vivi-standalone',
        ],
        preload: path.join(projectDir(), 'vivi-vos-hosts-preload.cjs'),
        contextIsolation: true, sandbox: true, nodeIntegration: false,
      },
    });
    manager.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    manager.webContents.on('will-navigate', (event) => event.preventDefault());
    manager.on('closed', () => { manager = undefined; selectedKey = undefined; });
    void manager.loadFile(managerPath()).catch((error) => {
      appendVosLog('vos.log', 'ERROR', 'vos', 'showVosHosts loadFile failed', error);
    });
    appendVosLog('vos.log', 'INFO', 'vos', `showVosHosts opened manager window ${managerPath()}`);
  } catch (error) {
    appendVosLog('vos.log', 'ERROR', 'vos', 'showVosHosts failed', error);
    throw error;
  }
}

let asrBridge;
let vosGateway;
let capabilityGateway;

export async function configureVosAsr() {
  const environment = () => ({
    origin: asrBridge.origin, key: asrBridge.key,
    ...(skillsDirectory === undefined ? {} : { skillsDir: skillsDirectory }),
    gateway: vosGateway,
    ...(capabilityGateway === undefined ? {} : { capabilityPort: capabilityGateway.port }),
  });
  if (asrBridge) return environment();
  appendVosLog('vos.log', 'INFO', 'vos', `configureVosAsr start home=${process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')} userData=${process.env.VH_VOS_LOG_DIR ?? ''}`);
  stageCapabilityTransport();
  appendVosLog('vos.log', 'INFO', 'vos', 'configureVosAsr stageCapabilityTransport done');
  const gatewayTransport = createVosHttpTransport();
  vosGateway = createVosGateway({
    loadHosts,
    credentials: platformCredentials,
    transport: gatewayTransport,
    hostForSession,
    refreshCredentials,
  });
  // The Host's capability plugin reads this contract at boot; write it before
  // the Host starts so the first launch already serves the capability sockets.
  capabilityGateway = await startVosCapabilityGateway({
    loadHosts,
    credentials: platformCredentials,
    transport: gatewayTransport,
    gateway: vosGateway,
    hostForSession,
  }).then((started) => {
    // The Host reads this before its capability plugin loads; setting it on the
    // main process environment keeps older shells (which build the Host env
    // from `process.env`) working without their own change.
    process.env.VH_GATEWAY_PORT = String(started.port);
    // The Photocraft tools resolve their endpoint from the environment, and
    // the image-studio node-management skill dials this pipe directly.
    process.env.VH_PHOTOCRAFT_ENDPOINT = `http://127.0.0.1:${String(started.port)}/__vh/egress/photocraft`;
    process.env.VH_SCHEDULER_SOCKET = capabilitySocket('v-scheduler');
    return started;
  }).catch((error) => {
    warnVos(`capability gateway unavailable for home=${process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')}`, error);
    console.warn('desktop capability gateway unavailable:', error instanceof Error ? error.message : error);
    return undefined;
  });
  await setupSkills().catch((error) => { warnVos('setupSkills failed', error); console.warn('Could not initialize local VOS skills'); });
  appendVosLog('vos.log', 'INFO', 'vos', `configureVosAsr setupSkills done skillsDir=${skillsDirectory ?? ''}`);
  asrBridge = await startVosAsrBridge({
    hosts: loadHosts,
    hostForSession,
    async request(host, route, { method = 'GET', body, headers, signal, timeoutMs } = {}) {
      const token = await platformToken(host);
      const timeout = timeoutMs === 0 ? undefined : AbortSignal.timeout(timeoutMs ?? (method === 'GET' ? 15_000 : 120_000));
      const signals = [...(signal ? [signal] : []), ...(timeout ? [timeout] : [])];
      return hostSession(host).fetch(new URL(route, host.origin).href, {
        method, body, headers: { ...headers, authorization: 'Bearer ' + token },
        redirect: 'error',
        ...(signals.length === 0 ? {} : { signal: signals.length === 1 ? signals[0] : AbortSignal.any(signals) }),
      });
    },
  });
  appendVosLog('vos.log', 'INFO', 'vos', `configureVosAsr ready origin=${asrBridge.origin} capabilityPort=${capabilityGateway?.port ?? 'none'}`);
  return environment();
}

let mini;
export async function showMiniSkydive(directory, locale) {
  try {
    const entry = app.isPackaged
      ? path.join(process.resourcesPath, 'miniskydive', 'main.mjs')
      : path.resolve(moduleDir, '../../../scripts/miniskydive/main.mjs');
    mini = await import(pathToFileURL(entry).href);
    return await mini.showMini(await configureVosAsr(), directory, locale);
  } catch (error) {
    appendVosLog('vos.log', 'ERROR', 'vos', `showMiniSkydive failed: ${directory}`, error);
    throw error;
  }
}

export function isVosWindow(window) {
  return mini?.ownsMini(window) || window === manager || [...instances.values()].includes(window);
}

export function closeVosRuntime() {
  mini?.stop?.();
  agentSkills?.close();
  asrBridge?.close?.();
  capabilityGateway?.close();
  capabilityGateway = undefined;
  ssh.close();
  for (const win of instances.values()) if (!win.isDestroyed()) win.destroy();
  instances.clear();
  if (manager && !manager.webContents.isDestroyed()) (manager.owner ? manager.webContents : manager).destroy();
  contexts.clear();
}

export function listVosHosts() {
  return loadHosts();
}

export const botAccounts = {loadMail:async()=>mail,loadHosts,platformToken,hostSession,vosSidebar,conflict:h=>lan.conflicts.has(h.id)};
