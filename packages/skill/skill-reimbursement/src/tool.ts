import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type {} from '@deepseek-ai/dsh-shell'
import type {} from '@deepseek-ai/dsh-working-directory'

const DEFAULT_TIMEOUT_MS = 600_000

/** Validated plugin configuration for locating and running the reimbursement CLI. */
export interface ReimbursementPluginConfig {
  /** Absolute `skills/` directory holding `reimbursement/scripts/reimbursement.py`. */
  readonly assetRoot?: string
  /** Python interpreter command; defaults to `python3`. */
  readonly python?: string
  /** Per-call deadline in milliseconds; defaults to 600000. */
  readonly timeoutMs?: number
}

/** Resolved runtime inputs for one tool registration. */
export interface ReimbursementRuntime {
  readonly python: string
  readonly cli: string
  readonly timeoutMs: number
}

/**
 * Resolve the reimbursement CLI location and Python command.
 * @param config - optional plugin overrides.
 * @returns executable and script paths with their validated timeout.
 * @throws when the asset root is relative, the CLI is missing, or a value is invalid.
 */
export function resolveRuntime(config: ReimbursementPluginConfig = {}): ReimbursementRuntime {
  const assetRoot = config.assetRoot
    ?? process.env.VH_SKILLS_DIR
    ?? process.env.DSH_BUNDLED_SKILL_DIR
    ?? fileURLToPath(new URL('../../../../skills/', import.meta.url))
  if (!isAbsolute(assetRoot)) throw new Error('skill-reimbursement: assetRoot must be an absolute directory')
  const cli = join(assetRoot, 'reimbursement', 'scripts', 'reimbursement.py')
  let exists = false
  try {
    exists = statSync(cli).isFile()
  } catch {
    exists = false
  }
  if (!exists) throw new Error(`skill-reimbursement: expected the reimbursement CLI at ${cli}`)
  const python = (config.python ?? 'python3').trim()
  if (python === '') throw new Error('skill-reimbursement: python must be a non-empty command')
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000) {
    throw new Error('skill-reimbursement: timeoutMs must be an integer of at least 1000')
  }
  return { python, cli, timeoutMs }
}

interface FlowArgs {
  readonly template?: string
  readonly entry?: boolean
  readonly cancel?: boolean
  readonly done?: boolean
  readonly reopen?: boolean
  readonly header?: readonly string[]
  readonly file?: readonly string[]
  readonly fields?: readonly Record<string, JsonValue>[]
  readonly subject?: readonly string[]
  readonly choice?: readonly string[]
  readonly remove?: readonly number[]
  readonly replace?: readonly string[]
  readonly reocr?: readonly number[]
}

function quote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

/**
 * Build the shell command that runs one flow step with the tool-owned chat and message ids.
 * @param runtime - resolved executable paths.
 * @param args - structured slot updates from the model.
 * @param chat - session identity used as the conversation key.
 * @param messageId - current user message identity for retry idempotency.
 * @returns one shell command string.
 */
export function buildFlowCommand(
  runtime: ReimbursementRuntime,
  args: FlowArgs,
  chat: string,
  messageId: string,
): string {
  const parts = ['flow', '--chat', chat, '--message-id', messageId]
  if (args.template !== undefined) parts.push('--template', args.template)
  if (args.entry === true) parts.push('--entry')
  if (args.cancel === true) parts.push('--cancel')
  if (args.done === true) parts.push('--done')
  if (args.reopen === true) parts.push('--reopen')
  for (const header of args.header ?? []) parts.push('--header', header)
  for (const file of args.file ?? []) parts.push('--file', file)
  for (const field of args.fields ?? []) parts.push('--fields', JSON.stringify(field))
  for (const subject of args.subject ?? []) parts.push('--subject', subject)
  for (const choice of args.choice ?? []) parts.push('--choice', choice)
  for (const row of args.remove ?? []) parts.push('--remove', String(row))
  for (const target of args.replace ?? []) parts.push('--replace', target)
  for (const row of args.reocr ?? []) parts.push('--reocr', String(row))
  return [runtime.python, runtime.cli, ...parts].map(quote).join(' ')
}

async function currentMessageId(agent: Agent): Promise<string> {
  const events = await agent.session.readEvents()
  for (const event of events.toReversed()) {
    if (event.type !== 'user/message') continue
    const source = event.data.source
    if (source.kind !== 'user') continue
    const rpcId = (source as { rpcId?: unknown }).rpcId
    if (typeof rpcId === 'string' && rpcId.trim() !== '') return rpcId
    return String(event.data.id)
  }
  throw new Error('reimbursement_flow requires a user message in the current session')
}

function parseJsonObject(text: string): Record<string, JsonValue> | undefined {
  if (text === '') return undefined
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, JsonValue>
}

/**
 * Register the `reimbursement_flow` tool on a context carrying tools, shell, and working directory services.
 * @param ctx - plugin context with the required services.
 * @param runtime - resolved executable paths and timeout.
 */
