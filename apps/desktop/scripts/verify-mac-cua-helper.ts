/** Verify the staged macOS CUA application receipt and executable in the copied Desktop runtime. */
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const Receipt = z.object({ bundle: z.string().regex(/^[a-f0-9]{64}$/u) }).strict()

/**
 * @param root - Materialized Desktop runtime containing node_modules.
 * @param arch - Installer target architecture.
 * @throws If the provider lacks a valid current.json receipt or executable Computer Use application.
 */
export function verifyMacCuaHelper(root: string, arch: 'arm64' | 'x64'): void {
  const directory = join(root, 'node_modules/@deepseek-ai/dsh-cua-macos/native/bin', `darwin-${arch}`)
  let receipt: z.infer<typeof Receipt>
  try {
    receipt = Receipt.parse(JSON.parse(readFileSync(join(directory, 'current.json'), 'utf8')))
  } catch (error) {
    throw new Error(`desktop runtime: missing or invalid CUA receipt at ${join(directory, 'current.json')}; stage the macOS CUA helper before packaging`, { cause: error })
  }
  const executable = join(directory, receipt.bundle, 'DSH Computer Use.app', 'Contents', 'MacOS', 'dsh-cua-native')
  const stat = lstatSync(executable, { throwIfNoEntry: false })
  if (!stat?.isFile() || (stat.mode & 0o111) === 0) {
    throw new Error(`desktop runtime: expected an executable file at ${executable}; check the macOS CUA provider tarball in the package set`)
  }
}
