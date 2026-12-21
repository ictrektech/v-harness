/** Shared rules for the v-harness Desktop VOS plugin payload. */
export const PAYLOAD_ONLY_PLUGINS: ReadonlySet<string>
/** Client packages this repository builds but does not publish. */
export const UNPUBLISHED_CLIENT_PACKAGES: readonly string[]
/** Bundles the v-harness profile selects before the registry plugins. */
export const VOS_EXTRA_HEAD: readonly string[]
/** Staging plan derived from the registry plugin list. */
export interface RegistryStaging {
  readonly install: readonly (readonly [string, string])[]
  readonly declared: readonly (readonly [string, string])[]
  versions(modules: string): Record<string, string>
}
/**
 * Split the registry plugin list into install specs and declared profile dependency versions.
 * @param registry - plugin name to exact version.
 * @returns staging plan.
 */
export function registryStaging(registry: Readonly<Record<string, string>>): RegistryStaging
/**
 * Bundles the Desktop VOS profile selects in addition to the Web profile template.
 * @param registry - plugin name to exact version.
 * @param optional - registry plugins left to the user.
 * @returns bundle names in profile order.
 */
export function vosExtraBundles(registry: Readonly<Record<string, string>>, optional: readonly string[]): readonly string[]