export function registerReimbursementFlowTool(ctx: Context, runtime: ReimbursementRuntime): void {
  ctx.tools.register(defineTool({
    name: 'reimbursement_flow',
    description: 'Advance the current /报销 IM reimbursement flow for the conversation. Chat and message ids are bound automatically. Only one flow is active per conversation; entry starts or restarts it. If the user message is ambiguous, ask the user instead of guessing. When the user uploads their own reimbursement form template (.xlsx), pass its local path as template; the conversation remembers it and uses it instead of the built-in default. Draft edits: remove withdraws invoice rows, replace swaps invoice rows with new files in file order, reocr re-recognizes stored original files, and reopen re-enters an already generated order; each edit recalculates the total. Return the JSON result: relay reply verbatim; needs_category returns allowed_categories; needs_choices returns allowed_subjects; needs_fields asks for fields (local mode entries carry ocr_text for the model to parse, cloud mode requires reading the image; entries may carry action replace/reocr and row); needs_user returns an invalid-input reply to relay verbatim and wait for the user instead of retrying; when xlsx is returned, deliver that file once with present and no extra text.',
    parameters: {
      template: { type: 'string', description: 'Local path of a reimbursement form .xlsx template the user uploaded in this conversation. Omit when no template was uploaded; the built-in template is used.' },
      entry: { type: 'boolean', description: 'User sent /报销: start or restart the current reimbursement flow.' },
      cancel: { type: 'boolean', description: 'User cancelled the current reimbursement flow.' },
      done: { type: 'boolean', description: 'User says invoices are complete (好了/发完了/就这样), or confirms regenerating a reopened draft.' },
      reopen: { type: 'boolean', description: 'User wants to modify the last generated order in this chat; opens it as an editable draft without resubmitting materials.' },
      header: {
        type: 'array',
        items: { type: 'string' },
        description: 'Header slot updates as key=value strings, e.g. "applicant=张三", "department=研发部", "project=项目A", "category=研发". Pass project= when the user has no project.',
      },
      file: {
        type: 'array',
        items: { type: 'string' },
        description: 'Inbound invoice or material file paths in message order, including new files used for replacements.',
      },
      fields: {
        type: 'array',
        items: { type: 'object', additionalProperties: true },
        description: 'Invoice field objects aligned with file order, followed by fields for reocr rows in order; pass them only after needs_fields is returned (parse the ocr_text in each entry for local mode, or read the image in cloud mode). In local mode fields supplied before needs_fields are ignored and local OCR is forced.',
      },
      subject: {
        type: 'array',
        items: { type: 'string' },
        description: 'Chosen subjects as row=subject strings, e.g. "1=员工福利费". Must match allowed_subjects; invalid subjects or categories return needs_user with a user-facing reply to relay verbatim, then wait for the user instead of retrying.',
      },
      choice: {
        type: 'array',
        items: { type: 'string' },
        description: 'Candidate subjects as row=label:subject1|subject2 strings, e.g. "1=餐饮费:业务招待费|员工福利费".',
      },
      remove: {
        type: 'array',
        items: { type: 'number' },
        description: 'Invoice row numbers to withdraw from the draft, e.g. [2]. Reply lists the remaining rows and recalculated total.',
      },
      replace: {
        type: 'array',
        items: { type: 'string' },
        description: 'Aligned with file: row number to replace with that file, or empty string for a new invoice. Example: file:["/tmp/new.jpg"], replace:["2"]. For mixed new and replacement files keep both arrays the same length.',
      },
      reocr: {
        type: 'array',
        items: { type: 'number' },
        description: 'Invoice row numbers to re-recognize from their stored original files, e.g. [2]. Local mode returns needs_fields with ocr_text; pass the parsed fields back aligned after any file fields.',
      },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error('reimbursement_flow requires an active agent session')
      const chat = String(agent.session.id)
      const messageId = await currentMessageId(agent)
      const workdir = await ctx.workingDirectory.ensure(agent, exec.signal)
      const command = buildFlowCommand(runtime, args, chat, messageId)
      const policy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session })
      const spec = ctx.shell.resolve({
        command,
        workdir,
        timeoutMs: runtime.timeoutMs,
        signal: exec.signal,
        ...(policy === undefined ? {} : { sandboxPolicy: policy }),
      })
      const result = await (await ctx.shell.execute(spec)).result()
      if (result.timedOut) throw new Error(`reimbursement_flow timed out after ${String(runtime.timeoutMs)} ms`)
      if (result.aborted) throw new Error('reimbursement_flow was cancelled')
      const output = parseJsonObject(result.stdout.text.trim())
      if (output !== undefined) return output
      const detail = [result.stderr.text.trim(), result.stdout.text.trim()].filter(text => text !== '').join(' ')
      throw new Error(
        `reimbursement_flow failed (exit ${String(result.exitCode)})${detail === '' ? '' : `: ${detail.slice(-500)}`}`,
      )
    },
  }))
}
