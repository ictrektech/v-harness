// @vitest-environment jsdom
/** Local OCR card: two independent switches, gated model select and saves. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { OcrModelsCard } from '../src/client/OcrModelsCard.tsx'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en): string => en[key]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function response(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body } as Response
}

it('switches local compute and invoices independently', async () => {
  const puts: unknown[] = []
  let config = {
    localCompute: true,
    invoiceOcr: false,
    model: 'manual/paddleocr-vl',
    models: [
      { id: 'auto', name: '自动选择', role: 'auto', ready: true },
      { id: 'manual/paddleocr-vl', name: 'PaddleOCR-VL 1.6', role: 'fast', ready: true },
    ],
    available: true,
  }
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'PUT') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      puts.push(body)
      config = { ...config, ...body } as typeof config
      return response({ ok: true, ...body })
    }
    return response(config)
  })
  vi.stubGlobal('fetch', fetchMock)

  render(<OcrModelsCard t={t} />)
  const local = await screen.findByRole<HTMLButtonElement>('switch', { name: en.ocrEnabled })
  const invoice = screen.getByRole<HTMLButtonElement>('switch', { name: en.ocrInvoice })
  const select = screen.getByLabelText<HTMLSelectElement>(en.ocrModel)
  expect(local.getAttribute('aria-checked')).toBe('true')
  expect(invoice.getAttribute('aria-checked')).toBe('false')
  expect(invoice.disabled).toBe(false)
  expect(select.disabled).toBe(false)
  expect(screen.getByText(en.ocrInvoiceOffHint)).toBeTruthy()

  fireEvent.click(invoice)
  await waitFor(() => {
    expect(puts.at(-1)).toEqual({ localCompute: true, invoiceOcr: true, model: 'manual/paddleocr-vl' })
  })
  await waitFor(() => { expect(invoice.disabled).toBe(false) })

  fireEvent.click(local)
  await waitFor(() => {
    expect(puts.at(-1)).toEqual({ localCompute: false, invoiceOcr: false, model: 'manual/paddleocr-vl' })
  })
  await waitFor(() => {
    expect(invoice.disabled).toBe(true)
    expect(select.disabled).toBe(true)
    expect(screen.getByText(en.ocrDisabledHint)).toBeTruthy()
  })
})

it('keeps the model select available to general OCR when invoices use the cloud model', async () => {
  let config = {
    localCompute: true,
    invoiceOcr: false,
    model: 'auto',
    models: [{ id: 'auto', name: '自动选择', role: 'auto', ready: true }],
    available: true,
  }
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'PUT') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      config = { ...config, ...body } as typeof config
      return response({ ok: true, ...body })
    }
    return response(config)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<OcrModelsCard t={t} />)
  const select = await screen.findByLabelText<HTMLSelectElement>(en.ocrModel)
  expect(select.disabled).toBe(false)
  fireEvent.change(select, { target: { value: 'auto' } })
  await waitFor(() => { expect(fetchMock).toHaveBeenCalledTimes(2) })
})
