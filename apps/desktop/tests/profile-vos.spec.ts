import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { composeEntries, loadProfileDirectory } from '@deepseek-ai/dsh-app-boot'
import { createPluginProfile } from '../src/project-manager.ts'
import { stageVosPlugins } from '../src/vos-plugins.ts'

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

it('lists payload bundles before the Desktop Host and loads the carrier rows after staging', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-desktop-profile-vos-payload-'))
  try {
    const profileDir = join(home, 'profiles', 'desktop')
    const payload = join(home, 'payload')
    mkdirSync(payload, { recursive: true })
    const carrier = join(home, 'carrier', 'node_modules', 'vh-agent-plugins')
    mkdirSync(carrier, { recursive: true })
    writeFileSync(join(payload, 'manifest.json'), JSON.stringify({
      plugins: ['vh-agent-plugins'],
      packages: {},
    }))
    writeFileSync(join(payload, 'registry-plugins.json'), JSON.stringify({
      'dshmarket': '1.88.2',
      'openmotion-dsh': '0.2.1',
    }))
    writeFileSync(join(payload, 'optional-bundles.json'), '[]')
    const modules = join(payload, 'node_modules')
    cpSync(carrier, join(modules, 'vh-agent-plugins'), { recursive: true })
    writeFileSync(join(modules, 'vh-agent-plugins', 'package.json'), JSON.stringify({
      name: 'vh-agent-plugins',
      version: '0.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(modules, 'vh-agent-plugins', 'cordis.patch.yml'), [
      '- insert:',
      '    - id: vh-capabilities',
      "      name: '@deepseek-ai/dsh-host-vh-capabilities'",
      '    - id: ui-services',
      "      name: '@deepseek-ai/dsh-client-ui-services'",
      '',
    ].join('\n'))

    createPluginProfile(profileDir, true, [
      'vh-agent-plugins',
      '@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-plugin-market-bundle',
      '@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-forge-bundle',
      'dshmarket',
    ])
    stageVosPlugins(profileDir, payload)
    const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8')) as {
      dsh: { profile: { bundles: string[] } }
    }
    expect(manifest.dsh.profile.bundles).toEqual([
      '@deepseek-ai/dsh-base',
      '@deepseek-ai/dsh-web-app',
      'vh-agent-plugins',
      '@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-plugin-market-bundle',
      '@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-forge-bundle',
      'dshmarket',
      '@deepseek-ai/dsh-desktop-host',
    ])
    const installAnchor = fileURLToPath(new URL('../../cli/package.json', import.meta.url))
    const profile = loadProfileDirectory('dsh desktop', profileDir, installAnchor)
    const warnings: string[] = []
    const rows = composeEntries([
      ...profile.layers.map(layer => layer.patches),
      profile.patches,
    ], message => warnings.push(message))
    expect(rows.find(row => row.id === 'ui-services')).toMatchObject({
      name: '@deepseek-ai/dsh-client-ui-services',
    })
    expect(warnings).toEqual([])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
