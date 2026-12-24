// @vitest-environment jsdom
/** Standard-specs settings section: list, multi-upload, tab switching and delete against the gateway. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '../src/client/index.ts'
import { SpecsSection } from '../src/client/SpecsSection.tsx'
import { specsEn } from '../src/client/locales/specs.ts'

const t = ((key: keyof typeof specsEn) => specsEn[key]) as PropsLocale<'settings.vh-specs'>['t']

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function response(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body } as Response
}

it('renders uploads, switches to compiled packs and refreshes after each delete', async () => {
  const calls: Array<{ url: string; method: string }> = []
  let uploads = [{ name: '制度.docx', size: 10, uploadedAt: 1 }]
  let packs = [{ unit: '某银行', scene: 'gongwen', version: '1.2.0' }]
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method })
    if (method === 'DELETE') {
      if (url.startsWith('/__vh/specs/upload')) uploads = []
      else packs = []
      return response({ ok: true })
    }
    return response({ uploads, packs })
  })
  vi.stubGlobal('fetch', fetchMock)

  render(<SpecsSection t={t} />)
  expect(screen.getByRole('status').textContent).toBe(specsEn.loading)
  expect(await screen.findByText('制度.docx')).toBeTruthy()
  expect(screen.getByRole('tab', { name: `${specsEn.uploads} (1)` }).getAttribute('aria-selected')).toBe('true')
  expect(screen.queryByText('某银行 · gongwen')).toBeNull()

  fireEvent.click(screen.getByRole('tab', { name: `${specsEn.packs} (1)` }))
  expect(screen.getByText('某银行 · gongwen')).toBeTruthy()
  expect(screen.getByText('1.2.0')).toBeTruthy()
  expect(screen.queryByText('制度.docx')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: specsEn.delete }))
  await waitFor(() => { expect(screen.getByText(specsEn.packsEmpty)).toBeTruthy() })
  expect(screen.getByRole('tab', { name: `${specsEn.packs} (0)` }).getAttribute('aria-selected')).toBe('true')

  fireEvent.click(screen.getByRole('tab', { name: `${specsEn.uploads} (1)` }))
  fireEvent.click(screen.getByRole('button', { name: specsEn.delete }))
  await waitFor(() => { expect(screen.getByText(specsEn.uploadsEmpty)).toBeTruthy() })
  expect(calls.filter(call => call.method === 'DELETE').map(call => call.url)).toEqual([
    '/__vh/specs/pack?unit=%E6%9F%90%E9%93%B6%E8%A1%8C&scene=gongwen',
    '/__vh/specs/upload?name=%E5%88%B6%E5%BA%A6.docx',
  ])
})

it('uploads every selected file and ignores a change without files', async () => {
  const posts: string[] = []
  let uploads: Array<{ name: string; size: number; uploadedAt: number }> = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'POST') {
      posts.push(url)
      const name = decodeURIComponent(url.slice(url.indexOf('name=') + 'name='.length))
      uploads = [...uploads, { name, size: 4, uploadedAt: uploads.length + 2 }]
      return response({ name, size: 4 })
    }
    return response({ uploads, packs: [] })
  })
  vi.stubGlobal('fetch', fetchMock)

  render(<SpecsSection t={t} />)
  expect(await screen.findByText(specsEn.uploadsEmpty)).toBeTruthy()

  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  expect(input.multiple).toBe(true)
  fireEvent.change(input, { target: { files: [] } })
  expect(posts).toEqual([])

  const files = [
    new File(['# 要求'], '要求.md', { type: 'text/markdown' }),
    new File(['制度'], '制度.docx'),
  ]
  fireEvent.change(input, { target: { files } })
  await waitFor(() => { expect(screen.getByText('制度.docx')).toBeTruthy() })
  expect(screen.getByText('要求.md')).toBeTruthy()
  expect(posts).toEqual([
    '/__vh/specs/upload?name=%E8%A6%81%E6%B1%82.md',
    '/__vh/specs/upload?name=%E5%88%B6%E5%BA%A6.docx',
  ])
})

it('reports load, upload and delete failures', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response({}, false, 500)))
  const first = render(<SpecsSection t={t} />)
  expect((await screen.findByRole('alert')).textContent).toBe(specsEn.failed)
  first.unmount()

  let failUpload = true
  let failDelete = false
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method === 'POST' && failUpload) return response({}, false, 400)
    if (method === 'DELETE' && failDelete) return response({}, false, 500)
    if (method === 'DELETE') return response({ ok: true })
    return response({ uploads: [{ name: 'a.md', size: 1, uploadedAt: 1 }], packs: [] })
  })
  vi.stubGlobal('fetch', fetchMock)

  render(<SpecsSection t={t} />)
  expect(await screen.findByText('a.md')).toBeTruthy()
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File(['x'], 'b.md')] } })
  expect((await screen.findByRole('alert')).textContent).toBe(specsEn.uploadFailed)
  failUpload = false
  failDelete = true
  fireEvent.click(screen.getByRole('button', { name: specsEn.delete }))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(specsEn.deleteFailed) })
})
