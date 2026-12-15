import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { registerReimbursementFlowTool, resolveRuntime } from './tool.ts'

/** Cordis plugin name. */
export const name = 'skill-reimbursement'

/** Optional runtime overrides for the bundled reimbursement CLI. */
export interface Config {
  /** Absolute `skills/` directory holding `reimbursement/scripts/reimbursement.py`. */
  readonly assetRoot?: string
  /** Python interpreter command; defaults to `python3`. */
  readonly python?: string
  /** Per-call deadline in milliseconds; defaults to 600000. */
  readonly timeoutMs?: number
}

/** Validated runtime override configuration. */
export const Config: z<Config> = z.object({
  assetRoot: z.string().min(1),
  python: z.string().min(1),
  timeoutMs: z.natural().min(1_000).max(3_600_000),
})

/**
 * Mount the IM reimbursement flow tool.
 * @param ctx - plugin context carrying the tool, shell, and working-directory services.
 * @param config - optional runtime overrides.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const runtime = resolveRuntime(config)
  ctx.inject(['tools', 'shell', 'workingDirectory'], (toolCtx) => {
    registerReimbursementFlowTool(toolCtx, runtime)
  })
}
