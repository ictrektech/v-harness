import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  desktopSetupRequired,
  desktopSetupStateExists,
  desktopSetupStatePath,
  readDesktopSetupState,
  writeDesktopSetupState,
} from '../src/setup-settings.ts'

let root: string | undefined
afterEach(() => {
  if (root !== undefined) rmSync(root, { recursive: true, force: true })
  root = undefined
})

function userData(): string {
  root = mkdtempSync(join(tmpdir(), 'dsh-setup-settings-'))
  return root
}

describe('desktop setup state persistence', () => {
  it('round-trips completed and skipped markers and normalizes LAN', async () => {
    const dir = userData()
    expect(readDesktopSetupState(dir)).toBeUndefined()
    expect(desktopSetupStateExists(dir)).toBe(false)
    expect(desktopSetupRequired({ markerExists: false })).toBe(true)
    expect(desktopSetupRequired({ markerExists: false, skipSetup: true })).toBe(false)

    await writeDesktopSetupState(dir, { version: 1, outcome: 'completed', appIcon: 'classic', browserAccess: true, networkExposure: 'lan' })
    expect(desktopSetupStateExists(dir)).toBe(true)
    expect(readDesktopSetupState(dir)).toEqual({ version: 1, outcome: 'completed', appIcon: 'classic', browserAccess: true, networkExposure: 'lan' })

    await writeDesktopSetupState(dir, { version: 1, outcome: 'skipped', appIcon: 'default', browserAccess: false, networkExposure: 'loopback' })
    expect(readDesktopSetupState(dir)?.outcome).toBe('skipped')
  })

  it('treats corrupt or structurally invalid markers as absent', () => {
    const dir = userData()
    mkdirSync(join(dir, 'desktop'), { recursive: true })
    writeFileSync(desktopSetupStatePath(dir), '{broken')
    expect(readDesktopSetupState(dir)).toBeUndefined()
    writeFileSync(desktopSetupStatePath(dir), JSON.stringify({ version: 2, outcome: 'completed' }))
    expect(readDesktopSetupState(dir)).toBeUndefined()
  })

  it('falls back invalid optional leaves while keeping a valid marker', () => {
    const dir = userData()
    mkdirSync(join(dir, 'desktop'), { recursive: true })
    writeFileSync(desktopSetupStatePath(dir), JSON.stringify({ version: 1, outcome: 'completed', appIcon: 'neon', browserAccess: false, networkExposure: 'lan' }))
    expect(readDesktopSetupState(dir)).toEqual({ version: 1, outcome: 'completed', appIcon: 'default', browserAccess: false, networkExposure: 'loopback' })
  })
})
