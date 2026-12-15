/** Patch dsh-im so one turn delivers each distinct file digest once and guides a single registration path. */
import { readFile, writeFile } from 'node:fs/promises';

const path = process.argv[2];
if (!path) throw new Error('usage: node set-im-artifact-dedupe.mjs <dsh-im/lib/index.js>');
let source = await readFile(path, 'utf8');

/**
 * Replace one exact compiled-code occurrence.
 * @param {string} label - the behavior being patched.
 * @param {string} before - exact source text expected once.
 * @param {string} after - replacement text.
 */
function replaceOnce(label, before, after) {
  if (source.split(before).length !== 2) {
    throw new Error(`dsh-im: expected one ${label} site; re-check the artifact patch before updating the package`);
  }
  source = source.replace(before, after);
}

replaceOnce(
  'commit artifact',
  'commit(t){if(t?.kind!==Tb||!Xl.has(t))return null;let o=us(t.origin.sessionId,t.origin.turn),a=Ry(t),e=this.#t.get(o);if(e?.get(a)!==t)return null;e.delete(a),e.size===0&&this.#t.delete(o);let i=this.#e.get(o);return i||(i=new Map,this.#e.set(o,i)),i.set(a,t),SX(t)}',
  'commit(t){if(t?.kind!==Tb||!Xl.has(t))return null;let o=us(t.origin.sessionId,t.origin.turn),a=Ry(t),e=this.#t.get(o);if(e?.get(a)!==t)return null;e.delete(a),e.size===0&&this.#t.delete(o);let i=this.#e.get(o);i||(i=new Map,this.#e.set(o,i));for(let s of i.values())if(s.digest===t.digest)return Hg(t),null;i.set(a,t),SX(t)}',
);

replaceOnce(
  'adopt presented artifact',
  '#u(t){let o=us(t.origin.sessionId,t.origin.turn),a=this.#e.get(o);a||(a=new Map,this.#e.set(o,a)),a.set(Ry(t),t)}',
  '#u(t){let o=us(t.origin.sessionId,t.origin.turn),a=this.#e.get(o);a||(a=new Map,this.#e.set(o,a));for(let e of a.values())if(e.digest===t.digest)return Hg(t);a.set(Ry(t),t)}',
);

replaceOnce(
  'return-file guidance',
  'When the user asks to receive a file or generated image, call ${Mb} with its path. Existing files can be sent directly; do not recreate or rename a file solely for delivery. This tool only registers the file; the channel uploads and sends it after your turn finishes. In your reply say the file is prepared or queued, never that it has already been sent or received. The channel reports delivery failures separately.',
  'When the user asks to receive a file or generated image, call present once when that tool is available, otherwise call ${Mb} once. Never call both tools for the same file and never call either tool twice for the same file. Existing files can be sent directly; do not recreate or rename a file solely for delivery. The channel uploads and sends the registered file after your turn finishes. In your reply say the file is prepared or queued, never that it has already been sent or received; when the user asked for only the file, end with no extra text or local file link. The channel reports delivery failures separately.',
);

replaceOnce(
  'return-file tool description',
  'Register a readable file or generated image for delivery through the current IM conversation after this turn. Requires an active IM delivery consumer; in Web, Desktop, or CLI conversations use the host present tool if available. Existing and newly created files are both valid. Success means queued, not sent; do not claim the user has received the file.',
  'Register a readable file or generated image for delivery through the current IM conversation after this turn. Requires an active IM delivery consumer; in Web, Desktop, or CLI conversations use the host present tool if available. Call it once per file and never pair it with the host present tool for that file. Existing and newly created files are both valid. Success means queued, not sent; do not claim the user has received the file.',
);

await writeFile(path, source);
