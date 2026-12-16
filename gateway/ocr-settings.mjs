/**
 * Local OCR settings stored in each tenant's `reimbursement.json`.
 *
 * Two independent switches share one file: the V-Lens local compute master
 * switch and whether invoice recognition uses that local OCR. Older configs
 * stored only `recognition: local|cloud`; they map to both switches together.
 *
 * @module v-harness/gateway/ocr-settings
 */

export const DEFAULT_OCR_SETTINGS = Object.freeze({
  localCompute: false,
  invoiceOcr: false,
  model: 'auto',
})

/** A rejected settings update with a stable code and user-facing message. */
export class OcrSettingsError extends Error {
  /**
   * @param {string} code - stable error code.
   * @param {string} message - user-facing reason.
   */
  constructor(code, message) {
    super(message)
    this.name = 'OcrSettingsError'
    this.code = code
  }
}

/**
 * Normalize a stored `reimbursement.json` object, accepting the legacy shape.
 * @param {unknown} parsed - parsed JSON value, possibly absent.
 * @returns {{ localCompute: boolean, invoiceOcr: boolean, model: string }} settings.
 */
export function parseStoredOcrSettings(parsed) {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...DEFAULT_OCR_SETTINGS }
  }
  const legacyLocal = parsed.recognition === 'local'
  const localCompute = typeof parsed.localCompute === 'boolean' ? parsed.localCompute : legacyLocal
  const invoiceValue = typeof parsed.invoiceOcr === 'boolean' ? parsed.invoiceOcr : legacyLocal
  const invoiceOcr = localCompute && invoiceValue
  const model = typeof parsed.model === 'string' && parsed.model !== '' ? parsed.model : 'auto'
  return { localCompute, invoiceOcr, model }
}

/**
 * Validate one PUT body from the settings card or an older client.
 * @param {unknown} body - parsed request body.
 * @returns {{ localCompute: boolean, invoiceOcr: boolean, model: string }} settings.
 * @throws {OcrSettingsError} when a field or combination is invalid.
 */
export function validateOcrUpdate(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new OcrSettingsError('invalid-selection', '请求体必须是 JSON 对象')
  }
  let localCompute
  let invoiceOcr
  if ('localCompute' in body || 'invoiceOcr' in body) {
    if (typeof body.localCompute !== 'boolean' || typeof body.invoiceOcr !== 'boolean') {
      throw new OcrSettingsError('invalid-selection', 'localCompute 和 invoiceOcr 必须是布尔值')
    }
    localCompute = body.localCompute
    invoiceOcr = body.invoiceOcr
  } else if (typeof body.enabled === 'boolean') {
    localCompute = body.enabled
    invoiceOcr = body.enabled
  } else {
    throw new OcrSettingsError('invalid-selection', '缺少 localCompute/invoiceOcr 或 enabled 开关')
  }
  if (invoiceOcr && !localCompute) {
    throw new OcrSettingsError('invoice-requires-local-compute', '发票识别需要先打开本地算力（V-Lens）')
  }
  if (typeof body.model !== 'string' || body.model.length > 200 || /[\u0000-\u001f]/.test(body.model)) {
    throw new OcrSettingsError('invalid-selection', 'model 必须是模型 ID')
  }
  return { localCompute, invoiceOcr, model: body.model.trim() || 'auto' }
}

/**
 * Build the persisted JSON, keeping the derived legacy `recognition` field.
 * @param {{ localCompute: boolean, invoiceOcr: boolean, model: string }} settings - normalized settings.
 * @returns {{ localCompute: boolean, invoiceOcr: boolean, model: string, recognition: 'local' | 'cloud' }} stored fields.
 */
export function serializeOcrSettings(settings) {
  const invoiceOcr = settings.localCompute && settings.invoiceOcr
  return {
    localCompute: settings.localCompute,
    invoiceOcr,
    model: settings.model,
    recognition: settings.localCompute && invoiceOcr ? 'local' : 'cloud',
  }
}
