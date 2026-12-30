import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  Button,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconShieldOutlineRegular,
  Input,
  Modal,
  StateDot,
  Tag,
  type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { VosOpsKey } from './locales/vos-ops.ts'
import css from './VosOpsSection.module.css'

const hostLabels = {
  'host-start': 'hostStart', 'host-stop': 'hostStop', 'host-restart': 'hostRestart', 'host-remove': 'hostRemove',
} as const
type Action = 'restart' | 'stop-container' | 'remove-container' | 'remove-image'
  | 'backend-start' | 'backend-stop'
  | 'deployment-start' | 'deployment-stop'
  | 'node-rescan' | 'node-drain' | 'node-undrain' | 'node-revoke' | keyof typeof hostLabels
type Inventory = {
  apps: { appId: string; version: string; state: string; lastError: string }[]
  containers: {
    id: string
    name: string
    image: string
    state: string
    status: string
    cleanup: boolean
    stoppable: boolean
    stack: { appId: string; version: string; project: string }
  }[]
  publishedPorts: { hostPort: number; containerPort: number; protocol: string; address: string; container: string; appId: string | null }[]
  unusedImages: { id: string; created: number; bytes: number }[]
  unreferencedTaggedImages: { id: string; tags: string[]; bytes: number }[]
}
type RemovalResult = { id: string; removed: boolean; error?: string }
type TargetSummary = {
  id?: string
  appId?: string
  name?: string
  image?: string
  tags?: string[]
  version?: string
  stack?: { version: string }
}
type Preview = { action: Action; confirmation: string; targetId: string; target: unknown }
type NodeApp = { appId: string; version: string; state: string; error: string | null }
type NodeRow = {
  id: string
  name: string
  local: boolean
  kind: string
  managed: boolean
  /** The SSH register's own id when the scheduler view was merged with its
      managed record; deployments and backends name their machine by it. */
  managedId?: string
  status: string
  health: string | null
  draining: boolean
  observedAt: string | null
  fresh: boolean | null
  apps: { count: number; rows: NodeApp[]; observedAt: string | null; fresh: boolean; error: string | null } | null
  arch: string | null
  gpuModel: string | null
  profile: string | null
  capabilities: string[]
}
type Catalog = {
  source: 'scheduler' | 'local-fallback' | 'cache'
  error: string | null
  stale: boolean
  nodes: NodeRow[]
}
type NodeApps = { node: string; apps: NodeApp[]; observedAt: string | null; fresh: boolean; error: string | null }
type BackendRow = {
  id: string
  appId: string
  image: string
  targetKind: string
  targetId: string
  host: string | null
  port: number | null
  endpoint: string | null
  state: string
  error: string | null
  updatedAt: string | null
  container: { id: string; image: string; state: string; status: string } | null
  probe: { ok: boolean; status: number | null; ms: number; error: string | null } | null
}
type Backends = {
  available: boolean
  error: string | null
  node: string | null
  truncated: boolean
  total: number
  backends: BackendRow[]
}
type DeploymentNode = { id: string; name: string; host: string | null; status: string | null; role: string | null }
type DeploymentRow = {
  id: string
  name: string
  card: string | null
  model: string | null
  engine: string | null
  state: string
  desiredState: string | null
  health: string | null
  head: DeploymentNode | null
  nodes: DeploymentNode[]
  port: number | null
  router: string | null
  error: string | null
  routerError: string | null
  updatedAt: string | null
}
type Deployments = {
  available: boolean
  error: string | null
  truncated: boolean
  total: number
  deployments: DeploymentRow[]
}
type Issue = {
  level: 'error' | 'warning'
  kind: string
  code: string
  detail: string | null
  subject: string | null
  node: { id: string; name: string } | null
}
type Issues = {
  generatedAt: string
  counts: { error: number; warning: number }
  issues: Issue[]
  machines: number
  deploymentRows: DeploymentRow[]
  sources: {
    catalog: { available: boolean; error: string | null; stale: boolean }
    backends: { available: boolean; truncated?: boolean; error?: string }
    deployments: { available: boolean; total?: number; truncated?: boolean; error?: string }
  }
}
type Finding = { code: string; level: string; subject?: string; detail?: string | null }
type NodeDiagnosis = {
  node: NodeRow
  catalog: { source: Catalog['source']; error: string | null; stale: boolean; observedAt: string | null }
  apps: {
    total: number
    byState: Record<string, number>
    fresh: boolean
    observedAt: string | null
    error: string | null
    failing: { appId: string; version: string; state: string; error: string | null }[]
  } | null
  backends: {
    total: number
    scoped: number
    truncated: boolean
    byState: Record<string, number>
    failing: BackendRow[]
  } | null
  findings: Finding[]
}

/** Every action names one dictionary entry; the record keeps that total. */
const actionLabels: Record<Action, VosOpsKey> = {
  ...hostLabels,
  restart: 'restart', 'stop-container': 'stopContainer',
  'remove-container': 'removeContainer', 'remove-image': 'removeImage',
  'backend-start': 'backendStart', 'backend-stop': 'backendStop',
  'deployment-start': 'deploymentStart', 'deployment-stop': 'deploymentStop',
  'node-rescan': 'nodeRescan', 'node-drain': 'nodeDrain',
  'node-undrain': 'nodeUndrain', 'node-revoke': 'nodeRevoke',
}

function actionLabel(action: Action): VosOpsKey {
  return actionLabels[action]
}

const SUCCESS_STATES = new Set([
  'running', 'ready', 'online', 'healthy', 'installed', 'connected', 'active',
  'ok', 'succeeded', 'completed', 'done', 'available', 'fresh', 'up', 'granted',
])
const DANGER_STATES = new Set([
  'failed', 'error', 'offline', 'revoked', 'unhealthy', 'dead', 'exited',
  'crashed', 'rejected', 'unavailable', 'missing', 'cleanup_failed',
])
const WARNING_STATES = new Set([
  'pending', 'starting', 'stopping', 'degraded', 'draining', 'connecting',
  'warning', 'unknown', 'stale',
])

