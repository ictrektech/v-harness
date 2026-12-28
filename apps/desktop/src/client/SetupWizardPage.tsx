/** Presentation and local draft state for the 6-step Desktop setup wizard. */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type {
  DesktopAppIcon,
  SetupApi,
  SetupPermissionKind,
  SetupPermissionSnapshot,
  SetupWizardSelection,
} from '../setup-wizard-api.ts'

const STEP_KEYS = ['welcome', 'market', 'remote', 'computer', 'browser', 'recovery'] as const

interface Copy {
  steps: readonly string[]
  titles: readonly (readonly string[])[]
  descriptions: readonly string[]
  appIcon: string
  defaultIcon: string
  classicIcon: string
  iconLater: string
  brandBadge: string
  enableMarket: string
  marketLater: string
  dshMarket: string
  dshMarketDetail: string
  officialMarket: string
  officialMarketDetail: string
  beta: string
  experimental: string
  customIndex: string
  customIndexDetail: string
  indexUrlLabel: string
  payloadTitle: string
  payloadDetail: string
  enableRemote: string
  remoteHint: string
  remoteCardTitle: string
  remoteCardBody: string
  remoteQrLabel: string
  remoteBrowserLabel: string
  enableComputer: string
  permissionsButton: string
  computerHint: string
  computerDisabledLinux: string
  permissionsTitle: string
  permissionsDesc: string
  close: string
  requestAccess: string
  openSystemSettings: string
  see: string
  click: string
  type: string
  allowBrowser: string
  browserHint: string
  localOnly: string
  localOnlyBody: string
  lan: string
  lanBody: string
  lanAddresses: string
  exportCa: string
  recoveryTitle: string
  recoveryOpen: string
  recoveryOpenBody: string
  recoveryChoose: string
  recoveryChooseBody: string
  recoveryBack: string
  recoveryBackBody: string
  disablePluginsTitle: string
  disablePluginsBody: string
  disablePluginsConfirm: string
  disablePluginsDone: string
  confirm: string
  cancel: string
  back: string
  skip: string
  next: string
  finish: string
  opening: string
  saveFailed: string
}

