// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SetupWizardPage } from '../src/client/SetupWizardPage.tsx'
import {
  DEFAULT_SETUP_MARKET_INDEX_URL,
  type SetupApi,
  type SetupPermissionKind,
  type SetupWizardSelection,
  type SetupWizardState,
} from '../src/setup-wizard-api.ts'

afterEach(cleanup)

function makeState(overrides: Partial<SetupWizardState> = {}): SetupWizardState {
  return {
    profile: 'desktop',
    platform: 'win32',
    required: true,
    initialStep: 0,
    appIcon: 'default',
    marketEnabled: true,
    market: 'dsh-market',
    customIndexEnabled: false,
    customIndexUrl: DEFAULT_SETUP_MARKET_INDEX_URL,
    payloadPlugins: [
      { name: 'dshmarket', version: '1.88.2', enabled: true },
      { name: 'dsh-im', version: '5.14.1', enabled: true },
      { name: 'dsh-context', version: '0.100.0', enabled: false },
    ],
    remoteControl: false,
    computerUse: false,
    browserAccess: false,
    networkExposure: 'loopback',
    dshMarketAvailable: true,
    defaultIndexUrl: DEFAULT_SETUP_MARKET_INDEX_URL,
    lanAddresses: ['192.168.1.20'],
    ...overrides,
  }
}

function mount(state = makeState()) {
  const mocks = {
    selectIcon: vi.fn(async (_icon: string) => {}),
    confirmLan: vi.fn(async () => true),
    complete: vi.fn(async (_selection: unknown) => {}),
    skip: vi.fn(async () => {}),
    permissionAction: vi.fn(async (permission: SetupPermissionKind, _action: string) => ({
      permission, status: 'not-determined' as const, canRequest: permission === 'microphone', canOpenSettings: true,
    })),
    disablePlugins: vi.fn(async () => {}),
    exportLanCa: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
  const api: SetupApi = { initialState: state, localeIsZh: true, ...mocks }
  render(<SetupWizardPage api={api} />)
  return mocks
}

function next(): void {
  fireEvent.click(screen.getByRole('button', { name: /下一步/ }))
}

describe('SetupWizardPage', () => {
  it('renders icon selection on page 1 and applies icon choice immediately', async () => {
    const api = mount()
    expect(screen.getByText('1 / 6')).toBeTruthy()
    fireEvent.click(screen.getByText('经典').closest('label')!.querySelector('input')!)
    await waitFor(() =>{  expect(api.selectIcon).toHaveBeenCalledWith('classic') })
    next()
    expect(screen.getByText('2 / 6')).toBeTruthy()
  })

  it('lists selectable payload plugins excluding dshmarket and toggles them', () => {
    const api = mount()
    next()
    expect(screen.getByText('dsh-im')).toBeTruthy()
    expect(screen.getByText('dsh-context')).toBeTruthy()
    expect(document.querySelectorAll('.sw-plugin-row')).toHaveLength(2)
    const before = screen.getByRole('switch', { name: 'dsh-context' })
    fireEvent.click(before)
    expect(screen.getByRole('switch', { name: 'dsh-context' }).getAttribute('aria-checked')).toBe('true')
    expect(api.complete).not.toHaveBeenCalled()
  })

  it('requires native confirmation before enabling LAN exposure', async () => {
    const api = mount(makeState({ initialStep: 4 }))
    expect(screen.getByText('5 / 6')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: '允许在浏览器中打开' }))
    fireEvent.click(screen.getByText('局域网').closest('label')!.querySelector('input')!)
    await waitFor(() =>{  expect(api.confirmLan).toHaveBeenCalled() })

    vi.mocked(api.confirmLan).mockResolvedValueOnce(false)
    // Switch off resets exposure to loopback; switch on and refuse confirmation keeps loopback selected.
    fireEvent.click(screen.getByRole('switch', { name: '允许在浏览器中打开' }))
    fireEvent.click(screen.getByRole('switch', { name: '允许在浏览器中打开' }))
    fireEvent.click(screen.getByText('局域网').closest('label')!.querySelector('input')!)
    await waitFor(() =>{  expect(api.confirmLan).toHaveBeenCalledTimes(2) })
    const loopbackRadio = screen.getByText('仅这台电脑').closest('label')!.querySelector('input') as HTMLInputElement
    expect(loopbackRadio.checked).toBe(true)
  })

  it('opens permissions dialog on Computer Use page and queries permissions', async () => {
    const api = mount(makeState({ initialStep: 3 }))
    fireEvent.click(screen.getByRole('button', { name: '权限设置' }))
    await waitFor(() =>{  expect(api.permissionAction).toHaveBeenCalledWith('screen', 'query') })
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('submits complete on last page and reports save errors', async () => {
    const api = mount(makeState({ initialStep: 5, browserAccess: false, networkExposure: 'loopback' }))
    expect(screen.getByText('6 / 6')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '完成并开始' }))
    await waitFor(() =>{  expect(api.complete).toHaveBeenCalledTimes(1) })
    const submitted = vi.mocked(api.complete).mock.calls[0]![0]
    expect((submitted as SetupWizardSelection).networkExposure).toBe('loopback')
    expect(submitted.payloadPlugins).toEqual({ dshmarket: true, 'dsh-im': true, 'dsh-context': false })
  })

  it('reports save errors when completion rejects', async () => {
    const api = mount(makeState({ initialStep: 5 }))
    vi.mocked(api.complete).mockRejectedValueOnce(new Error('write failed'))
    fireEvent.click(screen.getByRole('button', { name: '完成并开始' }))
    await waitFor(() =>{  expect(screen.getByRole('alert')).toBeTruthy() })
    expect(screen.getByRole('button', { name: '完成并开始' })).toBeTruthy()
  })

  it('skips from any page', async () => {
    const api = mount()
    fireEvent.click(screen.getByRole('button', { name: '跳过' }))
    await waitFor(() =>{  expect(api.skip).toHaveBeenCalledTimes(1) })
  })
})
