import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_OCR_SETTINGS,
  OcrSettingsError,
  parseStoredOcrSettings,
  serializeOcrSettings,
  validateOcrUpdate,
} from './ocr-settings.mjs'

test('legacy recognition field maps to both switches', () => {
  assert.deepEqual(parseStoredOcrSettings({ recognition: 'local', model: 'manual/paddleocr-vl' }), {
    localCompute: true,
    invoiceOcr: true,
    model: 'manual/paddleocr-vl',
  })
  assert.deepEqual(parseStoredOcrSettings({ recognition: 'cloud' }), {
    localCompute: false,
    invoiceOcr: false,
    model: 'auto',
  })
  assert.deepEqual(parseStoredOcrSettings(undefined), { ...DEFAULT_OCR_SETTINGS })
})

test('new switches stay independent and invoice requires local compute on read', () => {
  assert.deepEqual(parseStoredOcrSettings({ localCompute: true, invoiceOcr: false }), {
    localCompute: true,
    invoiceOcr: false,
    model: 'auto',
  })
  assert.deepEqual(parseStoredOcrSettings({ localCompute: false, invoiceOcr: true }), {
    localCompute: false,
    invoiceOcr: false,
    model: 'auto',
  })
})

test('update validation accepts new and legacy payloads and rejects conflicts', () => {
  assert.deepEqual(validateOcrUpdate({ localCompute: true, invoiceOcr: false, model: 'auto' }), {
    localCompute: true,
    invoiceOcr: false,
    model: 'auto',
  })
  assert.deepEqual(validateOcrUpdate({ enabled: true, model: 'manual/paddleocr-vl' }), {
    localCompute: true,
    invoiceOcr: true,
    model: 'manual/paddleocr-vl',
  })
  assert.deepEqual(validateOcrUpdate({ enabled: false, model: '' }), {
    localCompute: false,
    invoiceOcr: false,
    model: 'auto',
  })
  assert.throws(
    () => validateOcrUpdate({ localCompute: false, invoiceOcr: true, model: 'auto' }),
    (error) => error instanceof OcrSettingsError && error.code === 'invoice-requires-local-compute',
  )
  assert.throws(
    () => validateOcrUpdate({ localCompute: true, invoiceOcr: true, model: 'bad\nmodel' }),
    (error) => error instanceof OcrSettingsError && error.code === 'invalid-selection',
  )
  assert.throws(() => validateOcrUpdate({}), OcrSettingsError)
})

test('serialized config keeps the derived legacy recognition field', () => {
  assert.deepEqual(serializeOcrSettings({ localCompute: true, invoiceOcr: false, model: 'auto' }), {
    localCompute: true,
    invoiceOcr: false,
    model: 'auto',
    recognition: 'cloud',
  })
  assert.deepEqual(serializeOcrSettings({ localCompute: true, invoiceOcr: true, model: 'auto' }), {
    localCompute: true,
    invoiceOcr: true,
    model: 'auto',
    recognition: 'local',
  })
  assert.equal(serializeOcrSettings({ localCompute: false, invoiceOcr: true, model: 'auto' }).invoiceOcr, false)
})
