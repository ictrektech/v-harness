import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  orderVosBundles,
  resolveVosAgentPluginsDir,
  stageVosPlugins,
  vosPayloadBundles,
} from '../src/vos-plugins.ts'

/** Writes one package manifest (and optional files) under a node_modules root. */
function writePackage(modules: string, name: string, manifest: Record<string, unknown>, files: Record<string, string> = {}): void {
  const dir = join(modules, ...name.split('/'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
  for (const [relative, content] of Object.entries(files)) {
    const path = join(dir, relative)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, content)
  }
}

let root: string
let payload: string
let profile: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dsh-vos-plugins-'))
  payload = join(root, 'payload')
  profile = join(root, 'home', 'profiles', 'desktop')
  mkdirSync(payload, { recursive: true })
  mkdirSync(profile, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function writePayload(): void {
  writeFileSync(join(payload, 'manifest.json'), JSON.stringify({
    plugins: ['dshmarket', '@xmanrui/dsh-im', 'openmotion-dsh'],
    packages: { dshmarket: '1.88.2', '@xmanrui/dsh-im': '5.14.1', openmotion: 'ignored' },
  }))
  writeFileSync(join(payload, 'registry-plugins.json'), JSON.stringify({
    dshmarket: '1.88.2',
    '@xmanrui/dsh-im': '5.14.1',
    '@liustack/modsearch': '5.10.17',
    'openmotion-dsh': '0.2.1',
  }))
  writeFileSync(join(payload, 'optional-bundles.json'), JSON.stringify(['@liustack/modsearch']))
  const modules = join(payload, 'node_modules')
  writePackage(modules, 'dshmarket', { name: 'dshmarket', version: '1.88.2' }, { 'index.js': 'export {}\n' })
  writePackage(modules, '@xmanrui/dsh-im', { name: '@xmanrui/dsh-im', version: '5.14.1' })
  writePackage(modules, '@liustack/modsearch', { name: '@liustack/modsearch', version: '5.10.17' })
  writePackage(modules, 'openmotion-dsh', { name: 'openmotion-dsh', version: '0.2.1' })
  writePackage(modules, 'vh-agent-plugins', { name: 'vh-agent-plugins', version: '0.0.0' })
  writePackage(modules, '@deepseek-ai/dsh-client-ui-voffice', { name: '@deepseek-ai/dsh-client-ui-voffice', version: '0.3.0-rc.1' })
  writePackage(modules, 'dsh-mnemon-ext', { name: 'dsh-mnemon-ext', version: '1.0.0' })
  mkdirSync(join(modules, '.bin'), { recursive: true })
  writeFileSync(join(modules, '.bin', 'tool'), '#!/bin/sh\n')
}

function writeProfileManifest(dependencies: Record<string, string>, bundles: string[]): void {
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    private: true,
    dependencies,
    dsh: { profile: { bundles } },
  }, undefined, 2))
}

