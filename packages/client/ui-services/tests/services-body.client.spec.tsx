// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { ServiceEntry } from '../src/client/face.ts'
import { ServicesBody, type ServicesBodyProps } from '../src/client/ServicesBody.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const messages: Readonly<Record<string, string>> = zh

function t(key: string, params?: Record<string, string | number>): string {
  const template = messages[key] ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name]))
}

function service(overrides: Partial<ServiceEntry> = {}): ServiceEntry {
  return {
    port: 3004,
    name: 'myapp',
    running: true,
    basePath: undefined,
    lastSeen: 1,
    restartable: true,
    ...overrides,
  }
}

function setup(initial: readonly ServiceEntry[]) {
  let current: { services: ServiceEntry[]; error: string | undefined; loaded: boolean } = {
    services: [...initial],
    error: undefined,
    loaded: true,
  }
  const actions = {
    set: vi.fn((services: readonly ServiceEntry[]) => {
      current = { services: [...services], error: undefined, loaded: true }
    }),
    failed: vi.fn((message: string) => {
      current = { ...current, error: message }
    }),
  }
  const props = {
    useTabInfo: () => ({ tab: { signal: new AbortController().signal } }),
    useStore: (selector: (state: typeof current) => unknown) => selector(current),
    actions,
    t,
    useSessions: (selector: (state: { byId: Record<string, never> }) => unknown) => selector({ byId: {} }),
  } as ServicesBodyProps
  return { props, actions }
}

describe('the services panel', () => {
  it('lists services with an open link and row menu actions', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input))
      return new Response(JSON.stringify({ services: [service()] }), { status: 200 })
    }))
    const { props } = setup([service()])
    const view = render(<ServicesBody {...props} />)
    await waitFor(() => { expect(view.getByText('myapp')).toBeTruthy() })
    expect(view.getByText(':3004')).toBeTruthy()
    expect(view.getByText('运行中')).toBeTruthy()
    expect(view.getByRole('link', { name: '打开' }).getAttribute('href')).toBe('/__vh/svc/3004/')

    fireEvent.click(view.getByRole('button', { name: '更多操作' }))
    await waitFor(() => { expect(view.getByRole('menuitem', { name: '重启' })).toBeTruthy() })
    expect(view.getByRole('menuitem', { name: '停止' })).toBeTruthy()
    expect(view.getByRole('menuitem', { name: '删除' })).toBeTruthy()
    expect(requests).toContain('/__vh/services')
  })

  it('starts a stopped service from the menu', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/__vh/services' && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ services: [service({ running: false })] }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { props } = setup([service({ running: false })])
    const view = render(<ServicesBody {...props} />)
    await waitFor(() => { expect(view.getByText('已停止')).toBeTruthy() })
    fireEvent.click(view.getByRole('button', { name: '更多操作' }))
    await waitFor(() => { expect(view.getByRole('menuitem', { name: '启动' })).toBeTruthy() })
    fireEvent.click(view.getByRole('menuitem', { name: '启动' }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/__vh/services/3004/restart', expect.objectContaining({ method: 'POST' }))
    })
  })

  it('re-reads on a VOS host change and drops the previous host answer', async () => {
    const pending: Array<(services: readonly ServiceEntry[]) => void> = []
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
      pending.push((services) => { resolve(new Response(JSON.stringify({ services }), { status: 200 })) })
    })))
    const { props, actions } = setup([])
    render(<ServicesBody {...props} />)
    await waitFor(() => { expect(pending).toHaveLength(1) })
    window.dispatchEvent(new CustomEvent('dsh-vos-host-changed'))
    await waitFor(() => { expect(pending).toHaveLength(2) })
    pending[1]!([service({ name: 'newapp' })])
    await waitFor(() => { expect(actions.set).toHaveBeenCalledWith([expect.objectContaining({ name: 'newapp' })]) })
    pending[0]!([service({ name: 'oldapp' })])
    await waitFor(() => { expect(actions.set).toHaveBeenCalledTimes(1) })
  })

  it('confirms before removing a service and reports a refused removal', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/__vh/services' && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ services: [service()] }), { status: 200 })
      }
      if (String(input) === '/__vh/services/3004/remove') {
        return new Response(JSON.stringify({ message: 'busy' }), { status: 409 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { props } = setup([service()])
    const view = render(<ServicesBody {...props} />)
    await waitFor(() => { expect(view.getByText('myapp')).toBeTruthy() })
    fireEvent.click(view.getByRole('button', { name: '更多操作' }))
    await waitFor(() => { expect(view.getByRole('menuitem', { name: '删除' })).toBeTruthy() })
    fireEvent.click(view.getByRole('menuitem', { name: '删除' }))
    await waitFor(() => { expect(confirm).toHaveBeenCalled() })
    await waitFor(() => { expect(view.getByText('操作失败：busy')).toBeTruthy() })
    expect(fetchMock).toHaveBeenCalledWith('/__vh/services/3004/remove', expect.objectContaining({ method: 'POST' }))
  })
})
