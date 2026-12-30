import { app, dialog, shell, systemPreferences } from 'electron';
import { basename, dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const panes = {
  screen:['ScreenCapture','屏幕与系统音频录制','Screen & System Audio Recording'],
  access:['Accessibility','辅助功能','Accessibility'],
  input:['ListenEvent','输入监控','Input Monitoring'],
  mic:['Microphone','麦克风','Microphone'],
};

export async function workerAccess(executable) {
  try {
    const {stdout} = await promisify(execFile)(executable,['--permissions'],{timeout:15000});
    return JSON.parse(stdout.trim().split('\n').at(-1));
  } catch { return {}; }
}

export async function explainPermission(kind, zh) {
  if (kind === 'mic') {
    const status = systemPreferences.getMediaAccessStatus('microphone');
    if (status === 'granted') return 'granted';
    if (status === 'restricted') return 'restricted';
    if (status !== 'denied' && await systemPreferences.askForMediaAccess('microphone')) return 'granted';
  }
  const [key,cn,en] = panes[kind];
  const bundle = basename(dirname(dirname(dirname(process.execPath))));
  const name = bundle.endsWith('.app') ? bundle : app.getName()+'.app';
  const reasons = {
    screen:['实控需要读取屏幕。请选择上方的屏幕录制列表，避开下方的仅系统音频列表。','Live control requires screen access. Use the upper list, above System Audio Recording Only.'],
    access:['实控需要发送鼠标和键盘操作。','Live control sends mouse and keyboard events.'],
    input:['实控需要检测中断按键，以便及时中断操作。','Live control needs to detect interrupt keys so it can interrupt automation.'],
    mic:['只有语音输入需要麦克风。也可以取消并输入文字。','Only voice input needs the microphone. You can cancel and type.'],
  };
  const plus = kind !== 'mic';
  const {response} = await dialog.showMessageBox({
    type:'info', message:zh ? '请为 '+name+' 开启「'+cn+'」' : 'Allow '+en+' for '+name,
    detail:zh ? reasons[kind][0]+'\n\n在「隐私与安全性 → '+cn+'」中打开 '+name+' 的开关。'+
      (plus ? '找不到时，点列表下方的「＋」，从「应用程序」选择 '+name+'。' : '') +
      '\n授权后完全退出应用（⌘Q），重新打开并再次启动。' :
      reasons[kind][1]+'\n\nIn Privacy & Security → '+en+', enable '+name+'. '+
      (plus ? 'If missing, click + below the list and select '+name+' in Applications. ' : '')+
      'Quit with ⌘Q, reopen the app and start again.',
    buttons:zh ? ['打开系统设置','稍后'] : ['Open System Settings','Later'],cancelId:1,
  });
  if (response === 0) await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_'+key);
  return 'permissions';
}
export async function preflight(config, executable) {
  if (process.platform !== 'darwin' || !['auto','macos'].includes(config.agent.device_target)) return;
  if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return explainPermission('screen',config.zh);
  const actual = await workerAccess(executable);
  if (![actual.screen,actual.access,actual.input].every(flag => flag === true || flag === false)) throw new Error('Permission check failed');
  if (!actual.screen) return explainPermission('screen',config.zh);
  if (!actual.access || !systemPreferences.isTrustedAccessibilityClient(false)) return explainPermission('access',config.zh);
  if (!actual.input) return explainPermission('input',config.zh);
}
