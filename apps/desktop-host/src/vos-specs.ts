/**
 * Correctness-gate spec storage for the Desktop VOS host. Mirrors
 * gateway/correctness-specs.mjs without tenant ownership: the Desktop user owns
 * `<DSH_HOME>/.dsh/correctness-gate/`.
 */

import { chmodSync } from 'node:fs'
import { mkdir, open, readdir, readFile, rename, rm, rmdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'

/** Largest uploaded standard document the settings panel accepts. */
export const MAX_SPEC_UPLOAD_BYTES = 20 * 1024 * 1024

const MAX_SEGMENT_LENGTH = 80

/** Upload extensions the Agent's compiler reads with stdlib only. */
export const SPEC_UPLOAD_EXTENSIONS = ['.md', '.txt', '.docx']

/**
 * A single path segment (unit or scene) that stays inside the specs root.
 * @param value - candidate segment.
 * @returns true when the segment is safe to join.
 */
export function isSafeSegment(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SEGMENT_LENGTH) return false
  if (value === '.' || value === '..' || value.startsWith('.')) return false
  if (/[\u0000-\u001f\\/:*?"<>|]/.test(value)) return false
  return !value.endsWith(' ') && !value.endsWith('.')
}

/**
 * A browser upload filename: one segment with a supported extension, never hidden.
 * @param value - raw filename from the upload query.
 * @returns true when the filename is acceptable.
 */
export function isSafeUploadName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 120) return false
  if (value === '.' || value === '..' || value.startsWith('.')) return false
  if (/[\u0000-\u001f\\/*?"<>|]/.test(value)) return false
  if (value.endsWith(' ') || value.endsWith('.')) return false
  const lower = value.toLowerCase()
  return SPEC_UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext) && value.length > ext.length)
}

/**
 * The correctness-gate data root under a DSH home.
 * @param home - DSH home directory.
 * @returns absolute path of the correctness-gate data root.
 */
export function specsRoot(home: string): string {
  return join(home, '.dsh', 'correctness-gate')
}

/**
 * The uploaded standard-document directory.
 * @param home - DSH home directory.
 * @returns absolute path.
 */
export function uploadsDir(home: string): string {
  return join(specsRoot(home), 'uploads')
}

/**
 * The compiled spec-pack directory.
 * @param home - DSH home directory.
 * @returns absolute path.
 */
export function packsDir(home: string): string {
  return join(specsRoot(home), 'specs')
}

async function writeAtomicBytes(path: string, data: Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${String(process.pid)}.${randomBytes(6).toString('hex')}.tmp`
  const handle = await open(tmp, 'wx', 0o600)
  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
  chmodSync(tmp, 0o600)
  await rename(tmp, path)
  chmodSync(path, 0o600)
}

function packVersion(yaml: string): string {
  const match = /^version:\s*([^\s#]+)/m.exec(yaml)
  return match?.[1] ?? 'unknown'
}

/** One uploaded standard document. */
export interface SpecUploadEntry {
  readonly name: string
  readonly size: number
  readonly uploadedAt: number
}

/** One compiled spec pack. */
export interface SpecPackEntry {
  readonly unit: string
  readonly scene: string
  readonly version: string
}

/**
 * List the user's uploads and compiled packs for the settings panel.
 * @param home - DSH home directory.
 * @returns uploads and packs, sorted by name.
 */
export async function listSpecState(home: string): Promise<{ uploads: SpecUploadEntry[]; packs: SpecPackEntry[] }> {
  const uploadNames = await readdir(uploadsDir(home)).catch(() => [] as string[])
  const uploads: SpecUploadEntry[] = []
  for (const name of [...uploadNames].sort()) {
    if (!isSafeUploadName(name)) continue
    const info = await stat(join(uploadsDir(home), name)).catch(() => undefined)
    if (!info?.isFile()) continue
    uploads.push({ name, size: info.size, uploadedAt: Math.round(info.mtimeMs) })
  }

  const unitEntries = await readdir(packsDir(home), { withFileTypes: true }).catch(() => [])
  const packs: SpecPackEntry[] = []
  for (const unitEntry of unitEntries) {
    if (!unitEntry.isDirectory() || !isSafeSegment(unitEntry.name)) continue
    const files = await readdir(join(packsDir(home), unitEntry.name)).catch(() => [] as string[])
    for (const file of [...files].sort()) {
      if (!file.endsWith('.yaml')) continue
      const scene = file.slice(0, -'.yaml'.length)
      if (!isSafeSegment(scene)) continue
      const yaml = await readFile(join(packsDir(home), unitEntry.name, file), 'utf8').catch(() => '')
      packs.push({ unit: unitEntry.name, scene, version: packVersion(yaml) })
    }
  }
  return { uploads, packs }
}

/**
 * Store one uploaded standard document.
 * @param home - DSH home directory.
 * @param name - upload filename.
 * @param data - raw document bytes.
 * @returns what was stored.
 */
export async function saveSpecUpload(home: string, name: string, data: Buffer): Promise<{ name: string; size: number }> {
  if (!isSafeUploadName(name)) throw new Error('invalid upload name')
  if (data.byteLength === 0) throw new Error('upload body is empty')
  if (data.byteLength > MAX_SPEC_UPLOAD_BYTES) throw new Error('upload exceeds size limit')
  await mkdir(uploadsDir(home), { recursive: true, mode: 0o700 })
  await writeAtomicBytes(join(uploadsDir(home), name), data)
  return { name, size: data.byteLength }
}

/**
 * Delete one uploaded standard document.
 * @param home - DSH home directory.
 * @param name - upload filename.
 * @returns true when a file was removed.
 */
export async function deleteSpecUpload(home: string, name: string): Promise<boolean> {
  if (!isSafeUploadName(name)) throw new Error('invalid upload name')
  try {
    await rm(join(uploadsDir(home), name))
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

/**
 * Delete one compiled spec pack and prune its unit directory when empty.
 * @param home - DSH home directory.
 * @param unit - unit directory name.
 * @param scene - scene name without the `.yaml` extension.
 * @returns true when a pack was removed.
 */
export async function deleteSpecPack(home: string, unit: string, scene: string): Promise<boolean> {
  if (!isSafeSegment(unit) || !isSafeSegment(scene)) throw new Error('invalid pack name')
  const path = join(packsDir(home), unit, `${scene}.yaml`)
  let removed = false
  try {
    await rm(path)
    removed = true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  try {
    await rmdir(join(packsDir(home), unit))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOTEMPTY' && code !== 'ENOENT') throw error
  }
  return removed
}
