// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { VosSessionHostControl } from '../src/client/VosSessionHostControl.tsx'
import { vosHostsEn } from '../src/client/locales/vos-hosts.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function props() {
  return {
    sessionId: 'session-1',
    t: (key: keyof typeof vosHostsEn) => vosHostsEn[key],
  } as Parameters<typeof VosSessionHostControl>[0]
}

describe('VosSessionHostControl', () => {
  it('loads the saved hosts and changes the Session host, broadcasting the change', async () => {
    const setSessionHost = vi.fn(async (_sessionId: string, hostId: string | null) => hostId)
    vi.stubGlobal('dshDesktop', {
      desktopVos: {
        listHosts: vi.fn(async () => ({
          activeId: 'host-a',
          hosts: [
            { id: 'host-a', name: 'Office', origin: 'https://a.example' },
            { id: 'host-b', name: 'Lab', origin: 'https://b.example' },
          ],
        })),
        sessionHost: vi.fn(async () => null),
        setSessionHost,
      },
    })
    const changed = vi.fn()
    window.addEventListener('dsh-vos-host-changed', changed)
    try {
      const view = render(<VosSessionHostControl {...props()} />)
      const select = await view.findByRole('combobox', { name: 'VOS host for this session' }) as HTMLSelectElement
      await waitFor(() => { expect(select.value).toBe('host-a') })
      expect(view.getByText('VOS host')).toBeTruthy()
      fireEvent.change(select, { target: { value: 'host-b' } })
      await waitFor(() => { expect(setSessionHost).toHaveBeenCalledWith('session-1', 'host-b') })
      await waitFor(() => { expect(changed).toHaveBeenCalledTimes(1) })
      expect(select.value).toBe('host-b')
    } finally {
      window.removeEventListener('dsh-vos-host-changed', changed)
    }
  })

  it('shows a removed selection as unavailable and renders nothing without saved hosts', async () => {
    vi.stubGlobal('dshDesktop', {
      desktopVos: {
        listHosts: vi.fn(async () => ({
          activeId: null,
          hosts: [{ id: 'host-a', name: 'Office', origin: 'https://a.example' }],
        })),
        sessionHost: vi.fn(async () => 'gone'),
        setSessionHost: vi.fn(async () => null),
      },
    })
    const view = render(<VosSessionHostControl {...props()} />)
    const select = await view.findByRole('combobox', { name: 'VOS host for this session' }) as HTMLSelectElement
    expect(select.value).toBe('gone')
    expect(view.getByText('Unavailable host (gone)')).toBeTruthy()
    cleanup()

    vi.stubGlobal('dshDesktop', {
      desktopVos: {
        listHosts: vi.fn(async () => ({ activeId: null, hosts: [] })),
        sessionHost: vi.fn(async () => null),
        setSessionHost: vi.fn(async () => null),
      },
    })
    const empty = render(<VosSessionHostControl {...props()} />)
    await waitFor(() => { expect(empty.queryByRole('combobox')).toBeNull() })
  })
})
