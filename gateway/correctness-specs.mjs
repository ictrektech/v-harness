/**
 * Per-tenant correctness-gate specs: user-uploaded standard documents and the
 * compiled spec packs the Agent writes after the user confirms them.
 *
 * Storage lives in the tenant's own home so the Agent can read it inside the
 * jail without any gateway round trip:
 *   <home>/.dsh/correctness-gate/uploads/<name>            uploaded source docs
 *   <home>/.dsh/correctness-gate/specs/<unit>/<scene>.yaml compiled packs
 *
 * The gateway owns upload writes (atomic, chowned to the tenant) so a browser
 * upload never touches the filesystem directly; compiled packs are written by
 * the Agent in the conversation and only listed/deleted from settings.
 *
 * @module v-harness/gateway/correctness-specs
 */

import { chmodSync } from 'node:fs';
import { chown, mkdir, open, readdir, readFile, rename, rm, rmdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

/** Largest uploaded standard document the gateway accepts. */
export const MAX_SPEC_UPLOAD_BYTES = 20 * 1024 * 1024;

const MAX_SEGMENT_LENGTH = 80;

/** Upload extensions the Agent's compiler reads with stdlib only. */
export const SPEC_UPLOAD_EXTENSIONS = ['.md', '.txt', '.docx'];

/**
 * A single path segment (unit or scene) that stays inside the specs root.
 * @param {unknown} value - candidate segment.
 * @returns {boolean} true when the segment is safe to join.
 */
export function isSafeSegment(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SEGMENT_LENGTH) return false;
  if (value === '.' || value === '..' || value.startsWith('.')) return false;
  if (/[\u0000-\u001f\\/:*?"<>|]/.test(value)) return false;
  return !value.endsWith(' ') && !value.endsWith('.');
}

/**
 * A browser upload filename: one segment with a supported extension, never hidden.
 * @param {unknown} value - raw filename from the upload query or form.
 * @returns {boolean} true when the filename is acceptable.
 */
export function isSafeUploadName(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 120) return false;
  if (value === '.' || value === '..' || value.startsWith('.')) return false;
  if (/[\u0000-\u001f\\/*?"<>|]/.test(value)) return false;
  if (value.endsWith(' ') || value.endsWith('.')) return false;
  const lower = value.toLowerCase();
  return SPEC_UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext) && value.length > ext.length);
}

/**
 * The per-tenant correctness-gate root.
 * @param {string} home - tenant home as the gateway sees it.
 * @returns {string} absolute path of the correctness-gate data root.
 */
export function specsRoot(home) {
  return join(home, '.dsh', 'correctness-gate');
}

/**
 * The uploaded standard-document directory.
 * @param {string} home - tenant home.
 * @returns {string} absolute path.
 */
export function uploadsDir(home) {
  return join(specsRoot(home), 'uploads');
}

/**
 * The compiled spec-pack directory.
 * @param {string} home - tenant home.
 * @returns {string} absolute path.
 */
export function packsDir(home) {
  return join(specsRoot(home), 'specs');
}

/**
 * Write bytes atomically, then hand the file to the tenant when running as root.
 * @param {string} path - destination.
 * @param {Buffer} data - file bytes.
 * @param {{ uid?: number }} [owner] - tenant hand-over, uid doubling as gid.
 * @returns {Promise<void>}
 */
async function writeAtomicBytes(path, data, owner = {}) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${String(process.pid)}.${randomBytes(6).toString('hex')}.tmp`;
  const handle = await open(tmp, 'wx', 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  chmodSync(tmp, 0o600);
  if (process.getuid?.() === 0 && owner.uid !== undefined) await chown(tmp, owner.uid, owner.uid);
  await rename(tmp, path);
  chmodSync(path, 0o600);
  if (process.getuid?.() === 0 && owner.uid !== undefined) await chown(path, owner.uid, owner.uid);
}

/**
 * Parse the version line out of a compiled spec pack.
 * @param {string} yaml - pack contents.
 * @returns {string} the recorded version, or 'unknown'.
 */
function packVersion(yaml) {
  const match = /^version:\s*([^\s#]+)/m.exec(yaml);
  return match?.[1] ?? 'unknown';
}

/**
 * List the tenant's uploads and compiled packs for the settings panel.
 * @param {string} home - tenant home.
 * @returns {Promise<{
 *   uploads: Array<{ name: string, size: number, uploadedAt: number }>,
 *   packs: Array<{ unit: string, scene: string, version: string }>,
 * }>}
 */
export async function listSpecState(home) {
  const uploadNames = await readdir(uploadsDir(home)).catch(() => []);
  const uploads = [];
  for (const name of uploadNames.sort()) {
    if (!isSafeUploadName(name)) continue;
    const info = await stat(join(uploadsDir(home), name)).catch(() => undefined);
    if (!info?.isFile()) continue;
    uploads.push({ name, size: info.size, uploadedAt: Math.round(info.mtimeMs) });
  }

  const unitNames = await readdir(packsDir(home), { withFileTypes: true }).catch(() => []);
  const packs = [];
  for (const unitEntry of unitNames) {
    if (!unitEntry.isDirectory() || !isSafeSegment(unitEntry.name)) continue;
    const files = await readdir(join(packsDir(home), unitEntry.name)).catch(() => []);
    for (const file of files.sort()) {
      if (!file.endsWith('.yaml')) continue;
      const scene = file.slice(0, -'.yaml'.length);
      if (!isSafeSegment(scene)) continue;
      const yaml = await readFile(join(packsDir(home), unitEntry.name, file), 'utf8').catch(() => '');
      packs.push({ unit: unitEntry.name, scene, version: packVersion(yaml) });
    }
  }
  return { uploads, packs };
}

/**
 * Store one uploaded standard document in the tenant's uploads directory.
 * @param {string} home - tenant home.
 * @param {string} name - upload filename.
 * @param {Buffer} data - raw document bytes.
 * @param {{ uid?: number }} [owner] - tenant hand-over.
 * @returns {Promise<{ name: string, size: number }>} what was stored.
 */
export async function saveSpecUpload(home, name, data, owner = {}) {
  if (!isSafeUploadName(name)) throw new Error('invalid upload name');
  if (!Buffer.isBuffer(data)) throw new Error('upload body must be bytes');
  if (data.byteLength === 0) throw new Error('upload body is empty');
  if (data.byteLength > MAX_SPEC_UPLOAD_BYTES) throw new Error('upload exceeds size limit');
  // The Agent reads these files inside the jail as the tenant; directories the
  // gateway creates under the tenant home must belong to the tenant too.
  await mkdir(uploadsDir(home), { recursive: true, mode: 0o700 });
  if (process.getuid?.() === 0 && owner.uid !== undefined) {
    await chown(specsRoot(home), owner.uid, owner.uid);
    await chown(uploadsDir(home), owner.uid, owner.uid);
  }
  await writeAtomicBytes(join(uploadsDir(home), name), data, owner);
  return { name, size: data.byteLength };
}

/**
 * Delete one uploaded standard document.
 * @param {string} home - tenant home.
 * @param {string} name - upload filename.
 * @returns {Promise<boolean>} true when a file was removed.
 */
export async function deleteSpecUpload(home, name) {
  if (!isSafeUploadName(name)) throw new Error('invalid upload name');
  try {
    await rm(join(uploadsDir(home), name));
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Delete one compiled spec pack (deactivate a unit's scene).
 * @param {string} home - tenant home.
 * @param {string} unit - unit directory name.
 * @param {string} scene - scene name without the `.yaml` extension.
 * @returns {Promise<boolean>} true when a pack was removed.
 */
export async function deleteSpecPack(home, unit, scene) {
  if (!isSafeSegment(unit) || !isSafeSegment(scene)) throw new Error('invalid pack name');
  const path = join(packsDir(home), unit, `${scene}.yaml`);
  let removed = false;
  try {
    await rm(path);
    removed = true;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  try {
    await rmdir(join(packsDir(home), unit));
  } catch (error) {
    // The unit still holds other scenes (ENOTEMPTY) or was already gone (ENOENT).
    if (error?.code !== 'ENOTEMPTY' && error?.code !== 'ENOENT') throw error;
  }
  return removed;
}