/** Map a wire state string to a status tag tone; unknown states stay neutral. */
function stateTone(value: string | null | undefined): TagTone {
  if (value === null || value === undefined || value === '') return 'neutral'
  const state = value.toLowerCase()
  if (SUCCESS_STATES.has(state)) return 'success'
  if (DANGER_STATES.has(state)) return 'danger'
  if (WARNING_STATES.has(state)) return 'warning'
  return 'neutral'
}

/** One line of `state count` pairs for a diagnosis summary. */
function stateLine(counts: Record<string, number>): string {
  return Object.entries(counts).map(([state, count]) => `${state} ${count}`).join(' · ')
}

/**
 * Read the error code of one refused VOS operations request.
 * @param response - the refusal response.
 * @returns the code the endpoint named, or undefined when it named none.
 */
async function errorCode(response: Response): Promise<string | undefined> {
  const body: unknown = await response.json().catch(() => undefined)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined
  const { error } = body as Record<string, unknown>
  return typeof error === 'string' ? error : undefined
}

function currentSessionId(): string | undefined {
  try {
    const raw = localStorage.getItem('dsh.sessions.current')
    if (raw === null) return undefined
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const sessionId = (parsed as { sessionId?: unknown }).sessionId
    return typeof sessionId === 'string' && sessionId !== '' ? sessionId : undefined
  } catch {
    return undefined
  }
}

