import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { dialog } from 'electron';

// One outstanding request, cancelled with the corresponding voice/text goal.
export function taskRunner(worker, config, env, nonce) {
  let active;
  const stop = () => { active?.kill(); active = undefined; };
  worker.once('exit',stop);
  return line => {
    if (!line.startsWith('FREEFALL ')) return;
    let request;
    try { request = JSON.parse(line.slice(9)); } catch { return; }
    const { id, goal, port } = request;
    if (!Number.isSafeInteger(id)) return;
    if (request.cancel) { if (active?.requestId === id) stop(); return; }
    if (typeof goal !== 'string' || !Number.isInteger(port) || port < 1 || port > 65535) return;
    stop();
    const endpoint = 'ws://127.0.0.1:' + port + '/v1/session';
    const {privateApp,controlMode,zh} = config;
    const args = ['--brain',endpoint,'--mode',controlMode,'--seconds',String(config.timeLimit || 30)];
    if (config.sharePasswordManagers === true) args.push('--show-password-managers');
    if (privateApp) args.push('--private',privateApp);
    const job = active = spawn(join(import.meta.dirname,'runtime','freefall-windows.exe'),args,{
      env:{ ...env, VIVI_ENDPOINT:endpoint, FREEFALL_OWNER_TOKEN:nonce, FREEFALL_OWNER_BRAIN:endpoint }, windowsHide:true
    });
    job.requestId = id;
    let denied = false, failed = false;
    const replies = [];
    job.stdin.on('error', () => job.kill());
    job.once('error', () => { failed = true; });
    job.stdin.write(goal.replace(/[\r\n\0]+/g,' ') + '\n');
    createInterface({input:job.stdout}).on('line', text => {
      if (text.startsWith('say: ')) replies.push(text.slice(5));
      if (text.includes(' ok=false') || text.startsWith('first capture sent no frame')) failed = true;
    });
    createInterface({input:job.stderr}).on('line', async text => {
      if (active !== job || !text.startsWith('VIVI_CONSENT ')) return;
      const answer = await dialog.showMessageBox({
        type:'warning', title:'Freefall', defaultId:0, cancelId:0,
        message:zh ? '允许本次任务共享画面和输入内容？' : 'Share screen content and input for this task?',
        detail:[config.sharePasswordManagers === true ? (zh ? '注意：密码管理器窗口也会共享。' : 'Warning: password manager windows will also be shared.') : '',goal,privateApp || (zh ? '整个主屏幕' : 'Primary display'),config.llm.model,controlMode,
          text.slice(13).split('Press Enter')[0]].join('\n'),
        buttons:zh ? ['取消','允许本次任务'] : ['Cancel','Allow once']
      }).catch(() => ({response:0}));
      if (active !== job) return;
      denied = answer.response !== 1;
      job.stdin.end(denied ? 'no\n' : 'yes\n');
    });
    job.once('close', code => {
      if (job !== active) return;
      active = undefined;
      if (worker.stdin.writable) worker.stdin.write(JSON.stringify({id,denied,failed:failed || code !== 0,replies})+'\n');
    });
  };
}
