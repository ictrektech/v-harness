import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ToolDefinition, ToolExecutionToken, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import * as plugin from '../src/index.ts'
import {
  buildFlowCommand,
  registerReimbursementFlowTool,
  resolveRuntime,
  type ReimbursementRuntime,
} from '../src/tool.ts'

const SKILLS_ROOT = fileURLToPath(new URL('../../../../skills/', import.meta.url))
const RUNTIME: ReimbursementRuntime = {
  python: 'python3',
  cli: `${SKILLS_ROOT}reimbursement/scripts/reimbursement.py`,
  timeoutMs: 600_000,
}

interface ShellResult {
  readonly timedOut: boolean
  readonly aborted: boolean
  readonly exitCode: number | null
  readonly stdout: { readonly text: string }
  readonly stderr: { readonly text: string }
}

interface Policy {
  resolve(request: { session: unknown }): { mode: string }
}

interface HostOptions {
  readonly result?: Partial<ShellResult>
  readonly policy?: Policy
}

/** Build a tool host with recording shell and working-directory stubs. */
function host(options: HostOptions = {}): {
  readonly definition: ToolDefinition
  readonly requests: Record<string, unknown>[]
  readonly ctx: never
} {
  const definitions: ToolDefinition[] = []
  const requests: Record<string, unknown>[] = []
  const result: ShellResult = {
    timedOut: false,
    aborted: false,
    exitCode: 0,
    stdout: { text: '{"ok":true}' },
    stderr: { text: '' },
    ...options.result,
  }
  const ctx = {
    tools: {
      register: (definition: ToolDefinition) => {
        definitions.push(definition)
        return () => {}
      },
    },
    workingDirectory: { ensure: async () => '/workspace' },
    shell: {
      resolve: (request: Record<string, unknown>) => {
        requests.push(request)
        return request
      },
      execute: async () => ({ result: async () => result }),
    },
    get: (name: string) => name === 'sandboxPolicy' ? options.policy : undefined,
  }
  registerReimbursementFlowTool(ctx as never, RUNTIME)
  const definition = definitions[0]
  if (definition === undefined) throw new Error('tool did not register')
  return { definition, requests, ctx: ctx as never }
}

/** One tool execution context carrying an optional fake agent. */
function execOf(options: { readonly agent?: boolean; readonly events?: readonly unknown[] } = {}): ToolRunContext {
  const token = Symbol('reimbursement-flow') as ToolExecutionToken
  return {
    callId: ToolCallId('call-1'),
    rootCallId: ToolCallId('call-1'),
    name: 'reimbursement_flow',
    arguments: {},
    signal: new AbortController().signal,
    token,
    ...options.agent === false ? {} : {
      agent: {
        session: {
          id: 'session-1',
          readEvents: async () => options.events ?? [
            { type: 'user/message', data: { id: 'message-1', source: { kind: 'user', rpcId: 'weixin-1' } } },
          ],
        },
      },
    },
  } as never
}

const cleanup: string[] = []
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map(path => rm(path, { recursive: true, force: true })))
  delete process.env.VH_SKILLS_DIR
  delete process.env.DSH_BUNDLED_SKILL_DIR
})

async function tempSkills(missing = false): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'vh-skill-reimbursement-'))
  cleanup.push(root)
  if (!missing) {
    await mkdir(join(root, 'reimbursement', 'scripts'), { recursive: true })
    await writeFile(join(root, 'reimbursement', 'scripts', 'reimbursement.py'), '')
  }
  return root
}

describe('resolveRuntime', () => {
  it('falls back to the repository skills directory and default python or timeout', () => {
    const runtime = resolveRuntime()
    expect(runtime.cli).toBe(join(SKILLS_ROOT, 'reimbursement', 'scripts', 'reimbursement.py'))
    expect(runtime.python).toBe('python3')
    expect(runtime.timeoutMs).toBe(600_000)
  })

  it('prefers explicit configuration over both environment variables', async () => {
    process.env.VH_SKILLS_DIR = await tempSkills()
    process.env.DSH_BUNDLED_SKILL_DIR = await tempSkills()
    const explicit = await tempSkills()
    const runtime = resolveRuntime({ assetRoot: explicit, python: ' python3.12 ', timeoutMs: 1000 })
    expect(runtime.cli).toBe(join(explicit, 'reimbursement', 'scripts', 'reimbursement.py'))
    expect(runtime.python).toBe('python3.12')
    expect(runtime.timeoutMs).toBe(1000)
  })

  it('reads VH_SKILLS_DIR, then DSH_BUNDLED_SKILL_DIR', async () => {
    const bundled = await tempSkills()
    const direct = await tempSkills()
    process.env.DSH_BUNDLED_SKILL_DIR = bundled
    expect(resolveRuntime().cli).toBe(join(bundled, 'reimbursement', 'scripts', 'reimbursement.py'))
    process.env.VH_SKILLS_DIR = direct
    expect(resolveRuntime().cli).toBe(join(direct, 'reimbursement', 'scripts', 'reimbursement.py'))
  })

  it('rejects relative, missing, and non-file CLI locations', async () => {
    expect(() => resolveRuntime({ assetRoot: 'skills' })).toThrow(/absolute directory/u)
    const missing = await tempSkills(true)
    expect(() => resolveRuntime({ assetRoot: missing })).toThrow(/expected the reimbursement CLI/u)
    await mkdir(join(missing, 'reimbursement', 'scripts', 'reimbursement.py'), { recursive: true })
    expect(() => resolveRuntime({ assetRoot: missing })).toThrow(/expected the reimbursement CLI/u)
  })

  it('rejects blank python commands and invalid timeouts', async () => {
    const root = await tempSkills()
    expect(() => resolveRuntime({ assetRoot: root, python: '   ' })).toThrow(/python must be a non-empty/u)
    expect(() => resolveRuntime({ assetRoot: root, timeoutMs: 999 })).toThrow(/timeoutMs/u)
    expect(() => resolveRuntime({ assetRoot: root, timeoutMs: 1000.5 })).toThrow(/timeoutMs/u)
  })
})

