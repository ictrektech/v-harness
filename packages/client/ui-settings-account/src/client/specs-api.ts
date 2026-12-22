/** Shared gateway client and types for the correctness-gate standard specs. */

/** One uploaded standard document. */
export interface UploadEntry {
  name: string
  size: number
  uploadedAt: number
}

/** One compiled spec pack: a unit's scene definition. */
export interface PackEntry {
  unit: string
  scene: string
  version: string
}

/** The gateway's answer: the tenant's uploads and compiled packs. */
export interface SpecsDocument {
  uploads: UploadEntry[]
  packs: PackEntry[]
}

/**
 * Read the tenant's uploaded documents and compiled packs.
 * @param signal - aborts the request when the caller unmounts or the query changes.
 * @returns the gateway document.
 */
export async function loadSpecs(signal?: AbortSignal): Promise<SpecsDocument> {
  const response = await fetch('/__vh/specs', { cache: 'no-store', credentials: 'same-origin', ...(signal === undefined ? {} : { signal }) })
  if (!response.ok) throw new Error(`specs: ${String(response.status)}`)
  return await response.json() as SpecsDocument
}

/**
 * Upload one standard document.
 * @param file - the browser file to store under the uploads directory.
 */
export async function uploadSpec(file: File): Promise<void> {
  const response = await fetch(`/__vh/specs/upload?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  })
  if (!response.ok) throw new Error(`specs/upload: ${String(response.status)}`)
}

/**
 * Delete one uploaded standard document.
 * @param name - upload filename.
 */
export async function deleteUpload(name: string): Promise<void> {
  const response = await fetch(`/__vh/specs/upload?name=${encodeURIComponent(name)}`, {
    method: 'DELETE',
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`specs/upload: ${String(response.status)}`)
}

/**
 * Delete one compiled spec pack.
 * @param unit - unit directory name.
 * @param scene - scene name.
 */
export async function deletePack(unit: string, scene: string): Promise<void> {
  const response = await fetch(`/__vh/specs/pack?unit=${encodeURIComponent(unit)}&scene=${encodeURIComponent(scene)}`, {
    method: 'DELETE',
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`specs/pack: ${String(response.status)}`)
}
