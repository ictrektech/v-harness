import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  applySetupToProfile,
  DSH_MARKET_BUNDLE,
  mergeProfilePatchOverrides,
  OFFICIAL_MARKET_BUNDLE,
  readProfileSetupSnapshot,
  setupBundleSelection,
} from '../src/setup-profile.ts'
import { DEFAULT_SETUP_MARKET_INDEX_URL, type SetupWizardSelection } from '../src/setup-wizard-api.ts'

let root: string | undefined
afterEach(() => {
  if (root !== undefined) rmSync(root, { recursive: true, force: true })
  root = undefined
})

const baseSelection: SetupWizardSelection = {
  appIcon: 'default',
  marketEnabled: true,
  market: 'dsh-market',
  customIndexEnabled: false,
  customIndexUrl: DEFAULT_SETUP_MARKET_INDEX_URL,
  payloadPlugins: { dshmarket: true, 'dsh-im': true },
  remoteControl: true,
  computerUse: true,
  browserAccess: false,
  networkExposure: 'loopback',
}

function makeProfile(bundles: string[]): string {
  root = mkdtempSync(join(tmpdir(), 'dsh-setup-profile-'))
  const profile = join(root, 'profile')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    private: true,
    dependencies: { dshmarket: '1.88.2' },
    dsh: { profile: { bundles } },
  }, undefined, 2))
  writeFileSync(join(profile, 'cordis.patch.yml'), [
    '- id: system-prompt',
    '  config:',
    '    personaSuffix: !!js "process.env.VH_USER_LOCALE"',
    '- id: ui-cua',
    '  config:',
    '    enabled: false',
    '    blockPreview: true',
    '',
  ].join('\n'))
  return profile
}

describe('setup profile bundle selection', () => {
  it('enables only chosen markets and payload plugins while preserving core and non-managed bundles', () => {
    const current = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', OFFICIAL_MARKET_BUNDLE, 'dshmarket', 'dsh-im', 'user-installed-plugin', '@deepseek-ai/dsh-desktop-host']
    const next = setupBundleSelection(current, {
      marketEnabled: true,
      market: 'official',
      customIndexEnabled: false,
      payloadPlugins: { 'dsh-im': false },
    }, ['dshmarket', 'dsh-im'], true)
    expect(next).toContain(OFFICIAL_MARKET_BUNDLE)
    expect(next).not.toContain(DSH_MARKET_BUNDLE)
    expect(next).not.toContain('dsh-im')
    expect(next).toContain('user-installed-plugin')
    expect(next).toContain('@deepseek-ai/dsh-desktop-host')
    expect(next.indexOf(OFFICIAL_MARKET_BUNDLE)).toBeGreaterThan(next.indexOf('@deepseek-ai/dsh-web-app'))
    expect(next.indexOf(OFFICIAL_MARKET_BUNDLE)).toBeLessThan(next.indexOf('@deepseek-ai/dsh-desktop-host'))
  })

  it('keeps official custom-index bundle when custom index is enabled while market is disabled', () => {
    const next = setupBundleSelection(['@deepseek-ai/dsh-base'], {
      marketEnabled: false,
      market: 'official',
      customIndexEnabled: true,
      payloadPlugins: {},
    }, [], false)
    expect(next).toContain(OFFICIAL_MARKET_BUNDLE)
  })
})

describe('mergeProfilePatchOverrides', () => {
  it('merges config keys, preserves !!js tags and comments, and sets disabled flags', () => {
    const before = [
      '# header comment',
      '- id: system-prompt',
      '  config:',
      '    suffix: !!js "process.env.VH_USER_LOCALE"',
      '- id: ui-cua',
      '  name: "@deepseek-ai/dsh-cua"',
      '  config:',
      '    enabled: false',
      '    blockPreview: true',
      '',
    ].join('\n')
    const after = mergeProfilePatchOverrides(before, [
      { id: 'ui-cua', name: '@deepseek-ai/dsh-cua', config: { enabled: true } },
      { id: 'remote-connection', name: '@deepseek-ai/dsh-client-remote-connection', disabled: true },
      { id: 'ui-cua', name: '@deepseek-ai/dsh-cua', disabled: false },
    ])
    expect(after).toContain('# header comment')
    expect(after).toContain('!!js "process.env.VH_USER_LOCALE"')
    expect(after).not.toContain('__jsExpr')
    expect(after).toContain('blockPreview: true')
    expect(after).toContain('enabled: true')
    expect(after).toContain('remote-connection')
    expect(after).toContain('disabled: true')
  })
})

describe('applySetupToProfile and snapshot', () => {
  it('writes bundles and patch and reads back consistent snapshot', async () => {
    const profile = makeProfile(['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dshmarket', 'dsh-im', '@deepseek-ai/dsh-desktop-host'])
    expect(readFileSync(join(profile, 'package.json'), 'utf8')).toContain('dshmarket')
    const payloadDir = join(root!, 'payload')
    mkdirSync(payloadDir, { recursive: true })
    writeFileSync(join(payloadDir, 'manifest.json'), JSON.stringify({ plugins: ['dshmarket'], packages: { dshmarket: '1.0.0' } }))
    writeFileSync(join(payloadDir, 'registry-plugins.json'), JSON.stringify({ dshmarket: '1.0.0', 'dsh-im': '1.0.0', 'openmotion-dsh': '1.0.0' }))

    await applySetupToProfile(profile, {
      ...baseSelection,
      market: 'official',
      customIndexEnabled: true,
      customIndexUrl: 'https://example.com/custom.json',
      payloadPlugins: { dshmarket: false, 'dsh-im': true },
      remoteControl: false,
      computerUse: false,
      browserAccess: true,
      networkExposure: 'lan',
    }, { payloadDir, defaultIndexUrl: DEFAULT_SETUP_MARKET_INDEX_URL, lanAddresses: ['192.168.1.20'] })

    const patchText = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
    expect(patchText).toContain('!!js "process.env.VH_USER_LOCALE"')
    expect(patchText).toContain('https://example.com/custom.json')
    expect(patchText).toContain('192.168.1.20')

    const snap = readProfileSetupSnapshot(profile, payloadDir, DEFAULT_SETUP_MARKET_INDEX_URL)
    expect(snap.bundles).toContain(OFFICIAL_MARKET_BUNDLE)
    expect(snap.bundles).not.toContain('dshmarket')
    expect(snap.bundles).toContain('dsh-im')
    expect(snap.payloadPlugins).toEqual({ dshmarket: false, 'dsh-im': true })
    expect(snap.computerUse).toBe(false)
    expect(snap.remoteControl).toBe(false)
    expect(snap.customIndexUrl).toBe('https://example.com/custom.json')
  })
})
