import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  PAYLOAD_ONLY_PLUGINS,
  UNPUBLISHED_CLIENT_PACKAGES,
  VOS_EXTRA_HEAD,
  pruneVosPayload,
  registryStaging,
  verifyVosInstalledResources,
  verifyVosPayload,
  vosExtraBundles,
} from '../scripts/vos-resources-policy.mjs'

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url))
const agentPlugins = join(repositoryRoot, 'gateway', 'agent-plugins')
const registry = JSON.parse(readFileSync(join(agentPlugins, 'registry-plugins.json'), 'utf8')) as Record<string, string>
const optional = JSON.parse(readFileSync(join(agentPlugins, 'optional-bundles.json'), 'utf8')) as string[]

describe('VOS Desktop payload policy', () => {
  it('matches the Web tenant profile bundle order for the v-harness image', () => {
    // Web profile order: Web app template, then carrier, voice input, the
    // registry bundles, then every non-optional registry plugin.
    const webGateway = readFileSync(join(repositoryRoot, 'gateway', 'plugins.mjs'), 'utf8')
    for (const bundle of VOS_EXTRA_HEAD) expect(webGateway).toContain(`'${bundle}'`)
    expect(registry).toMatchObject({
      'dshmarket': '1.88.11',
      '@xmanrui/dsh-im': '5.14.1',
      'dsh-mcp-connector': '0.2.136',
      'dsh-media-desk': '2.7.2',
      'dsh-context': '0.100.0',
      'dsh-image-gen': '0.14.2',
      'dsh-mnemon': '1.0.8',
      '@michengai/dsh-skills-manager': '1.5.24',
      '@nanmicoder/dsh-agent-teams': '0.1.34',
      'billion-context': '0.1.219',
      'openmotion-dsh': '0.2.1',
    })
    expect(optional).toEqual(['@liustack/modsearch'])
    expect(vosExtraBundles(registry, optional)).toEqual([
      'vh-agent-plugins',
      '@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-plugin-market-bundle',
      '@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-forge-bundle',
      'dshmarket',
      '@xmanrui/dsh-im',
      'dsh-mcp-connector',
      'dsh-media-desk',
      'dsh-context',
      'dsh-image-gen',
      'dsh-mnemon',
      '@michengai/dsh-skills-manager',
      '@nanmicoder/dsh-agent-teams',
      'billion-context',
    ])
  })

  it('keeps payload-only plugins out of the declared dependency list', () => {
    expect(PAYLOAD_ONLY_PLUGINS.has('openmotion-dsh')).toBe(true)
    const staging = registryStaging(registry)
    const names = staging.declared.map(([name]) => name)
    expect(names).not.toContain('openmotion-dsh')
    expect(names).toContain('@liustack/modsearch')
    expect(staging.install.length).toBe(Object.keys(registry).length - 1)

    const root = mkdtempSync(join(tmpdir(), 'dsh-vos-registry-'))
    try {
      const modules = join(root, 'node_modules')
      const write = (name: string, version: string): void => {
        mkdirSync(join(modules, ...name.split('/')), { recursive: true })
        writeFileSync(join(modules, ...name.split('/'), 'package.json'), JSON.stringify({ name, version }))
      }
      write('dshmarket', '1.88.2')
      write('@liustack/modsearch', '5.10.17')
      expect(staging.versions(modules)).toEqual({ dshmarket: '1.88.2', '@liustack/modsearch': '5.10.17' })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('stages every unpublished client panel with its built files', () => {
    expect(UNPUBLISHED_CLIENT_PACKAGES).toEqual(['ui-voffice', 'ui-vos-container', 'ui-services', 'ui-mcphub', 'ui-vivibot'])
    for (const name of UNPUBLISHED_CLIENT_PACKAGES) {
      const manifest = JSON.parse(readFileSync(join(repositoryRoot, 'packages', 'client', name, 'package.json'), 'utf8')) as {
        dsh?: { client?: unknown }
        exports?: Record<string, unknown>
      }
      expect(manifest.dsh?.client).toBeDefined()
      expect(manifest.exports?.['./client']).toBeDefined()
    }
  })

  it('pins the registry install to the Desktop target platform rather than the build host', async () => {
    const { registryInstallArgs } = await import('../scripts/prepare-vos-resources.ts')
    const args = registryInstallArgs('/tmp/prefix', ['dshmarket@1.88.2'], 'https://registry.npmjs.org', 'win32', 'x64')
    expect(args).toEqual(expect.arrayContaining(['--os', 'win32', '--cpu', 'x64']))
    expect(args.at(-1)).toBe('dshmarket@1.88.2')
    expect(args.indexOf('--os')).toBeLessThan(args.indexOf('dshmarket@1.88.2'))
    expect(args.indexOf('--cpu')).toBeLessThan(args.indexOf('dshmarket@1.88.2'))
  })

  it('prunes non-runtime files and collapses duplicate nested packages', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-vos-prune-'))
    try {
      const payload = join(root, 'agent-plugins')
      const modules = join(payload, 'node_modules')
      const write = (path: string, text: string): void => {
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, text)
      }
      write(join(modules, 'zod', 'package.json'), JSON.stringify({ name: 'zod', version: '4.6.7' }))
      for (const plugin of ['@jimp/plugin-a', '@jimp/plugin-b']) {
        const nested = join(modules, ...plugin.split('/'), 'node_modules', 'zod')
        write(join(nested, 'package.json'), JSON.stringify({ name: 'zod', version: '3.25.76' }))
        write(join(nested, 'index.js'), 'module.exports = {}\n')
        write(join(nested, 'index.d.ts'), 'export {}\n')
        write(join(nested, 'index.js.map'), '{}\n')
        write(join(nested, 'README.md'), '# zod\n')
        write(join(nested, 'LICENSE'), 'MIT\n')
        write(join(nested, 'test', 'basic.test.js'), 'test\n')
        write(join(nested, 'src', 'index.ts'), 'export {}\n')
      }
      pruneVosPayload(payload)

      const hoisted = join(modules, '@jimp', 'node_modules', 'zod')
      expect(readFileSync(join(hoisted, 'package.json'), 'utf8')).toContain('3.25.76')
      expect(existsSync(join(hoisted, 'index.js'))).toBe(true)
      expect(existsSync(join(hoisted, 'LICENSE'))).toBe(true)
      expect(existsSync(join(hoisted, 'src', 'index.ts'))).toBe(true)
      expect(existsSync(join(hoisted, 'index.d.ts'))).toBe(false)
      expect(existsSync(join(hoisted, 'index.js.map'))).toBe(false)
      expect(existsSync(join(hoisted, 'README.md'))).toBe(false)
      expect(existsSync(join(hoisted, 'test'))).toBe(false)
      expect(existsSync(join(modules, '@jimp', 'plugin-a', 'node_modules', 'zod'))).toBe(false)
      expect(existsSync(join(modules, '@jimp', 'plugin-b', 'node_modules', 'zod'))).toBe(false)
      expect(readFileSync(join(modules, 'zod', 'package.json'), 'utf8')).toContain('4.6.7')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('verifies every package the staged payload declares before and after packaging', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-vos-verify-'))
    try {
      const payload = join(root, 'vos', 'agent-plugins')
      const writePackage = (name: string): void => {
        const directory = join(payload, 'node_modules', ...name.split('/'))
        mkdirSync(directory, { recursive: true })
        writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0' }))
      }
      const required = ['dshmarket', 'vh-agent-plugins', ...UNPUBLISHED_CLIENT_PACKAGES.map(name => `@deepseek-ai/dsh-client-${name}`)]
      for (const name of required) writePackage(name)
      writeFileSync(join(payload, 'manifest.json'), JSON.stringify({ plugins: ['dshmarket', 'vh-agent-plugins'] }))
      writeFileSync(join(payload, 'registry-plugins.json'), JSON.stringify({ dshmarket: '1.88.2' }))
      expect(verifyVosPayload(payload)).toEqual([])

      rmSync(join(payload, 'node_modules', 'dshmarket'), { recursive: true, force: true })
      expect(verifyVosPayload(payload)).toContainEqual(expect.stringContaining('missing payload package: dshmarket'))
      writePackage('dshmarket')
      rmSync(join(payload, 'node_modules'), { recursive: true, force: true })
      expect(verifyVosPayload(payload)).toContainEqual(expect.stringContaining('missing payload packages'))

      writePackage('dshmarket')
      for (const name of required.filter(entry => entry !== 'dshmarket')) writePackage(name)
      mkdirSync(join(root, 'vos', 'skills'), { recursive: true })
      for (const helper of ['.skill-guard.mjs', '.capability-socket.mjs']) {
        writeFileSync(join(root, 'vos', 'skills', helper), 'export {}\n')
      }
      for (const language of ['zh', 'en']) {
        mkdirSync(join(root, 'vos', 'api-docs'), { recursive: true })
        writeFileSync(join(root, 'vos', 'api-docs', `api-${language}.md`), '# API\n')
      }
      expect(verifyVosInstalledResources(root)).toEqual([])
      rmSync(join(root, 'vos', 'skills', '.capability-socket.mjs'))
      expect(verifyVosInstalledResources(root)).toEqual([expect.stringContaining('missing VOS skill helper')])
      rmSync(join(root, 'vos', 'skills'), { recursive: true, force: true })
      rmSync(join(root, 'vos', 'api-docs', 'api-en.md'))
      expect(verifyVosInstalledResources(root)).toEqual([
        expect.stringContaining('missing VOS skills'),
        expect.stringContaining('missing VOS skill helper: '),
        expect.stringContaining('missing VOS skill helper: '),
        expect.stringContaining('missing API documentation: '),
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