describe('buildFlowCommand', () => {
  it('quotes executable paths and passes every slot flag', () => {
    const command = buildFlowCommand({ python: 'py thon', cli: "it's/cli.py", timeoutMs: 1000 }, {
      template: '/tmp/用户模板.xlsx',
      entry: true,
      cancel: true,
      done: true,
      reopen: true,
      header: ['applicant=张三', 'project='],
      file: ['/tmp/a b.jpg'],
      fields: [{ item_name: '*餐饮服务*餐饮费', total_with_tax: '80.00', is_red: false }],
      subject: ['1=员工福利费'],
      choice: ['1=餐饮费:业务招待费|员工福利费'],
      remove: [2],
      replace: ['2', ''],
      reocr: [1],
    }, 'session-1', 'message-1')
    expect(command).toBe([
      "'py thon'", "'it'\\''s/cli.py'", "'flow'",
      "'--chat'", "'session-1'", "'--message-id'", "'message-1'",
      "'--template'", "'/tmp/用户模板.xlsx'",
      "'--entry'", "'--cancel'", "'--done'", "'--reopen'",
      "'--header'", "'applicant=张三'", "'--header'", "'project='",
      "'--file'", "'/tmp/a b.jpg'",
      "'--fields'", `'${JSON.stringify({ item_name: '*餐饮服务*餐饮费', total_with_tax: '80.00', is_red: false })}'`,
      "'--subject'", "'1=员工福利费'",
      "'--choice'", "'1=餐饮费:业务招待费|员工福利费'",
      "'--remove'", "'2'",
      "'--replace'", "'2'", "'--replace'", "''",
      "'--reocr'", "'1'",
    ].join(' '))
  })

  it('omits flags whose arrays are absent', () => {
    const command = buildFlowCommand(RUNTIME, {}, 'chat', 'msg')
    expect(command).toBe(
      `'${RUNTIME.python}' '${RUNTIME.cli}' 'flow' '--chat' 'chat' '--message-id' 'msg'`,
    )
  })
})

