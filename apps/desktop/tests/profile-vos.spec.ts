import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { composeEntries, loadProfileDirectory } from '@deepseek-ai/dsh-app-boot'
import { createPluginProfile } from '../src/project-manager.ts'

it('mounts V-Voice speech providers and browser controls in the Desktop profile', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-desktop-profile-vos-'))
  try {
    const profileDir = join(home, 'profiles', 'desktop')
    createPluginProfile(profileDir, true)
    const installAnchor = fileURLToPath(new URL('../../cli/package.json', import.meta.url))
    const profile = loadProfileDirectory('dsh desktop', profileDir, installAnchor)
    const warnings: string[] = []
    const rows = composeEntries([
      ...profile.layers.map(layer => layer.patches),
      profile.patches,
    ], message => warnings.push(message))

    expect(rows.find(row => row.id === 'speech-to-text')).toMatchObject({
      name: '@deepseek-ai/dsh-experimental-speech-to-text',
    })
    expect(rows.find(row => row.id === 'ui-voice-input')).toMatchObject({
      name: '@deepseek-ai/dsh-experimental-client-ui-voice-input',
    })
    expect(rows.find(row => row.id === 'speech-to-text-v-scheduler')).toMatchObject({
      name: '@deepseek-ai/dsh-desktop-host/vos-voice',
    })
    expect(rows.find(row => row.id === 'api-speech-to-text')).toMatchObject({
      name: '@deepseek-ai/dsh-experimental-api-speech-to-text',
    })
    expect(rows.find(row => row.id === 'ui-voice-input')).toMatchObject({
      name: '@deepseek-ai/dsh-experimental-client-ui-voice-input',
    })
    expect(rows.some(row => ['vos-office', 'ui-voffice', 'dsh-skydive'].includes(row.id))).toBe(false)
    expect(warnings).toEqual([])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