function makeCopy(zh: boolean): Copy {
  const brandName = 'ViviHarness'
  return zh ? {
    steps: ['欢迎', '插件市场与预装', '远程控制', 'Computer Use', '浏览器访问', '恢复模式'],
    titles: [
      ['欢迎使用', brandName],
      ['用插件，', '拓展更多可能。'],
      ['离开电脑，', '也能继续。'],
      ['让 AI 帮你', '操作电脑。'],
      ['在浏览器中，', '也能打开。'],
      ['遇到问题，', '从这里恢复。'],
    ],
    descriptions: [
      '为当前桌面环境选好常用功能。几步设置，就可以开始。',
      '选择插件市场并决定是否启用预装插件；也可以全部关闭，以后在插件页面安装。',
      '通过二维码或登录链接，在其他设备的浏览器中访问这台电脑上的桌面环境。',
      '查看屏幕内容，操作鼠标和键盘。理解截图需要支持图片输入的模型。',
      '允许在系统浏览器中打开当前桌面环境，并选择可访问的设备范围。',
      '恢复入口可以在配置或插件无法启动时提供出路。先检查问题，再选择合适的恢复方式。',
    ],
    appIcon: '应用图标', defaultIcon: '默认', classicIcon: '经典', iconLater: '立即生效，以后也可以在菜单中切换。',
    brandBadge: '桌面版', enableMarket: '启用插件市场', marketLater: '以后也可以在插件页面开启或调整。',
    dshMarket: 'dsh-market', dshMarketDetail: '社区热门的插件市场，数据来自 awesome-dsh-plugin。', officialMarket: '官方插件索引市场',
    officialMarketDetail: '使用 DSH 内置的官方插件索引（Discover），可添加多个索引源。',
    beta: 'Beta', experimental: '可选', customIndex: '自定义插件索引', customIndexDetail: '额外开启官方索引市场并添加一个自定义索引地址。',
    indexUrlLabel: '自定义索引 URL', payloadTitle: '预装插件（可选）', payloadDetail: '所有预装插件仍会随安装包附带；关闭只停用对应插件，之后可在“插件”页重新开启。',
    enableRemote: '启用远程连接', remoteHint: '开启后可生成登录链接或二维码让其他浏览器登录；配合下一页的浏览器/局域网访问使用。',
    remoteCardTitle: '跨设备继续会话', remoteCardBody: '在手机、平板或其他电脑浏览器中查看进度、继续对话。', remoteQrLabel: '链接与二维码登录', remoteBrowserLabel: '独立浏览器 Cookie',
    enableComputer: '启用 Computer Use', permissionsButton: '权限设置', computerHint: '通过“权限设置”管理系统屏幕录制与辅助功能权限，也可以稍后在设置中调整。',
    computerDisabledLinux: '当前系统（Linux）暂不支持内置 Computer Use。', permissionsTitle: '系统权限', permissionsDesc: '按需授权。更改系统权限后，可能需要重启应用。', close: '关闭',
    requestAccess: '请求授权', openSystemSettings: '打开系统设置', see: '查看', click: '点击', type: '输入',
    allowBrowser: '允许在浏览器中打开', browserHint: '选择仅允许这台电脑访问，或允许同一局域网中的其他设备通过 HTTPS 访问。',
    localOnly: '仅这台电脑', localOnlyBody: '只有这台电脑上的浏览器可以访问。', lan: '局域网', lanBody: '同一局域网中的其他设备可通过访问链接连接。访问设备需安装并信任本机证书。',
    lanAddresses: '检测到的局域网地址', exportCa: '导出局域网 CA 证书',
    recoveryTitle: '恢复助手', recoveryOpen: '打开恢复入口', recoveryOpenBody: '菜单栏或系统托盘 → 桌面设置向导 / 恢复助手；也可以在本页直接禁用第三方插件。',
    recoveryChoose: '选择恢复方式', recoveryChooseBody: '第三方插件导致无法启动时，可先禁用第三方插件；凭据损坏时可在启动错误弹窗中重置凭据。',
    recoveryBack: '回到工作中', recoveryBackBody: '完成处理后会重新启动桌面环境。恢复操作会自动备份原来的配置文件。',
    disablePluginsTitle: '禁用第三方插件', disablePluginsBody: '备份当前插件补丁文件，并保留核心桌面配置；预装的第三方插件包不会被删除。',
    disablePluginsConfirm: '确认禁用第三方插件？', disablePluginsDone: '第三方插件已禁用（重启后生效）',
    confirm: '确认', cancel: '取消', back: '上一步', skip: '跳过', next: '下一步', finish: '完成并开始', opening: '正在进入…', saveFailed: '未能保存设置，请重试。',
  } : {
    steps: ['Welcome', 'Plugin market', 'Remote control', 'Computer Use', 'Browser access', 'Recovery'],
    titles: [
      ['Welcome to', brandName],
      ['Make room for', 'more possibilities.'],
      ['Keep going.', 'Away from your desk.'],
      ['Let AI work on', 'your desktop.'],
      ['Open in a browser,', 'when you need to.'],
      ['A way back,', 'when you need it.'],
    ],
    descriptions: [
      'Set up the essentials for this desktop profile. A few choices, then you’re ready to go.',
      'Choose a plugin market and optional preinstalled plugins, or leave them off and decide later in Plugins.',
      'Use sign-in links or QR codes to reach this computer’s desktop environment from another browser.',
      'View the screen and control the mouse and keyboard. Understanding screenshots requires an image-capable model.',
      'Allow opening this desktop profile in your browser, and choose which devices can reach it.',
      'Recovery entry points stay available when a profile or plugin cannot start. Check what happened, then choose how to recover.',
    ],
    appIcon: 'App icon', defaultIcon: 'Default', classicIcon: 'Classic', iconLater: 'Applies immediately. You can also switch later from the menu.',
    brandBadge: 'Desktop', enableMarket: 'Enable plugin market', marketLater: 'You can also enable or change this later in Plugins.',
    dshMarket: 'dsh-market', dshMarketDetail: 'A popular community market, powered by awesome-dsh-plugin.', officialMarket: 'Official plugin index market',
    officialMarketDetail: 'Built-in Discover tab backed by official index sources; you can add more sources.',
    beta: 'Beta', experimental: 'Optional', customIndex: 'Custom plugin index', customIndexDetail: 'Also enable the official index reader with a custom index URL.',
    indexUrlLabel: 'Custom index URL', payloadTitle: 'Preinstalled plugins (optional)', payloadDetail: 'Packages stay bundled offline. Turning one off only disables it; you can enable it again in Plugins.',
    enableRemote: 'Enable remote connection', remoteHint: 'Lets other browsers sign in with a token link. Combine with browser/LAN access on the next pages.',
    remoteCardTitle: 'Continue from another device', remoteCardBody: 'Check progress and keep chatting from a phone, tablet, or another computer.', remoteQrLabel: 'Link sign-in', remoteBrowserLabel: 'Separate browser sessions',
    enableComputer: 'Enable Computer Use', permissionsButton: 'Permission settings', computerHint: 'Manage screen recording and accessibility permissions in “Permission settings”, or later in Settings.',
    computerDisabledLinux: 'Built-in Computer Use is not supported on Linux.', permissionsTitle: 'System permissions', permissionsDesc: 'Grant access when needed. You may need to restart the app after changing system permissions.', close: 'Close',
    requestAccess: 'Request access', openSystemSettings: 'Open system settings', see: 'See', click: 'Click', type: 'Type',
    allowBrowser: 'Allow opening in a browser', browserHint: 'Allow access from this computer only, or from other devices on the same local network over HTTPS.',
    localOnly: 'This computer only', localOnlyBody: 'Only browsers on this computer can connect.', lan: 'Local network', lanBody: 'Other devices on the same local network connect over HTTPS after trusting the local CA certificate.',
    lanAddresses: 'Detected LAN addresses', exportCa: 'Export LAN CA certificate',
    recoveryTitle: 'Recovery Assistant', recoveryOpen: 'Open recovery entry', recoveryOpenBody: 'Application menu or system tray → Setup Wizard / Recovery Assistant. You can also disable third-party plugins below.',
    recoveryChoose: 'Choose a recovery option', recoveryChooseBody: 'Disable third-party plugins when they prevent startup. Startup error dialogs also offer credential recovery.',
    recoveryBack: 'Get back to work', recoveryBackBody: 'After recovery actions the desktop restarts cleanly. Recovery always backs up the previous profile patch.',
    disablePluginsTitle: 'Disable third-party plugins', disablePluginsBody: 'Back up the current profile patch and keep core desktop bundles. Installed packages are not deleted.',
    disablePluginsConfirm: 'Disable third-party plugins?', disablePluginsDone: 'Third-party plugins disabled (applies after restart)',
    confirm: 'Confirm', cancel: 'Cancel', back: 'Back', skip: 'Skip', next: 'Next', finish: 'Finish and start', opening: 'Opening…', saveFailed: 'Could not save settings. Please try again.',
  }
}