describe('reimbursement_flow tool', () => {
  it('binds the current session and latest user rpcId and passes the sandbox policy', async () => {
    let observedSession: unknown
    const policy = {
      resolve: vi.fn((request: { session: unknown }) => {
        observedSession = request.session
        return { mode: 'workspace-write' }
      }),
    }
    const { definition, requests } = host({
      policy,
      result: { stdout: { text: '{"ok":true,"reply":"已收到"}' } },
    })
    const value = await definition.execute({
      template: '/tmp/用户模板.xlsx',
      header: ['applicant=张三'],
      file: ['/tmp/invoice.jpg'],
      fields: [{ item_name: '餐饮费', total_with_tax: '80.00' }],
    }, execOf({
      events: [
        { type: 'user/message', data: { id: 'old', source: { kind: 'user', rpcId: 'weixin-old' } } },
        { type: 'assistant/message', data: {} },
        { type: 'user/message', data: { id: 'message-2', source: { kind: 'user', rpcId: 'weixin-2' } } },
      ],
    }))
    expect(value).toEqual({ ok: true, reply: '已收到' })
    expect(requests).toHaveLength(1)
    const request = requests[0]
    expect(request?.command).toContain("'--chat' 'session-1' '--message-id' 'weixin-2'")
    expect(request?.command).toContain("'--template' '/tmp/用户模板.xlsx'")
    expect(request?.command).toContain("'--header' 'applicant=张三'")
    expect(request?.command).toContain("'--file' '/tmp/invoice.jpg'")
    expect(request?.workdir).toBe('/workspace')
    expect(request?.timeoutMs).toBe(600_000)
    expect(request?.sandboxPolicy).toEqual({ mode: 'workspace-write' })
    expect(policy.resolve).toHaveBeenCalledTimes(1)
    expect(observedSession).toMatchObject({ id: 'session-1' })
    const rendered = definition.output.render({}, value as JsonValue)
    expect(rendered).toEqual([{ type: 'text', text: JSON.stringify(value) }])
  })

  it('omits sandboxPolicy when the optional service is absent', async () => {
    const { definition, requests } = host()
    await definition.execute({ entry: true, done: true }, execOf({
      events: [{ type: 'user/message', data: { id: 'message-1', source: { kind: 'user' } } }],
    }))
    expect(requests[0]?.command).toContain("'--entry' '--done'")
    expect(requests[0]?.command).toContain("'--message-id' 'message-1'")
    expect('sandboxPolicy' in (requests[0] ?? {})).toBe(false)
  })

  it('walks past non-user events and falls back to message.id for empty or non-string rpcId', async () => {
    const { definition, requests } = host()
    await definition.execute({ cancel: true }, execOf({
      events: [
        { type: 'user/message', data: { id: 'plain-1', source: { kind: 'user', rpcId: '   ' } } },
        { type: 'runtime-context', data: {} },
      ],
    }))
    expect(requests[0]?.command).toContain("'--message-id' 'plain-1'")
    const second = host()
    await second.definition.execute({}, execOf({
      events: [
        { type: 'user/message', data: { id: 'plain-2', source: { kind: 'user', rpcId: 42 } } },
        { type: 'user/message', data: { id: 'other', source: { kind: 'runtime-context' } } },
      ],
    }))
    expect(second.requests[0]?.command).toContain("'--message-id' 'plain-2'")
  })

  it('fails when there is no agent or no user message', async () => {
    const { definition } = host()
    await expect(definition.execute({}, execOf({ agent: false }))).rejects.toThrow(/active agent session/u)
    await expect(definition.execute({}, execOf({ events: [{ type: 'runtime-context', data: {} }] })))
      .rejects.toThrow(/requires a user message/u)
  })

  it('reports timeout and cancellation independently', async () => {
    const timedOut = host({ result: { timedOut: true } })
    await expect(timedOut.definition.execute({}, execOf())).rejects.toThrow(/timed out after 600000 ms/u)
    const aborted = host({ result: { aborted: true } })
    await expect(aborted.definition.execute({}, execOf())).rejects.toThrow(/was cancelled/u)
  })

  it('rejects empty, malformed, and non-object output with captured diagnostics', async () => {
    const empty = host({ result: { exitCode: 2, stdout: { text: '' }, stderr: { text: 'boom' } } })
    await expect(empty.definition.execute({}, execOf())).rejects.toThrow(/failed \(exit 2\): boom/u)
    const malformed = host({ result: { exitCode: 1, stdout: { text: 'not json' }, stderr: { text: '' } } })
    await expect(malformed.definition.execute({}, execOf())).rejects.toThrow(/failed \(exit 1\): not json/u)
    const array = host({ result: { exitCode: 0, stdout: { text: '[1]' }, stderr: { text: '' } } })
    await expect(array.definition.execute({}, execOf())).rejects.toThrow(/failed \(exit 0\): \[1\]/u)
    const noDetail = host({ result: { exitCode: null, stdout: { text: 'null' }, stderr: { text: '' } } })
    await expect(noDetail.definition.execute({}, execOf())).rejects.toThrow(/failed \(exit null\): null$/u)
    const silent = host({ result: { exitCode: 0, stdout: { text: '' }, stderr: { text: '' } } })
    await expect(silent.definition.execute({}, execOf())).rejects.toThrow(/failed \(exit 0\)$/u)
  })

  it('returns structured workflow errors printed as JSON even on exit 2', async () => {
    const { definition } = host({
      result: { exitCode: 2, stdout: { text: '{"ok":false,"code":"invalid-category","errors":["bad"]}' }, stderr: { text: '' } },
    })
    await expect(definition.execute({ header: ['category=bad'] }, execOf()))
      .resolves.toEqual({ ok: false, code: 'invalid-category', errors: ['bad'] })
  })
})

describe('plugin entry', () => {
  it('resolves configuration and registers the tool through the injected services', async () => {
    const root = await tempSkills()
    const registered: ToolDefinition[] = []
    const services: string[][] = []
    const ctx = {
      inject: (names: readonly string[], callback: (toolCtx: unknown) => void) => {
        services.push([...names])
        callback({
          tools: { register: (definition: ToolDefinition) => { registered.push(definition); return () => {} } },
          workingDirectory: { ensure: async () => '/workspace' },
          shell: { resolve: (request: unknown) => request, execute: async () => ({ result: async () => ({ timedOut: false, aborted: false, exitCode: 0, stdout: { text: '{}' }, stderr: { text: '' } }) }) },
          get: () => undefined,
        })
      },
    }
    plugin.apply(ctx as never, { assetRoot: root, python: 'python3', timeoutMs: 2000 })
    expect(services).toEqual([['tools', 'shell', 'workingDirectory']])
    expect(registered.map(tool => tool.name)).toEqual(['reimbursement_flow'])
    expect(plugin.name).toBe('skill-reimbursement')
    expect(plugin.Config({ assetRoot: root, python: 'python3', timeoutMs: 1000 })).toMatchObject({ assetRoot: root })
    expect(() => plugin.Config({ timeoutMs: 999 })).toThrow()
  })
})
