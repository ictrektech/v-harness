import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

const base = import.meta.dirname;
let layer;
export const isLayer = win => Boolean(win && win === layer);

export function floatingOptions() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const w = Math.min(504, width);
  return { width:w, height:84, x:x + Math.floor((width-w)/2), y:y+height-105,
    show:false, frame:false, transparent:true, resizable:false, hasShadow:false,
    alwaysOnTop:true, skipTaskbar:true, ...(process.platform === 'darwin' && { type:'panel' }) };
}

export async function mountBar(win, config, register, peer) {
  const wc = win.webContents;
  const overlay = new BrowserWindow({
    ...floatingOptions(), ...screen.getPrimaryDisplay().bounds, focusable:false, enableLargerThanScreen:true,
    fullscreenable:false, webPreferences:{ sandbox:true, contextIsolation:true, preload:join(base,'bar.cjs') },
  });
  layer = overlay;
  overlay.setIgnoreMouseEvents(true);
  overlay.setContentProtection(!config.showOwnWindow);
  overlay.setAlwaysOnTop(true, 'floating');
  win.setAlwaysOnTop(true, 'screen-saver');
  for (const view of [overlay,win]) {
    if (process.platform === 'darwin') view.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true, skipTransformProcessType:true});
  }
  let preview = false;
  let drawing = false;
  let bounds = win.getBounds();
  const paint = data => { if (!overlay.isDestroyed()) overlay.webContents.send('vivi:paint',data); };
  const reset = () => {
    drawing = false;
    overlay.setIgnoreMouseEvents(true);
    paint({tool:'off',clear:true});
  };
  function onCommand(event, key, value) {
    if (event.sender !== wc || event.senderFrame !== wc.mainFrame || overlay.isDestroyed()) return;
    if (key === 'quit') win.close();
    if (peer?.stdin.writable && ['toggle','interrupt','goal','clear','settings','frame'].includes(key)) {
      if (key === 'goal' && (typeof value !== 'string' || !value.trim() || value.length > 32768)) return;
      if (key === 'frame' && !preview) return;
      peer.stdin.write(JSON.stringify({[key === 'frame' ? 'preview' : key]:key === 'goal' ? value : true}) + '\n');
    }
    if (key === 'blur' && win.isFocused()) win.blur();
    if (key === 'paint' && value?.constructor === String && value.length < 250000) paint({snapshot:value});
    if (key === 'clear') paint({clear:true});
    if (key === 'tool' && ['pen','arrow','circle','off'].includes(value)) {
      drawing = value !== 'off';
      overlay.setIgnoreMouseEvents(!drawing);
      paint({tool:value});
    }
    if (key === 'preview' && preview !== Boolean(value)) {
      preview = Boolean(value);
      reset();
      if (preview) {
        bounds = win.getBounds();
        const area = screen.getDisplayMatching(bounds).workArea;
        win.setBounds({x:area.x+12,y:area.y+12,width:Math.min(area.width-24,860),height:Math.min(area.height-24,670)});
      } else win.setBounds(bounds);
    }
  }
  function reposition() {
    if (win.isDestroyed() || overlay.isDestroyed()) return;
    overlay.setBounds(screen.getPrimaryDisplay().bounds);
    const {x,y,width,height} = floatingOptions();
    bounds = {x,y,width,height};
    if (!preview) win.setBounds(bounds);
  }
  ipcMain.on('vivi:bar',onCommand);
  screen.on('display-metrics-changed',reposition);
  screen.on('display-removed',reposition);
  win.on('hide', () => {
    if (!overlay.isDestroyed() && drawing) {
      reset();
      wc.send('vivi:paint',{reset:true});
    }
  });
  win.once('closed', () => {
    screen.off('display-metrics-changed',reposition);
    screen.off('display-removed',reposition);
    ipcMain.off('vivi:bar',onCommand);
    overlay.destroy();
    if (layer === overlay) layer = undefined;
  });
  await overlay.loadFile(join(base,'ink.html'));
  await wc.executeJavaScript('document.head.appendChild(document.createElement("style")).textContent='+JSON.stringify(await readFile(join(base,'bar.css'),'utf8')));
  const name = config.engine === 'freefall' ? 'Freefall' : 'MiniSkydive';
  await wc.executeJavaScript('window.barInfo=' + JSON.stringify({name,peer:Boolean(peer),mode:!process.platform.startsWith('win') || name !== 'Freefall' ? 'drive' : config.controlMode || 'drive'}) + ';\n' +
    await readFile(join(base,'bar.js'),'utf8'));
  if (win.isDestroyed()) return;
  overlay.showInactive();
  win.showInactive();
  if (!register('Control+Shift+F12', () => win.destroy())) {
    const {dialog} = await import('electron');
    dialog.showErrorBox(name,config.zh ? 'Ctrl+Shift+F12 已被占用。点击悬浮条 × 可结束会话。' :
      'Ctrl+Shift+F12 is unavailable. Click × on the bar to end the session.');
  }
}
