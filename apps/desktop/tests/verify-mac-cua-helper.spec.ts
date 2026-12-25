import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { verifyMacCuaHelper } from '../scripts/verify-mac-cua-helper.ts'

const bundle = 'a'.repeat(64)

it.each(['ready', 'missing-receipt', 'bad-receipt', 'missing-binary', 'unexecutable-binary'] as const)(
  'requires a staged macOS Computer Use application in the copied runtime (%s)', (kind) => {
    const root = mkdtempSync(join(tmpdir(), 'desktop-mac-cua-'))
    onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
    const directory = join(root, 'node_modules/@deepseek-ai/dsh-cua-macos/native/bin/darwin-arm64')
    const executable = join(directory, bundle, 'DSH Computer Use.app/Contents/MacOS/dsh-cua-native')
    mkdirSync(dirname(executable), { recursive: true })
    if (kind !== 'missing-receipt') writeFileSync(join(directory, 'current.json'), kind === 'bad-receipt' ? '{}' : JSON.stringify({ bundle }))
    if (!kind.startsWith('missing-binary')) writeFileSync(executable, 'fixture', { mode: kind === 'unexecutable-binary' ? 0o644 : 0o755 })
    if (kind === 'unexecutable-binary') chmodSync(executable, 0o644)
    const verify = () => { verifyMacCuaHelper(root, 'arm64') }
    if (kind === 'ready') expect(verify).not.toThrow()
    else expect(verify).toThrow(/CUA receipt|expected an executable file/u)
  },
)