async function request<T>(path: string, grant?: string, body?: object): Promise<T> {
  const sessionId = currentSessionId()
  const response = await fetch('/__vh/vos-ops/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
    headers: { 'x-vh-ops': '1', ...(grant ? { 'x-vh-ops-grant': grant } : {}),
      ...(sessionId === undefined ? {} : { 'x-dsh-session-id': sessionId }),
      ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) {
    const error = await errorCode(response)
    if (error === 'target-changed') throw new Error('targetChanged')
    if (error === 'image-delete-conflict') throw new Error('imageDeleteConflict')
    if (error === 'confirmation-unavailable') throw new Error('confirmationUnavailable')
    // The scheduler refusing this account is not an expired VOS session, and
    // clearing the grant would send the administrator after the wrong fix.
    if (error === 'scheduler-forbidden' || error === 'scheduler-rejected' || error === 'inference-rejected') {
      throw new Error(error === 'scheduler-forbidden' ? 'schedulerForbidden' : 'schedulerFailed')
    }
    throw new Error(String(response.status))
  }
  return response.json() as Promise<T>
}

/** Shared card shell for one operations section. */
function Card({ title, meta, warning = false, children }: {
  title: string
  meta?: ReactNode
  warning?: boolean
  children: ReactNode
}) {
  return <section className={warning ? `${css.card} ${css.cardWarning}` : css.card} aria-label={title}>
    <header className={css.cardHeader}>
      <h3 className={css.cardTitle}>{title}</h3>
      {meta === undefined ? null : <div className={css.cardMeta}>{meta}</div>}
    </header>
    {children}
  </section>
}

/** One labelled value in a row's metadata line. */
function MetaItem({ label, children }: { label?: string; children: ReactNode }) {
  return <span className={css.metaItem}>
    {label === undefined ? null : <span className={css.metaLabel}>{label}</span>}
    {children}
  </span>
}

/**
 * Button that runs a zero-argument handler.
 * @param props.label - visible label.
 * @param props.onRun - handler run on click.
 * @param props.busy - whether the section is busy.
 * @param props.variant - button variant.
 * @param props.size - button size.
 * @param props.icon - optional leading icon.
 * @param props.className - extra class.
 * @returns the button.
 */
function RunButton({ label, onRun, busy = false, variant = 'outline', size = 'sm', icon, className }: {
  label: string
  onRun: () => unknown
  busy?: boolean
  variant?: 'outline' | 'primary' | 'ghost'
  size?: 'sm' | 'md'
  icon?: ReactNode
  className?: string
}) {
  const handleClick = useCallback(() => { void onRun() }, [onRun])
  return <Button variant={variant} size={size} icon={icon} className={className} disabled={busy} onClick={handleClick}>{label}</Button>
}

/**
 * Button that prepares a server-owned confirmation for one target.
 * @param props.label - visible label.
 * @param props.action - operation to prepare.
 * @param props.target - target id.
 * @param props.onPrepare - prepare handler.
 * @param props.busy - whether the section is busy.
 * @param props.danger - whether the action is destructive.
 * @returns the button.
 */
function PrepareButton({ label, action, target, onPrepare, busy = false, danger = false }: {
  label: string
  action: Action
  target: string
  onPrepare: (action: Action, id: string) => unknown
  busy?: boolean
  danger?: boolean
}) {
  const handleClick = useCallback(() => { void onPrepare(action, target) }, [onPrepare, action, target])
  return <Button variant="outline" size="sm" className={danger ? css.danger : undefined} disabled={busy} onClick={handleClick}>{label}</Button>
}

/**
 * Button that runs a one-string-argument handler.
 * @param props.label - visible label.
 * @param props.onRun - handler run on click.
 * @param props.arg - argument passed to the handler.
 * @param props.busy - whether the section is busy.
 * @param props.variant - button variant.
 * @returns the button.
 */
function ArgButton({ label, onRun, arg, busy = false, variant = 'outline' }: {
  label: string
  onRun: (arg: string) => unknown
  arg: string
  busy?: boolean
  variant?: 'outline' | 'ghost'
}) {
  const handleClick = useCallback(() => { void onRun(arg) }, [onRun, arg])
  return <Button variant={variant} size="sm" disabled={busy} onClick={handleClick}>{label}</Button>
}

/**
 * Render the VOS operations settings section: diagnostics authorization,
 * issues, deployments, machines, backends and the local inventory.
 * @param props - localized copy for this section.
 * @returns the settings section.
 */
export function VosOpsSection({ t }: PropsLocale<'settings.vh-ops'>) {
  const [grant, setGrant] = useState<string>()
  const [inventory, setInventory] = useState<Inventory>()
  const [preview, setPreview] = useState<Preview>()
  const [log, setLog] = useState<{ id: string; text: string }>()
  const [appStatus, setAppStatus] = useState<unknown>()
  const [port, setPort] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<VosOpsKey>()
  const [task, setTask] = useState<string>()
  const [nodes, setNodes] = useState<NodeRow[]>()
  const [node, setNode] = useState('local')
  const [nodeApps, setNodeApps] = useState<NodeApps>()
  const [nodeNote, setNodeNote] = useState<VosOpsKey>()
  const [backends, setBackends] = useState<Backends>()
  const [deployments, setDeployments] = useState<Deployments>()
  const [issues, setIssues] = useState<Issues>()
  const [backendLog, setBackendLog] = useState<{ id: string; text: string }>()
  const [backendFacts, setBackendFacts] = useState<unknown>()
  const [diagnosis, setDiagnosis] = useState<NodeDiagnosis>()
  const run = useCallback(async (operation: () => Promise<void>) => {
    setBusy(true)
    setMessage(undefined)
    setTask(undefined)
    try {
      await operation()
    } catch (error) {
      const status = error instanceof Error ? error.message : ''
      if (status === 'schedulerForbidden' || status === 'schedulerFailed') {
        setMessage(status)
      } else if (status === '401' || status === '403') {
        setGrant(undefined)
        setInventory(undefined)
        setPreview(undefined)
        setLog(undefined)
        setAppStatus(undefined)
        setDeployments(undefined)
        setIssues(undefined)
        setMessage('forbidden')
      } else {
        setMessage(status === 'targetChanged' || status === 'imageDeleteConflict' ? status : 'failed')
      }
    } finally {
      setBusy(false)
    }
  }, [])
  const loadBackends = useCallback(async (value: string, id: string) => {
    const query = id === 'local' ? '' : '?node=' + encodeURIComponent(id)
    setBackends(await request<Backends>('backends' + query, value).catch(() => undefined))
  }, [])
  const loadMachines = useCallback(async (value: string, id: string) => {
    const query = id === 'local' ? '' : '?node=' + encodeURIComponent(id)
    // One round trip each, in parallel: the panel renders these sections
    // together, and the problem list already carries the deployment rows.
    const [catalog, ledger, report] = await Promise.all([
      request<Catalog>('nodes', value),
      request<Backends>('backends' + query, value).catch(() => undefined),
      request<Issues>('issues', value).catch(() => undefined),
    ])
    setNodes(catalog.nodes)
    setNodeNote(catalog.stale ? 'nodeStaleData'
      : catalog.source === 'local-fallback' ? 'nodesNone' : undefined)
    setBackends(ledger)
    setIssues(report)
    setDeployments(report && {
      available: report.sources.deployments.available,
      error: report.sources.deployments.error ?? null,
      truncated: report.sources.deployments.truncated === true,
      total: report.sources.deployments.total ?? 0,
      deployments: report.deploymentRows,
    })
  }, [])
  const authorize = useCallback(() => run(async () => {
    const result = await request<{ grant: string }>('authorize', undefined, {})
    setGrant(result.grant)
    setPreview(undefined)
    setLog(undefined)
    setAppStatus(undefined)
    setNode('local')
    setNodeApps(undefined)
    setDiagnosis(undefined)
    await loadMachines(result.grant, 'local')
    setInventory(await request<Inventory>('inventory', result.grant))
  }), [run, loadMachines])
  const selectNode = useCallback((id: string) => run(async () => {
    setNode(id)
    setPreview(undefined)
    setLog(undefined)
    setAppStatus(undefined)
    setNodeApps(undefined)
    setDiagnosis(undefined)
    if (!grant) return
    await loadBackends(grant, id)
    if (id === 'local') {
      setInventory(await request<Inventory>('inventory', grant))
      return
    }
    setNodeApps(await request<NodeApps>('nodes/apps?node=' + encodeURIComponent(id), grant))
  }), [run, grant, loadBackends])
  // A backend that runs on this machine has its own container, so its logs and
  // exit facts are readable here; one on another machine answers not-on-this-machine.
  const readBackendLogs = useCallback((id: string) => run(async () => {
    setBackendLog(undefined)
    setBackendLog(await request<{ id: string; text: string }>(
      'backend-logs?id=' + encodeURIComponent(id), grant))
  }), [run, grant])
  const diagnoseBackend = useCallback((id: string) => run(async () => {
    setBackendFacts(undefined)
    setBackendFacts(await request('backend-diagnose?id=' + encodeURIComponent(id), grant))
  }), [run, grant])
  const diagnoseNode = useCallback(() => run(async () => {
    setDiagnosis(undefined)
    setDiagnosis(await request<NodeDiagnosis>(
      'nodes/diagnose?node=' + encodeURIComponent(node), grant))
  }), [run, node, grant])
  const prepare = useCallback((action: Action, id: string) => run(async () => {
    setPreview(undefined)
    setPreview(await request<Preview>('preview', grant, { action, id }))
  }), [run, grant])
  const execute = useCallback((pending: Preview) => run(async () => {
    setPreview(undefined)
    const result = await request<{ taskId: string | null }>('execute', grant, {
      confirmation: pending.confirmation, targetId: pending.targetId,
    })
    setMessage('accepted')
    if (result.taskId) setTask(result.taskId)
  }), [run, grant])
  const refreshInventory = useCallback(() => run(async () => {
    if (!grant) return
    setPreview(undefined)
    setDiagnosis(undefined)
    await loadMachines(grant, node)
    if (node === 'local') setInventory(await request<Inventory>('inventory', grant))
    else setNodeApps(await request<NodeApps>('nodes/apps?node=' + encodeURIComponent(node), grant))
  }), [run, grant, node, loadMachines])
  const closeGrant = useCallback(() => run(async () => {
    if (!grant) return
    await request('close', grant, {})
    setGrant(undefined)
    setInventory(undefined)
    setLog(undefined)
    setAppStatus(undefined)
    setPreview(undefined)
    setDeployments(undefined)
    setIssues(undefined)
    setBackends(undefined)
    setBackendLog(undefined)
    setBackendFacts(undefined)
    setNodes(undefined)
  }), [run, grant])
  const skipPreview = useCallback(() => { setPreview(undefined) }, [])
  const confirmPreview = useCallback(() => { if (preview) void execute(preview) }, [preview, execute])
  const showAppStatus = useCallback((appId: string) => {
    void run(async () => {
      setAppStatus(await request('status?id=' + encodeURIComponent(appId), grant))
    })
  }, [run, grant])
  const readContainerLogs = useCallback((id: string) => {
    void run(async () => {
      setLog(await request<{ id: string; text: string }>('logs?id=' + encodeURIComponent(id), grant))
    })
  }, [run, grant])
  const closeBackendLog = useCallback(() => { setBackendLog(undefined) }, [])
  const closeBackendFacts = useCallback(() => { setBackendFacts(undefined) }, [])
  const closeLog = useCallback(() => { setLog(undefined) }, [])
  const onPortChange = useCallback((event: ChangeEvent<HTMLInputElement>) => { setPort(event.target.value) }, [])
  const selected = node === 'local' ? undefined : nodes?.find(row => row.id === node)
  const filteredPorts = inventory === undefined
    ? []
    : inventory.publishedPorts.filter(entry => !port || String(entry.hostPort) === port.trim())

  return <div className={css.section}>
    <p className={css.description}>{t('description')}</p>
    <div className={css.toolbar}>
      {grant === undefined
        ? <RunButton
          variant="primary"
          size="sm"
          icon={<IconShieldOutlineRegular size={14} />}
          busy={busy}
          onRun={authorize}
          label={t('authorize')}
        />
        : <>
          <span className={css.grantState}><StateDot state="done" size={8} />{t('authorized')}</span>
          <div className={css.toolbarActions}>
            <RunButton
              variant="outline"
              size="sm"
              icon={<IconRefreshOutlineRegular size={14} />}
              busy={busy}
              onRun={refreshInventory}
              label={t('refresh')}
            />
            <RunButton busy={busy} onRun={closeGrant} label={t('close')} />
          </div>
        </>}
    </div>
    {busy && <p className={css.note} role="status">{t('busy')}</p>}
    {message && <div className={css.banner} data-tone={message === 'accepted' ? 'ok' : 'error'} role={message === 'accepted' ? 'status' : 'alert'}>
      {t(message)}{task && <> <code className={css.code}>{task}</code></>}
    </div>}

    {preview && <Card title={t(actionLabel(preview.action))} warning>
      <p className={css.note}>{t('confirmation')}</p>
      <pre className={css.pre}>{JSON.stringify(preview.target, null, 2)}</pre>
      <div className={css.rowActions}>
        <RunButton busy={busy} onRun={skipPreview} label={t('skip')} />
        <RunButton variant="primary" busy={busy} onRun={confirmPreview} label={t('confirm')} />
      </div>
    </Card>}

    {issues && <Card title={t('issues')} meta={<>
      <Tag tone={issues.counts.error > 0 ? 'danger' : 'neutral'}>{t('issueErrors')} {issues.counts.error}</Tag>
      <Tag tone={issues.counts.warning > 0 ? 'warning' : 'neutral'}>{t('issueWarnings')} {issues.counts.warning}</Tag>
    </>}>
      {/* A register that could not be read is part of the answer, not a reason
          to claim the deployment is clean. */}
      {Object.values(issues.sources).some(source => !source.available) &&
        <p className={css.note} role="status">{t('issuesDegraded')}</p>}
      {issues.issues.length === 0
        ? <p className={css.empty}>{t('issuesNone')}</p>
        : <ul className={css.list}>
          {issues.issues.map((issue, index) => <li key={index} className={css.row}>
            <div className={css.rowHead}>
              <StateDot state={issue.level === 'error' ? 'error' : 'warning'} size={8} />
              <Tag tone={issue.level === 'error' ? 'danger' : 'warning'}>
                {t(issue.level === 'error' ? 'issueErrors' : 'issueWarnings')}
              </Tag>
              <code className={css.code}>{issue.code}</code>
              {issue.node && <span className={css.rowSub}>{issue.node.name}</span>}
              {issue.subject && <code className={css.code}>{issue.subject}</code>}
            </div>
            {issue.detail && <p className={css.rowSub}>{issue.detail}</p>}
          </li>)}
        </ul>}
    </Card>}

    {deployments && <Card title={t('deployments')} meta={deployments.available
      ? <Tag tone="neutral">{deployments.deployments.length}</Tag>
      : undefined}>
      {!deployments.available && <p className={css.note} role="status">
        {t('deploymentUnavailable')}{deployments.error && <> · <code className={css.code}>{deployments.error}</code></>}
      </p>}
      {deployments.available && deployments.truncated && <p className={css.note} role="status">{t('backendTruncated')}</p>}
      {deployments.available && deployments.deployments.length === 0 && <p className={css.empty}>{t('deploymentNone')}</p>}
      {deployments.deployments.length > 0 && <ul className={css.list}>
        {deployments.deployments.map(row => <li key={row.id} className={css.row}>
          <div className={css.rowHead}>
            <span className={css.rowTitle}>{row.name}</span>
            <Tag tone={stateTone(row.state)}>{row.state}</Tag>
            <div className={css.rowActions}>
              {/* Repair eligibility mirrors the backend register: start a stopped or
                  failed deployment, stop one that is serving or degraded. The gateway
                  re-reads the state when the confirmation is applied. */}
              {['stopped', 'failed'].includes(row.state) &&
                <PrepareButton label={t('deploymentStart')} action="deployment-start" target={row.id} onPrepare={prepare} busy={busy} />}
              {['running', 'degraded'].includes(row.state) &&
                <PrepareButton label={t('deploymentStop')} action="deployment-stop" target={row.id} onPrepare={prepare} busy={busy} />}
            </div>
          </div>
          <div className={css.meta}>
            {row.health && <MetaItem label={t('deploymentHealth')}><Tag tone={stateTone(row.health)}>{row.health}</Tag></MetaItem>}
            {row.model && <MetaItem label={t('deploymentModel')}>{row.model}</MetaItem>}
            {row.head && <MetaItem label={t('deploymentNode')}>{row.head.name}{row.head.host ? ` (${row.head.host})` : ''}</MetaItem>}
            {row.router && <MetaItem label={t('deploymentRouter')}>{row.router}</MetaItem>}
            {row.updatedAt && <MetaItem label={t('nodeObserved')}><code className={css.code}>{row.updatedAt}</code></MetaItem>}
          </div>
          {row.error && <p className={css.rowSub}><code className={css.code}>{row.error}</code></p>}
        </li>)}
      </ul>}
    </Card>}

    {nodes && <Card title={t('nodes')}>
      <div className={css.links}>
        <a className={css.link} href="/#/app/app-drawer/com.ictrek.v-scheduler/nodes" target="_top">{t('schedulerManage')}</a>
        <a className={css.link} href="/#/app/app-drawer/com.ictrek.image-studio/image-studio" target="_top">{t('imageStudioManage')}</a>
      </div>
      {nodeNote && <p className={css.note} role="status">{t(nodeNote)}</p>}
      <div className={css.fieldRow}>
        {nodes.length > 1
          ? <label className={css.fieldLabel}>
            {t('targetNode')}
            <select className={css.select} value={node} disabled={busy} onChange={(event) => { void selectNode(event.target.value) }}>
              {nodes.map(row => <option key={row.id} value={row.id}>
                {(row.local ? t('nodeLocal') : row.name) + ' · ' + row.status + (row.health ? ' · ' + row.health : '')}
              </option>)}
            </select>
          </label>
          : <span className={css.fieldLabel}>{t('nodeLocal')} · {nodes[0]?.name}</span>}
        {grant && <RunButton busy={busy} onRun={diagnoseNode} label={t('nodeDiagnose')} />}
      </div>
      {nodes.length === 0
        ? <p className={css.empty}>{t('none')}</p>
        : <ul className={css.list}>
          {nodes.map(row => <li key={row.id} className={css.row}>
            <div className={css.rowHead}>
              <span className={css.rowTitle}>{row.local ? t('nodeLocal') : row.name}</span>
              <Tag tone={stateTone(row.status)}>{row.status}</Tag>
              {/* A managed machine reports no health verdict and no observation, so
                  those fields are omitted instead of printing "unknown" twice. */}
              {row.health && <Tag tone={stateTone(row.health)}>{t('nodeHealth')} {row.health}</Tag>}
              {/* An observation-only machine carries no budget, so it must never read
                  as a target that can be drained, revoked or scheduled. */}
              {!row.local && !row.managed && <Tag tone="outline">{t('nodeObservationOnly')}</Tag>}
              {row.fresh !== null && <Tag tone={row.fresh ? 'success' : 'warning'}>{row.fresh ? t('nodeFresh') : t('nodeStale')}</Tag>}
              {row.draining && <Tag tone="warning">{t('nodeDraining')}</Tag>}
              {/* Machine actions act on the scheduler's own registers: an SSH machine
                  can be rescanned, a schedulable node drained, resumed or revoked.
                  This machine is not one of them, so it gets no such button. */}
              <div className={css.rowActions}>
                {!row.local && row.capabilities.includes('rescan') &&
                  <PrepareButton label={t('nodeRescan')} action="node-rescan" target={row.id} onPrepare={prepare} busy={busy} />}
                {!row.local && row.managed && <>
                  {row.draining
                    ? <PrepareButton label={t('nodeUndrain')} action="node-undrain" target={row.id} onPrepare={prepare} busy={busy} />
                    : <PrepareButton label={t('nodeDrain')} action="node-drain" target={row.id} onPrepare={prepare} busy={busy} />}
                  <PrepareButton label={t('nodeRevoke')} action="node-revoke" target={row.id} onPrepare={prepare} busy={busy} danger />
                </>}
              </div>
            </div>
            {(row.arch || row.gpuModel || row.profile || row.observedAt) && <div className={css.meta}>
              {row.arch && <Tag tone="neutral">{row.arch}</Tag>}
              {row.gpuModel && <Tag tone="neutral">{row.gpuModel}</Tag>}
              {row.profile && <Tag tone="neutral">{row.profile}</Tag>}
              {row.observedAt && <MetaItem label={t('nodeObserved')}><code className={css.code}>{row.observedAt}</code></MetaItem>}
            </div>}
          </li>)}
        </ul>}
    </Card>}

    {diagnosis && <Card title={t('nodeFindings')}>
      <div className={css.rowHead}>
        <span className={css.rowTitle}>{diagnosis.node.name || diagnosis.node.id}</span>
        <Tag tone={stateTone(diagnosis.node.status)}>{diagnosis.node.status}</Tag>
        <Tag tone="neutral">{diagnosis.catalog.source}</Tag>
        {diagnosis.catalog.error && <code className={css.code}>{diagnosis.catalog.error}</code>}
      </div>
      {diagnosis.findings.length === 0
        ? <p className={css.empty}>{t('none')}</p>
        : <ul className={css.list}>
          {diagnosis.findings.map((finding, index) => <li key={index} className={css.row}>
            <div className={css.rowHead}>
              <StateDot state={finding.level === 'error' ? 'error' : 'warning'} size={8} />
              <Tag tone={finding.level === 'error' ? 'danger' : 'warning'}>{finding.level}</Tag>
              <code className={css.code}>{finding.code}</code>
              {finding.subject && <code className={css.code}>{finding.subject}</code>}
            </div>
            {finding.detail && <p className={css.rowSub}>{finding.detail}</p>}
          </li>)}
        </ul>}
      {(diagnosis.apps || diagnosis.backends) && <div className={css.meta}>
        {diagnosis.apps && <MetaItem label={t('nodeApps')}>{stateLine(diagnosis.apps.byState)}</MetaItem>}
        {diagnosis.backends && <MetaItem label={t('nodeInstanceStates')}>{stateLine(diagnosis.backends.byState)}</MetaItem>}
        {diagnosis.backends?.truncated && <span className={css.metaItem}>{t('backendTruncated')}</span>}
      </div>}
    </Card>}

    {node !== 'local' && <Card title={t('nodeApps')}>
      {/* A machine whose VOS is not collected has no application list at all;
          saying "stale" would imply an earlier one existed. */}
      {selected?.capabilities.includes('apps') !== true
        ? <p className={css.empty}>{t('nodeHardwareOnly')}</p>
        : <>
          <p className={css.note}>{t('nodeRemoteOnly')}</p>
          {nodeApps && nodeApps.node === node && (nodeApps.apps.length > 0
            ? <ul className={css.list}>
              {nodeApps.apps.map(app => <li key={app.appId} className={css.row}>
                <div className={css.rowHead}>
                  <span className={css.rowTitle}>{app.appId}</span>
                  <Tag tone="neutral">{app.version}</Tag>
                  <Tag tone={stateTone(app.state)}>{app.state}</Tag>
                </div>
                {app.error && <p className={css.rowSub}><code className={css.code}>{app.error}</code></p>}
              </li>)}
            </ul>
            : <p className={css.empty}>{nodeApps.fresh ? t('none') : t('nodeStale')}</p>)}
        </>}
    </Card>}

    {backends && <Card title={t('backends')}>
      {!backends.available && <p className={css.note} role="status">{t('backendUnavailable')}</p>}
      {backends.available && backends.truncated && <p className={css.note} role="status">{t('backendTruncated')}</p>}
      {backends.available && backends.backends.length === 0 &&
        <p className={css.empty}>{backends.node && backends.node !== 'local' ? t('none') : t('backendNone')}</p>}
      {backends.backends.length > 0 && <ul className={css.list}>
        {backends.backends.map(backend => <li key={backend.id} className={css.row}>
          <div className={css.rowHead}>
            <span className={css.rowTitle}>{backend.appId}</span>
            <Tag tone={stateTone(backend.state)}>{backend.state}</Tag>
            <div className={css.rowActions}>
              {['stopped', 'failed'].includes(backend.state) &&
                <PrepareButton label={t('backendStart')} action="backend-start" target={backend.id} onPrepare={prepare} busy={busy} />}
              {['running', 'pending', 'cleanup_failed'].includes(backend.state) &&
                <PrepareButton label={t('backendStop')} action="backend-stop" target={backend.id} onPrepare={prepare} busy={busy} />}
              <ArgButton label={t('logs')} onRun={readBackendLogs} arg={backend.id} busy={busy} />
              <ArgButton label={t('backendDiagnose')} onRun={diagnoseBackend} arg={backend.id} busy={busy} />
            </div>
          </div>
          <div className={css.meta}>
            <MetaItem><code className={css.code}>{backend.image}</code></MetaItem>
            {backend.endpoint && <MetaItem label={t('backendEndpoint')}><code className={css.code}>{backend.endpoint}</code></MetaItem>}
            {backend.error && <MetaItem label={t('backendError')}><code className={css.code}>{backend.error}</code></MetaItem>}
          </div>
        </li>)}
      </ul>}
      {backendLog && <div className={css.logPanel} aria-label={t('logs')}>
        <div className={css.logHeader}>
          <span className={css.logTitle}>{backendLog.id}</span>
          <div className={css.logHeaderActions}>
            <RunButton variant="ghost" onRun={closeBackendLog} label={t('closeFacts')} />
          </div>
        </div>
        <pre className={css.pre}>{backendLog.text || t('none')}</pre>
      </div>}
      {backendFacts !== undefined && <div className={css.logPanel} aria-label={t('backendDiagnose')}>
        <div className={css.logHeader}>
          <span className={css.logTitle}>{t('backendDiagnose')}</span>
          <div className={css.logHeaderActions}>
            <RunButton variant="ghost" onRun={closeBackendFacts} label={t('closeFacts')} />
          </div>
        </div>
        <pre className={css.pre}>{JSON.stringify(backendFacts, null, 2)}</pre>
      </div>}
    </Card>}

    {inventory && <>
      <Card title={t('applications')}>
        {appStatus !== undefined && <pre className={css.pre}>{JSON.stringify(appStatus, null, 2)}</pre>}
        {inventory.apps.length === 0
          ? <p className={css.empty}>{t('none')}</p>
          : <ul className={css.list}>
            {inventory.apps.map(app => <li key={app.appId} className={css.row}>
              <div className={css.rowHead}>
                <span className={css.rowTitle}>{app.appId}</span>
                <Tag tone="neutral">{app.version}</Tag>
                <Tag tone={stateTone(app.state)}>{app.state}</Tag>
                <div className={css.rowActions}>
                  <ArgButton label={t('status')} onRun={showAppStatus} arg={app.appId} busy={busy} />
                  {app.state === 'installed' && app.appId !== 'com.ictrek.v-harness' &&
                    <PrepareButton label={t('restart')} action="restart" target={app.appId} onPrepare={prepare} busy={busy} />}
                </div>
              </div>
              {app.lastError && <pre className={css.pre}>{app.lastError}</pre>}
            </li>)}
          </ul>}
      </Card>

      <Card title={t('containers')}>
        {log && <div className={css.logPanel} aria-label={t('logs')}>
          <div className={css.logHeader}>
            <span className={css.logTitle}>{log.id}</span>
            <div className={css.logHeaderActions}>
              <RunButton variant="ghost" onRun={closeLog} label={t('closeLogs')} />
            </div>
          </div>
          <pre className={css.pre}>{log.text || t('none')}</pre>
        </div>}
        {inventory.containers.length === 0
          ? <p className={css.empty}>{t('none')}</p>
          : <ul className={css.list}>
            {inventory.containers.map(container => <li key={container.id} className={css.row}>
              <div className={css.rowHead}>
                <span className={css.rowTitle}>{container.name}</span>
                <Tag tone="neutral">{container.stack.version}</Tag>
                <span className={css.rowSub}>{container.status}</span>
                <div className={css.rowActions}>
                  <ArgButton label={t('logs')} onRun={readContainerLogs} arg={container.id} busy={busy} />
                  {container.stoppable &&
                    <PrepareButton label={t('stopContainer')} action="stop-container" target={container.id} onPrepare={prepare} busy={busy} />}
                  {container.cleanup && container.stack.appId !== 'com.ictrek.v-harness' &&
                    <PrepareButton label={t('removeContainer')} action="remove-container" target={container.id} onPrepare={prepare} busy={busy} danger />}
                </div>
              </div>
            </li>)}
          </ul>}
      </Card>

      <Card title={t('ports')}>
        <label className={css.fieldRow}>
          <span className={css.fieldLabel}>{t('port')}</span>
          <Input
            className={css.search as string}
            type="search"
            inputMode="numeric"
            icon={<IconSearchOutlineRegular size={14} />}
            value={port}
            onChange={onPortChange}
          />
        </label>
        {filteredPorts.length === 0
          ? <p className={css.empty}>{t('none')}</p>
          : <ul className={css.list}>
            {filteredPorts.map((entry, index) => <li key={index} className={css.row}>
              <div className={css.rowHead}>
                <code className={css.code}>{entry.address}:{entry.hostPort}/{entry.protocol}</code>
                <span className={css.rowSub}>→ {entry.container}:{entry.containerPort}</span>
              </div>
            </li>)}
          </ul>}
      </Card>

      <Card title={t('images')}>
        <p className={css.note}>{t('cleanup')}</p>
        {inventory.unusedImages.length === 0
          ? <p className={css.empty}>{t('none')}</p>
          : <ul className={css.list}>
            {inventory.unusedImages.map(image => <li key={image.id} className={css.row}>
              <div className={css.rowHead}>
                <code className={css.code}>{image.id}</code>
                <span className={css.rowSub}>{t('size', { size: (image.bytes / (1024 * 1024)).toFixed(1) })}</span>
                <div className={css.rowActions}>
                  <PrepareButton label={t('removeImage')} action="remove-image" target={image.id} onPrepare={prepare} busy={busy} danger />
                </div>
              </div>
            </li>)}
          </ul>}
        <h4 className={css.subTitle}>{t('tagged')}</h4>
        {inventory.unreferencedTaggedImages.length === 0
          ? <p className={css.empty}>{t('none')}</p>
          : <ul className={css.list}>
            {inventory.unreferencedTaggedImages.map(image => <li key={image.id} className={css.row}>
              <div className={css.rowHead}>
                <span className={css.rowSub}>{image.tags.join(', ')}</span>
                <span className={css.rowSub}>{t('size', { size: (image.bytes / (1024 * 1024)).toFixed(1) })}</span>
                <div className={css.rowActions}>
                  <PrepareButton label={t('removeImage')} action="remove-image" target={image.id} onPrepare={prepare} busy={busy} danger />
                </div>
              </div>
            </li>)}
          </ul>}
      </Card>
    </>}
  </div>
}

type ConversationProposal = Preview | {
  action: Action
  confirmation: string
  targetIds: string[]
  targets: TargetSummary[]
}

/**
 * Render the VOS operations overlays in the conversation shell: the host
 * container-management switch and the server-owned operation confirmation.
 * @param props - localized copy and the active Session runtime.
 * @returns the overlay elements.
 */
export function VosOpsConfirmation({ t, useSessions }: PropsLocale<'settings.vh-ops'> & PropsRuntime<'shell.overlay'>) {
  const sessionId = useSessions(s => Object.values(s.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)?.id)
  const [hostMode, setHostMode] = useState<{ sessionId: string; enabled: boolean }>()
  const [hostPrompt, setHostPrompt] = useState(false)
  const [hostError, setHostError] = useState(false)
  const [hostBusy, setHostBusy] = useState(false)
  const [pending, setPending] = useState<{ sessionId: string; proposal: ConversationProposal }>()
  const [result, setResult] = useState<{ sessionId: string; key: VosOpsKey; taskId?: string; results?: RemovalResult[] }>()
  const [busy, setBusy] = useState(false)
  const settled = useRef<string>(undefined)
  const proposal = pending?.sessionId === sessionId ? pending?.proposal : undefined
  const outcome = result?.sessionId === sessionId ? result : undefined

  useEffect(() => {
    setHostPrompt(false)
    setHostError(false)
    if (!sessionId) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const mode = await request<{ enabled: boolean }>('host-mode?sessionId=' + encodeURIComponent(sessionId)).catch(() => undefined)
        if (active) setHostMode(mode ? { sessionId, enabled: mode.enabled } : undefined)
        const data = await request<{ proposal: ConversationProposal | null }>('proposal?sessionId=' + encodeURIComponent(sessionId))
        if (active) setPending(data.proposal && data.proposal.confirmation !== settled.current
          ? { sessionId, proposal: data.proposal } : undefined)
      } catch {
        if (active) setPending(undefined)
      } finally {
        if (active) timer = setTimeout(() => void poll(), 2500)
      }
    }
    void poll()
    return () => { active = false; clearTimeout(timer) }
  }, [sessionId])

  const settle = useCallback(async (approved: boolean) => {
    if (!sessionId || !proposal || busy) return
    setBusy(true)
    settled.current = proposal.confirmation
    try {
      const response = await request<{ taskId?: string; results?: RemovalResult[] }>('confirm-proposal?sessionId=' + encodeURIComponent(sessionId),
        undefined, { confirmation: proposal.confirmation, approved, ...(approved ? ('targetIds' in proposal ? { targetIds: proposal.targetIds } : { targetId: proposal.targetId }) : {}) })
      if (approved) setResult({ sessionId, key: 'accepted', ...(response.results ? { results: response.results } : {}), ...(response.taskId ? { taskId: response.taskId } : {}) })
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      const key = code === 'targetChanged' || code === 'confirmationUnavailable' || code === 'imageDeleteConflict' ? code : 'failed'
      setResult({ sessionId, key })
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }, [sessionId, proposal, busy])
  const activeHostMode = hostMode?.sessionId === sessionId ? hostMode : undefined
  const setHostEnabled = useCallback(async (enabled: boolean) => {
    if (!sessionId || hostBusy) return
    setHostBusy(true)
    setHostError(false)
    try {
      const mode = await request<{ enabled: boolean }>('host-mode?sessionId=' + encodeURIComponent(sessionId),
        undefined, { enabled })
      setHostMode({ sessionId, enabled: mode.enabled })
      setHostPrompt(false)
    } catch {
      setHostError(true)
    } finally {
      setHostBusy(false)
    }
  }, [sessionId, hostBusy])
  const closeProposal = useCallback(() => {
    if (proposal) void settle(false)
    else setResult(undefined)
  }, [proposal, settle])
  const dismissHostPrompt = useCallback(() => { setHostPrompt(false) }, [])
  const enableHost = useCallback(() => { void setHostEnabled(true) }, [setHostEnabled])
  const toggleHost = useCallback(() => {
    if (activeHostMode === undefined) return
    if (activeHostMode.enabled) void setHostEnabled(false)
    else setHostPrompt(true)
  }, [activeHostMode, setHostEnabled])
  const skipProposal = useCallback(() => { void settle(false) }, [settle])
  const confirmProposal = useCallback(() => { void settle(true) }, [settle])
  const dismissResult = useCallback(() => { setResult(undefined) }, [])
  return <>
    {activeHostMode && <aside className={css.hostDock} aria-label={t('hostManagement')}>
      {hostPrompt
        ? <section role="group" aria-label={t('hostManagement')} className={css.hostPanel}>
          <p className={css.hostText}>{t('hostDescription')}</p>
          <div className={css.hostActions}>
            <Button variant="outline" size="sm" disabled={hostBusy} onClick={dismissHostPrompt}>{t('cancel')}</Button>
            <Button variant="primary" size="sm" disabled={hostBusy} onClick={enableHost}>{t('hostEnable')}</Button>
          </div>
        </section>
        : <Button
          variant="outline"
          size="sm"
          className={css.hostToggle}
          icon={activeHostMode.enabled ? <StateDot state="done" size={8} /> : <IconShieldOutlineRegular size={14} />}
          disabled={hostBusy}
          onClick={toggleHost}
        >{t(activeHostMode.enabled ? 'hostDisable' : 'hostManagement')}</Button>}
      {hostError && <p role="alert" className={css.hostPanel}>{t('failed')}</p>}
    </aside>}
    <Modal
      open={proposal !== undefined || outcome !== undefined}
      onClose={closeProposal}
      title={t('proposalTitle')}
      closeLabel={t('cancel')}
      className={css.proposalDialog as string}
      footer={proposal !== undefined
        ? <>
          <Button variant="outline" disabled={busy} onClick={skipProposal}>{t('skip')}</Button>
          <Button variant="primary" disabled={busy} onClick={confirmProposal}>{t('confirm')}</Button>
        </>
        : <Button variant="outline" onClick={dismissResult}>{t('cancel')}</Button>}
    >
      <div className={css.dialogContent}>
        {outcome && <p className={css.dialogText} role="status">
          {t(outcome.key)} {outcome.taskId && <code className={css.code}>{outcome.taskId}</code>}
        </p>}
        {outcome?.results && <ul className={css.targetList}>{outcome.results.map(item => <li key={item.id} className={css.targetItem}>
          <span>{t(item.removed ? 'removed' : 'removalFailed')} · <code className={css.code}>{item.id}</code></span>
          {item.error === 'image-delete-conflict' && <span className={css.dialogMuted}>{t('imageDeleteConflict')}</span>}
        </li>)}</ul>}
        {proposal && <section key={proposal.confirmation} className={css.dialogContent}>
          <p className={css.dialogText}>{t('pending')}</p>
          <p className={css.dialogText}><strong>{t(actionLabel(proposal.action))}</strong></p>
          <ul className={css.targetList} aria-label={t('targetList')}>
            {('targets' in proposal ? proposal.targets : [proposal.target as TargetSummary]).map((target, index) => {
              const id = 'targetIds' in proposal ? proposal.targetIds[index] : proposal.targetId
              const version = target.stack?.version ?? target.version
              return <li key={id} className={css.targetItem}>
                {target.name && <div className={css.targetLine}><span className={css.targetLabel}>{t('targetName')}</span><span>{target.name}</span></div>}
                {target.image && <div className={css.targetLine}><span className={css.targetLabel}>{t('targetImage')}</span><span>{target.image}</span></div>}
                {!!target.tags?.length && <div className={css.targetLine}><span className={css.targetLabel}>{t('targetImage')}</span><span>{target.tags.join(', ')}</span></div>}
                {version && <div className={css.targetLine}><span className={css.targetLabel}>{t('targetVersion')}</span><span>{version}</span></div>}
                <div className={css.targetLine}><span className={css.targetLabel}>{t('targetIdLabel')}</span><code className={css.code}>{id}</code></div>
              </li>
            })}
          </ul>
        </section>}
      </div>
    </Modal>
  </>
}
