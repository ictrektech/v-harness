import * as desktop from './desktop.mjs';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';

let runtime, locale;
let policy = () => false;
export function setNetworkPolicy(check) {
  policy = check;
  runtime?.applyPolicy(check);
}
function load() {
  runtime ??= desktop;
  runtime.applyPolicy(policy);
  return runtime;
}
export const owns = win => runtime?.owns(win) ?? false;
export function updateLocale(value) {
  if (typeof value !== 'string') return;
  locale = value;
  runtime?.updateLocale(value).catch(() => console.warn('Vivi Mail language update failed'));
}
export function connectFromBot(data,allowed) {
  return load().connectFromBot(data,allowed);
}
export function show(value) {
  locale = value || locale;
  return load().show(locale);
}
export function mailBridge(blocked = () => false) {
  const key = randomBytes(32).toString('hex');
  return {
    async install(root, dir, port) {
      const config = join(root, 'openmail.curl');
      const target = join(dir, 'openmail');
      await mkdir(target, {recursive:true,mode:0o700});
      await writeFile(config, 'header = "Authorization: Bearer '+key+'"\n', {mode:0o600});
      const command = 'curl --silent --show-error --fail-with-body --noproxy "*" --config '+
        JSON.stringify(config.replaceAll('\\','/'))+' -H "Content-Type: application/json" '+
        '--data-binary @- http://127.0.0.1:'+port+'/openmail';
      const guide = await readFile(new URL('./SKILL.md',import.meta.url),'utf8');
      await writeFile(join(target,'SKILL.md'), guide.replace('VIVI_MAIL_COMMAND',command), {mode:0o600});
    },
    async handle(req, send) {
      if (blocked() || req.headers.origin || req.headers.authorization !== 'Bearer '+key)
        return send(403,{error:'denied'});
      if (req.method !== 'POST') return send(405,{error:'post_required'});
      let size=0;
      const chunks=[];
      for await (const chunk of req) {
        if ((size+=chunk.length)>24117248) return send(413,{error:'too_large'});
        chunks.push(chunk);
      }
      let input;
      try { input=JSON.parse(Buffer.concat(chunks).toString()); }
      catch { return send(400,{error:'invalid_json'}); }
      try { return send(200,await load().request(input,locale)); }
      catch (err) {
        const message=err?.message;
        const known=['busy','unsupported','invalid_request','unknown_account','invalid_address',
          'missing_recipient','invalid_draft','invalid_archive','encrypted_servers_required','send_unconfirmed',
          'configuration_required'];
        return send(known.includes(message)?400:502,{error:known.includes(message)?message:'operation_failed'});
      }
    }
  };
}
export const importCalendar = (locale,task)=>load().importCalendar(locale,task);