function statusLabel(status: SetupPermissionSnapshot['status'], zh: boolean): string {
  if (!zh) return status
  switch (status) {
    case 'granted': return '已允许'
    case 'denied': return '已拒绝'
    case 'not-determined': return '尚未授权'
    case 'restricted': return '受系统限制'
    case 'unknown': return '由系统管理'
  }
}

function Toggle({ id, checked, disabled, label, onChange }: {
  readonly id?: string
  readonly checked: boolean
  readonly disabled?: boolean
  readonly label: string
  readonly onChange: (next: boolean) => void
}) {
  return <button type="button" id={id} role="switch" aria-checked={checked} aria-label={label} className="sw-switch" data-on={checked} disabled={disabled} onClick={() =>{  onChange(!checked) }}>
    <span className="sw-switch-thumb" aria-hidden="true" />
  </button>
}

function PayloadToggle({ name, checked, disabled, onToggle }: {
  readonly name: string
  readonly checked: boolean
  readonly disabled: boolean
  readonly onToggle: (name: string, next: boolean) => void
}) {
  const handleChange = useCallback((next: boolean) => { onToggle(name, next) }, [name, onToggle])
  return <Toggle label={name} checked={checked} disabled={disabled} onChange={handleChange} />
}

function PermissionDialog({ api, zh, title, description, closeLabel, requestLabel, openSettingsLabel, onClose }: {
  readonly api: SetupApi
  readonly zh: boolean
  readonly title: string
  readonly description: string
  readonly closeLabel: string
  readonly requestLabel: string
  readonly openSettingsLabel: string
  readonly onClose: () => void
}) {
  const [rows, setRows] = useState<SetupPermissionSnapshot[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    const refresh = (): void => {
      void Promise.all((['screen', 'accessibility', 'microphone'] as const).map(permission => api.permissionAction(permission, 'query')))
        .then((values) => { if (active) setRows(values) })
        .catch(() => {})
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [api])
  const run = async (permission: SetupPermissionKind, action: 'request' | 'openSettings'): Promise<void> => {
    setBusy(true)
    try { await api.permissionAction(permission, action) } finally { setBusy(false) }
  }
  const names: Record<SetupPermissionKind, string> = zh
    ? { screen: '屏幕录制', accessibility: '辅助功能', microphone: '麦克风' }
    : { screen: 'Screen recording', accessibility: 'Accessibility', microphone: 'Microphone' }
  const bodies: Record<SetupPermissionKind, string> = zh
    ? { screen: '用于截图，让 AI 读取屏幕内容。', accessibility: '允许 Computer Use 操作鼠标和键盘。', microphone: '允许语音输入等功能使用麦克风。' }
    : { screen: 'Take screenshots so AI can read what is on screen.', accessibility: 'Allow Computer Use to control the mouse and keyboard.', microphone: 'Allow features such as dictation to use the microphone.' }
  return <div className="sw-modal-backdrop" role="presentation" onClick={onClose}>
    <section className="sw-modal" role="dialog" aria-modal="true" aria-labelledby="sw-permissions-title" onClick={(event) =>{  event.stopPropagation() }}>
      <header><h2 id="sw-permissions-title">{title}</h2><p>{description}</p></header>
      <div className="sw-permission-list">
        {(['screen', 'accessibility', 'microphone'] as const).map((kind) => {
          const snapshot = rows.find(row => row.permission === kind)
          return <div key={kind} className="sw-permission-row">
            <div>
              <strong>{names[kind]}</strong>
              <p>{bodies[kind]}</p>
              <small role="status">{snapshot ? statusLabel(snapshot.status, zh) : '…'}</small>
            </div>
            <div className="sw-row-actions">
              {snapshot?.canRequest && <button type="button" className="sw-btn sw-btn-secondary sw-btn-sm" disabled={busy} onClick={() => { void run(kind, 'request') }}>{requestLabel}</button>}
              {snapshot?.canOpenSettings && <button type="button" className="sw-btn sw-btn-secondary sw-btn-sm" disabled={busy} onClick={() => { void run(kind, 'openSettings') }}>{openSettingsLabel}</button>}
            </div>
          </div>
        })}
      </div>
      <footer><button type="button" className="sw-btn sw-btn-primary" onClick={onClose}>{closeLabel}</button></footer>
    </section>
  </div>
}

function RadioCard({ name, checked, disabled, title, badge, detail, onSelect, children }: {
  readonly name: string
  readonly checked: boolean
  readonly disabled?: boolean
  readonly title: string
  readonly badge?: string
  readonly detail: string
  readonly onSelect: () => void
  readonly children?: ReactNode
}) {
  return <label className="sw-choice" data-selected={checked} data-disabled={disabled === true}>
    <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
    <span className="sw-radio-dot" aria-hidden="true" />
    <span className="sw-choice-copy">
      <strong>{title}{badge !== undefined && <small className="sw-badge">{badge}</small>}</strong>
      <span>{detail}</span>
      {children}
    </span>
  </label>
}

/** Render the 6-step setup wizard. */
export function SetupWizardPage({ api }: { readonly api: SetupApi }) {
  const initial = api.initialState
  const zh = api.localeIsZh
  const t = makeCopy(zh)
  const [page, setPage] = useState(Math.max(0, Math.min(STEP_KEYS.length - 1, initial.initialStep)))
  const [appIcon, setAppIcon] = useState<DesktopAppIcon>(initial.appIcon)
  const [marketEnabled, setMarketEnabled] = useState(initial.marketEnabled)
  const [market, setMarket] = useState<'dsh-market' | 'official'>(initial.market === 'dsh-market' && initial.dshMarketAvailable ? 'dsh-market' : 'official')
  const [customIndexEnabled, setCustomIndexEnabled] = useState(initial.customIndexEnabled)
  const [customIndexUrl, setCustomIndexUrl] = useState(initial.customIndexUrl)
  const [payloadPlugins, setPayloadPlugins] = useState<Record<string, boolean>>(
    () => Object.fromEntries(initial.payloadPlugins.map(item => [item.name, item.enabled])),
  )
  const [remoteControl, setRemoteControl] = useState(initial.remoteControl)
  const [computerUse, setComputerUse] = useState(initial.computerUse)
  const [browserAccess, setBrowserAccess] = useState(initial.browserAccess)
  const [networkExposure, setNetworkExposure] = useState<'loopback' | 'lan'>(initial.networkExposure)
  const [permissionsOpen, setPermissionsOpen] = useState(false)
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [disableDone, setDisableDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lanConfirming, setLanConfirming] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const isLast = page === STEP_KEYS.length - 1
  const disabled = busy || lanConfirming
  const linux = initial.platform === 'linux'
  const shownPayloadPlugins = initial.payloadPlugins.filter(item => item.name !== 'dshmarket')

  useEffect(() => { headingRef.current?.focus() }, [page])
  useEffect(() => {
    document.title = zh ? '桌面初始设置' : 'Desktop setup'
  }, [zh])

  const buildSelection = (): SetupWizardSelection => ({
    appIcon,
    marketEnabled,
    market,
    customIndexEnabled,
    customIndexUrl: customIndexUrl.trim() || initial.defaultIndexUrl,
    payloadPlugins,
    remoteControl,
    computerUse: linux ? false : computerUse,
    browserAccess,
    networkExposure: browserAccess ? networkExposure : 'loopback',
  })

  async function finish(skip: boolean): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (skip) await api.skip()
      else await api.complete(buildSelection())
    } catch {
      setError(t.saveFailed)
      setBusy(false)
    }
  }

  async function chooseIcon(icon: DesktopAppIcon): Promise<void> {
    if (disabled || icon === appIcon) return
    const previous = appIcon
    setAppIcon(icon)
    setError('')
    try { await api.selectIcon(icon) } catch {
      setAppIcon(previous)
      setError(t.saveFailed)
    }
  }

  const selectExposure = useCallback(async (exposure: 'loopback' | 'lan'): Promise<void> => {
    if (!browserAccess || disabled) return
    if (exposure === 'loopback') { setNetworkExposure('loopback'); return }
    if (networkExposure === 'lan') return
    setLanConfirming(true)
    try {
      if (await api.confirmLan()) setNetworkExposure('lan')
    } finally {
      setLanConfirming(false)
    }
  }, [api, browserAccess, disabled, networkExposure])

  const togglePayload = useCallback((name: string, next: boolean) => {
    setPayloadPlugins(current => ({ ...current, [name]: next }))
  }, [])
  const handleBrowserAccessChange = useCallback((next: boolean) => {
    setBrowserAccess(next)
    if (!next) setNetworkExposure('loopback')
  }, [])
  const selectDshMarket = useCallback(() => { setMarket('dsh-market') }, [])
  const selectOfficialMarket = useCallback(() => { setMarket('official') }, [])
  const toggleCustomIndex = useCallback(() => { setCustomIndexEnabled(current => !current) }, [])
  const selectLoopbackExposure = useCallback(() => { void selectExposure('loopback') }, [selectExposure])
  const selectLanExposure = useCallback(() => { void selectExposure('lan') }, [selectExposure])
  const closePermissions = useCallback(() => { setPermissionsOpen(false) }, [])
  const disableThirdParty = async (): Promise<void> => {
    setBusy(true)
    try {
      await api.disablePlugins()
      setDisableDone(true)
      setConfirmDisable(false)
    } catch {
      setError(t.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  return <div className="sw-root" lang={zh ? 'zh-CN' : 'en'}>
    <div className="sw-drag-strip" aria-hidden="true" />
    <div className="sw-frame">
      <header className="sw-progress">
        <ol aria-label={zh ? '引导进度' : 'Setup progress'}>
          {t.steps.map((step, index) => <li key={step} aria-current={index === page ? 'step' : undefined} className={index <= page ? 'sw-step-done' : ''}><span>{step}</span></li>)}
        </ol>
        <span className="sw-progress-count">{page + 1} / {t.steps.length}</span>
      </header>

      <main className="sw-main" aria-busy={busy}>
        <section key={page} className="sw-slide">
          <div className="sw-copy">
            {page > 0 && <p className="sw-eyebrow">{t.steps[page]}</p>}
            <h1 ref={headingRef} tabIndex={-1}>{t.titles[page]?.map(line => <span key={line}>{line}</span>)}</h1>
            <p className="sw-description">{t.descriptions[page]}</p>

            {page === 0 && <div className="sw-option">
              <div className="sw-toggle-row"><span id="sw-app-icon-label">{t.appIcon}</span></div>
              <div className="sw-icon-choices" role="radiogroup" aria-labelledby="sw-app-icon-label">
                {(['default', 'classic'] as const).map(icon => <label key={icon} className="sw-icon-choice" data-selected={appIcon === icon}>
                  <input type="radio" name="app-icon" value={icon} checked={appIcon === icon} disabled={disabled} onChange={() => { void chooseIcon(icon) }} />
                  <img src={icon === 'default' ? 'assets/app-icon-default.png' : 'assets/app-icon-classic.png'} width="40" height="40" alt="" />
                  <strong>{icon === 'default' ? t.defaultIcon : t.classicIcon}</strong>
                </label>)}
              </div>
              <p className="sw-hint">{t.iconLater}</p>
            </div>}

            {page === 1 && <div className="sw-option">
              <div className="sw-toggle-row"><label id="sw-market-label">{t.enableMarket}</label><Toggle id="sw-market-switch" label={t.enableMarket} checked={marketEnabled} disabled={disabled} onChange={setMarketEnabled} /></div>
              <p className="sw-hint">{t.marketLater}</p>
              <div className="sw-payload">
                <h2>{t.payloadTitle}</h2>
                <p className="sw-hint">{t.payloadDetail}</p>
                {shownPayloadPlugins.length === 0 && <p className="sw-empty-note">{zh ? '当前安装包没有额外的预装第三方插件。' : 'This installation has no extra preinstalled third-party plugins.'}</p>}
                {shownPayloadPlugins.map(plugin => <div key={plugin.name} className="sw-plugin-row">
                  <span className="sw-plugin-name">{plugin.name}<small>{plugin.version}</small></span>
                  <PayloadToggle
                    name={plugin.name} checked={payloadPlugins[plugin.name] !== false} disabled={disabled} onToggle={togglePayload}
                  />
                </div>)}
              </div>
            </div>}

            {page === 2 && <div className="sw-option">
              <div className="sw-toggle-row"><label id="sw-remote-label">{t.enableRemote}</label><Toggle id="sw-remote-switch" label={t.enableRemote} checked={remoteControl} disabled={disabled} onChange={setRemoteControl} /></div>
              <p className="sw-hint">{t.remoteHint}</p>
            </div>}

            {page === 3 && <div className="sw-option">
              <div className="sw-toggle-row sw-toggle-with-actions">
                <label id="sw-computer-label">{t.enableComputer}</label>
                <div className="sw-row-actions">
                  <button type="button" className="sw-btn sw-btn-secondary sw-btn-sm" disabled={disabled} onClick={() =>{  setPermissionsOpen(true) }}>{t.permissionsButton}</button>
                  <Toggle id="sw-computer-switch" label={t.enableComputer} checked={computerUse && !linux} disabled={disabled || linux} onChange={setComputerUse} />
                </div>
              </div>
              <p className="sw-hint">{linux ? t.computerDisabledLinux : t.computerHint}</p>
            </div>}

            {page === 4 && <div className="sw-option">
              <div className="sw-toggle-row"><label id="sw-browser-label">{t.allowBrowser}</label><Toggle id="sw-browser-switch" label={t.allowBrowser} checked={browserAccess} disabled={disabled} onChange={handleBrowserAccessChange} /></div>
              <p className="sw-hint">{t.browserHint}</p>
            </div>}

            {page === 5 && <div className="sw-option">
              <div className="sw-recovery-action">
                <strong>{t.disablePluginsTitle}</strong>
                <p>{t.disablePluginsBody}</p>
                {disableDone ? <p className="sw-success-note" role="status">{t.disablePluginsDone}</p>
                  : confirmDisable
                    ? <div className="sw-row-actions">
                      <button type="button" className="sw-btn sw-btn-secondary sw-btn-sm" disabled={busy} onClick={() =>{  setConfirmDisable(false) }}>{t.cancel}</button>
                      <button type="button" className="sw-btn sw-btn-primary sw-btn-sm" disabled={busy} onClick={() => { void disableThirdParty() }}>{t.confirm}</button>
                    </div>
                    : <button type="button" className="sw-btn sw-btn-secondary sw-btn-sm" disabled={busy} onClick={() =>{  setConfirmDisable(true) }}>{t.disablePluginsConfirm}</button>}
              </div>
            </div>}

            {error !== '' && <p className="sw-error" role="alert">{error}</p>}
          </div>

          <aside className="sw-panel" aria-label={t.steps[page]}>
            {page === 0 && <div className="sw-wordmark">
              <img src={appIcon === 'classic' ? 'assets/app-icon-classic.png' : 'assets/app-icon-default.png'} width="96" height="96" alt="" />
              <strong>ViviHarness</strong>
              <span>{t.brandBadge}</span>
            </div>}

            {page === 1 && <div className="sw-choice-group">
              <div role="radiogroup" aria-label={zh ? '内置插件市场' : 'Built-in plugin markets'} className="sw-choice-stack">
                {initial.dshMarketAvailable && <RadioCard
                  name="market" checked={marketEnabled && market === 'dsh-market'} disabled={!marketEnabled}
                  title={t.dshMarket} detail={t.dshMarketDetail} onSelect={selectDshMarket}
                />}
                <RadioCard
                  name="market" checked={marketEnabled && market === 'official'} disabled={!marketEnabled}
                  title={t.officialMarket} detail={t.officialMarketDetail} onSelect={selectOfficialMarket}
                />
              </div>
              <RadioCard
                name="custom-index" checked={customIndexEnabled} title={t.customIndex}
                badge={t.experimental} detail={t.customIndexDetail} onSelect={toggleCustomIndex}
              >
                {customIndexEnabled && <div className="sw-index-input" onClick={(event) =>{  event.preventDefault() }}>
                  <label className="sw-sr-only" htmlFor="sw-index-url">{t.indexUrlLabel}</label>
                  <input id="sw-index-url" type="text" value={customIndexUrl} spellCheck={false} placeholder={initial.defaultIndexUrl} onClick={(event) =>{  event.stopPropagation() }} onChange={(event) =>{  setCustomIndexUrl(event.target.value) }} />
                </div>}
              </RadioCard>
            </div>}

            {page === 2 && <div className="sw-remote-illustration">
              <div className="sw-remote-card">
                <div className="sw-qr-grid" aria-hidden="true">{Array.from({ length: 25 }, (_, i) => <i key={i} data-fill={(i * 7 + 3) % 5 < 2} />)}</div>
                <strong>{t.remoteQrLabel}</strong>
                <p>{t.remoteCardBody}</p>
              </div>
              <div className="sw-remote-devices">
                <span className="sw-device-pill">{t.remoteBrowserLabel}</span>
                <span className="sw-device-pill">{t.remoteCardTitle}</span>
              </div>
            </div>}

            {page === 3 && <figure className="sw-computer-illustration" data-enabled={computerUse && !linux}>
              <div className="sw-screen">
                <div className="sw-screen-bar"><i /><i /><i /></div>
                <div className="sw-screen-body"><div className="sw-screen-side" /><div className="sw-screen-doc"><i /><i /><i /></div></div>
              </div>
              <figcaption><span>{t.see}</span><span>{t.click}</span><span>{t.type}</span></figcaption>
            </figure>}

            {page === 4 && <div className="sw-choice-stack">
              <div role="radiogroup" aria-label={zh ? '网络访问范围' : 'Network access'} className="sw-choice-stack">
                <RadioCard
                  name="exposure" checked={browserAccess && networkExposure === 'loopback'} disabled={!browserAccess}
                  title={t.localOnly} detail={t.localOnlyBody} onSelect={selectLoopbackExposure}
                />
                <RadioCard
                  name="exposure" checked={browserAccess && networkExposure === 'lan'} disabled={!browserAccess}
                  title={t.lan} badge={t.beta} detail={t.lanBody} onSelect={selectLanExposure}
                />
              </div>
              {browserAccess && networkExposure === 'lan' && <div className="sw-lan-meta">
                <p>{t.lanAddresses}: {initial.lanAddresses.join(', ') || '—'}</p>
                <button type="button" className="sw-btn sw-btn-secondary sw-btn-sm" disabled={disabled} onClick={() => { void api.exportLanCa() }}>{t.exportCa}</button>
              </div>}
            </div>}

            {page === 5 && <div className="sw-recovery-panel">
              <h2>{t.recoveryTitle}</h2>
              <ol>
                <li><strong>{t.recoveryOpen}</strong><p>{t.recoveryOpenBody}</p></li>
                <li><strong>{t.recoveryChoose}</strong><p>{t.recoveryChooseBody}</p></li>
                <li><strong>{t.recoveryBack}</strong><p>{t.recoveryBackBody}</p></li>
              </ol>
            </div>}
          </aside>
        </section>
      </main>

      <nav className="sw-nav" aria-label={zh ? '引导导航' : 'Setup navigation'}>
        <div className="sw-nav-left">
          {page > 0 && <button type="button" className="sw-btn sw-btn-ghost" disabled={disabled} onClick={() =>{  setPage(current => Math.max(0, current - 1)) }}>{t.back}</button>}
        </div>
        <div className="sw-nav-right">
          <button type="button" className="sw-btn sw-btn-ghost" disabled={disabled} onClick={() => { void finish(true) }}>{t.skip}</button>
          <button type="button" id="sw-next" className="sw-btn sw-btn-primary" disabled={disabled} onClick={() => {
            if (isLast) void finish(false)
            else setPage(current => Math.min(STEP_KEYS.length - 1, current + 1))
          }}>{busy ? t.opening : isLast ? t.finish : t.next}</button>
        </div>
      </nav>
    </div>

    {permissionsOpen && <PermissionDialog
      api={api} zh={zh} title={t.permissionsTitle} description={t.permissionsDesc} closeLabel={t.close}
      requestLabel={t.requestAccess} openSettingsLabel={t.openSystemSettings} onClose={closePermissions}
    />}
  </div>
}