describe('payload bundles', () => {
  it('lists the carrier, voice input, registry bundles, and non-optional registry plugins', () => {
    writePayload()
    expect(vosPayloadBundles(payload)).toEqual([
      'vh-agent-plugins',
      '@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-plugin-market-bundle',
      '@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-forge-bundle',
      'dshmarket',
      '@xmanrui/dsh-im',
    ])
    expect(vosPayloadBundles(undefined)).toEqual([])
    expect(vosPayloadBundles(root)).toEqual([])
  })

  it('inserts payload bundles after the Web bundles and keeps existing positions', () => {
    const web = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
    expect(orderVosBundles(
      [...web, '@deepseek-ai/dsh-desktop-host'],
      ['vh-agent-plugins', 'dshmarket', '@deepseek-ai/dsh-desktop-host'],
      web,
    )).toEqual([...web, 'vh-agent-plugins', 'dshmarket', '@deepseek-ai/dsh-desktop-host'])
    expect(orderVosBundles(
      ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dshmarket', '@deepseek-ai/dsh-desktop-host'],
      ['vh-agent-plugins', 'dshmarket'],
      web,
    )).toEqual(['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'vh-agent-plugins', 'dshmarket', '@deepseek-ai/dsh-desktop-host'])
  })

  it('resolves the payload directory from packaged resources or the staged development payload', () => {
    expect(resolveVosAgentPluginsDir({ packaged: true, resourcesPath: root, appPath: '' })).toBeUndefined()
    mkdirSync(join(root, 'vos', 'agent-plugins'), { recursive: true })
    writeFileSync(join(root, 'vos', 'agent-plugins', 'manifest.json'), '{}')
    expect(resolveVosAgentPluginsDir({ packaged: true, resourcesPath: root, appPath: '' })).toBe(join(root, 'vos', 'agent-plugins'))
    expect(resolveVosAgentPluginsDir({ packaged: false, resourcesPath: '', appPath: join(root, 'a', 'b') })).toBeUndefined()
    const staged = join(root, 'a', 'b', '.desktop-build', 'development', 'vos-resources', 'agent-plugins')
    mkdirSync(staged, { recursive: true })
    writeFileSync(join(staged, 'manifest.json'), '{}')
    expect(resolveVosAgentPluginsDir({ packaged: false, resourcesPath: '', appPath: join(root, 'a', 'b') })).toBe(staged)
  })
})

describe('stageVosPlugins', () => {
  it('stages registry plugins in the profile and unpublished packages in the shared layer', () => {
    writePayload()
    writeProfileManifest(
      { 'openmotion-dsh': '0.2.1', 'dshmarket': '1.0.0' },
      ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-desktop-host'],
    )
    mkdirSync(join(profile, 'node_modules', 'vh-agent-plugins'), { recursive: true })
    writeFileSync(join(profile, 'node_modules', 'vh-agent-plugins', 'package.json'), '{"name":"vh-agent-plugins"}')
    const shared = join(root, 'home', 'profiles', 'node_modules')
    const copied: string[] = []
    const changed = stageVosPlugins(profile, payload, (source, target) => {
      copied.push(source)
      cpSync(source, target, { recursive: true, dereference: true })
    })
    expect(changed).toBe(true)

    const profileModules = join(profile, 'node_modules')
    expect(existsSync(join(profileModules, 'dshmarket', 'package.json'))).toBe(true)
    expect(existsSync(join(profileModules, '@xmanrui', 'dsh-im', 'package.json'))).toBe(true)
    expect(existsSync(join(profileModules, '@liustack', 'modsearch', 'package.json'))).toBe(true)
    expect(existsSync(join(shared, '@liustack', 'modsearch', 'package.json'))).toBe(false)
    expect(existsSync(join(shared, 'openmotion-dsh', 'package.json'))).toBe(true)
    expect(existsSync(join(shared, 'vh-agent-plugins', 'package.json'))).toBe(true)
    expect(existsSync(join(shared, '@deepseek-ai', 'dsh-client-ui-voffice', 'package.json'))).toBe(true)
    expect(existsSync(join(shared, 'dsh-mnemon-ext', 'package.json'))).toBe(true)
    expect(existsSync(join(profileModules, '.bin'))).toBe(false)
    expect(existsSync(join(shared, '.bin'))).toBe(false)
    expect(existsSync(join(profileModules, 'vh-agent-plugins'))).toBe(false)
    expect(existsSync(join(profileModules, 'openmotion-dsh'))).toBe(false)
    // A profile-layer copy staged by an earlier revision is removed.
    expect(existsSync(join(profileModules, 'vh-agent-plugins'))).toBe(false)
    expect(copied.length).toBeGreaterThan(0)

    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    expect(manifest.dependencies).toEqual({ dshmarket: '1.88.2', '@xmanrui/dsh-im': '5.14.1' })
    expect(manifest.dsh.profile.bundles).toEqual([
      '@deepseek-ai/dsh-base',
      '@deepseek-ai/dsh-web-app',
      '@deepseek-ai/dsh-desktop-host',
      'vh-agent-plugins',
      '@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-plugin-market-bundle',
      '@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-forge-bundle',
      'dshmarket',
      '@xmanrui/dsh-im',
    ])
  })

  it('is a no-op when the payload and profile already agree', () => {
    writePayload()
    writeProfileManifest({}, ['@deepseek-ai/dsh-base'])
    expect(stageVosPlugins(profile, payload)).toBe(true)
    const copies = vi.fn()
    expect(stageVosPlugins(profile, payload, copies)).toBe(false)
    expect(copies).not.toHaveBeenCalled()
  })

  it('returns false when the payload has no manifest', () => {
    writePayload()
    writeFileSync(join(payload, 'manifest.json'), 'not json')
    expect(stageVosPlugins(profile, payload)).toBe(false)
  })

  it('fails loud when a payload that declares plugins has no package tree', () => {
    writePayload()
    rmSync(join(payload, 'node_modules'), { recursive: true, force: true })
    expect(() => stageVosPlugins(profile, payload)).toThrow(/missing its packages/u)
  })

  it('tolerates a payload without optional-bundles or a profile without a manifest', () => {
    writePayload()
    rmSync(join(payload, 'optional-bundles.json'))
    const changed = stageVosPlugins(profile, payload)
    expect(changed).toBe(true)
    expect(existsSync(join(profile, 'node_modules', '@liustack', 'modsearch', 'package.json'))).toBe(true)
    expect(existsSync(join(root, 'home', 'profiles', 'node_modules', 'openmotion-dsh', 'package.json'))).toBe(true)
    expect(existsSync(join(profile, 'package.json'))).toBe(false)
  })
})

describe('payload bundle default enablement is non-forcing', () => {
  it('offers payload bundles once and does not re-add a plugin disabled later', () => {
    writePayload()
    writeProfileManifest({}, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-desktop-host'])
    expect(stageVosPlugins(profile, payload)).toBe(true)
    let bundles = (JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dsh: { profile: { bundles: string[] } } }).dsh.profile.bundles
    expect(bundles).toContain('dshmarket')
    expect(bundles).toContain('@xmanrui/dsh-im')

    bundles = bundles.filter(name => name !== 'dshmarket')
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'dsh-profile-desktop', private: true,
      dependencies: { dshmarket: '1.88.2', '@xmanrui/dsh-im': '5.14.1' },
      dsh: { profile: { bundles } },
    }, undefined, 2))
    stageVosPlugins(profile, payload)
    const after = (JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dsh: { profile: { bundles: string[] } }; dependencies: Record<string, string> })
    expect(after.dsh.profile.bundles).not.toContain('dshmarket')
    expect(after.dsh.profile.bundles).toContain('@xmanrui/dsh-im')
    expect(after.dependencies.dshmarket).toBe('1.88.2')
  })
})
