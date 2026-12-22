/**
 * File logger for the desktop VOS runtime.
 *
 * The main process and the VOS modules share one append-only log so startup
 * failures survive a GUI launch (where stderr is not captured). Every write is
 * guarded: logging must never throw into the caller. Messages must not carry
 * tokens, passwords, authorization headers, or user document content.
 */

import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const MAX_BYTES = 2 * 1024 * 1024;
const RETAINED = 2;
const SECRET = /(authorization|bearer|password|token|cookie)[^\s]*\s*[:=]\s*[^\s"',}]+/gi;
const clean = value => {
  let text;
  try { text = String(value); } catch { text = '[unprintable]'; }
  return text.replace(SECRET, '$1=[redacted]');
};

/**
 * Resolve the log directory shared by the main process and the VOS modules.
 * @returns {string} absolute log directory below userData or the temp fallback.
 */
export function vosLogDirectory() {
  const base = process.env.VH_VOS_LOG_DIR
    ?? (typeof process.env.APPDATA === 'string' && process.env.APPDATA
      ? join(process.env.APPDATA, '@deepseek-ai', 'dsh-desktop')
      : join(tmpdir(), 'vivi-harness'));
  return join(base, 'logs');
}

function rotate(file) {
  try {
    if (!existsSync(file) || statSync(file).size <= MAX_BYTES) return;
    for (let index = RETAINED; index >= 1; index -= 1) {
      const from = index === 1 ? file : `${file}.${String(index - 1)}`;
      const to = `${file}.${String(index)}`;
      if (existsSync(from)) renameSync(from, to);
    }
  } catch (_error) { /* rotation is best effort; the write below still appends */ }
}

/**
 * Append one formatted line to a log file.
 * @param {string} file - log file name inside the VOS log directory.
 * @param {string} level - INFO | WARN | ERROR.
 * @param {string} scope - short component name, e.g. main or vos.
 * @param {string} message - human-readable message; secrets are redacted.
 * @param {unknown} [error] - optional error whose stack is appended.
 * @returns {void}
 */
export function appendVosLog(file, level, scope, message, error) {
  try {
    const directory = vosLogDirectory();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, file);
    rotate(path);
    const time = new Date().toISOString();
    const detail = error === undefined ? '' : ` ${clean(error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : error)}`;
    appendFileSync(path, `${time} ${level} [${scope}] ${clean(message)}${detail}\n`, { mode: 0o600 });
  } catch (_error) { /* a logging failure must never affect the runtime */ }
}

/** Logger bound to one file name. @param {string} file - log file name. @returns {(level: string, scope: string, message: string, error?: unknown) => void} writer. */
export function vosLogger(file) {
  return (level, scope, message, error) => { appendVosLog(file, level, scope, message, error); };
}
