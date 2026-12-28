import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

interface Host {
  readonly id: string
  readonly name: string
  readonly username: string
  readonly origin: string
  readonly password: string
  readonly pin: string
  readonly sshUser: string
  readonly sshPort: number
}

interface SkillOptions {
  root: string
  reimbursement: string
  hosts(): Promise<Host[]>
  hostForSession?(sessionId: string | undefined): Promise<Host | undefined>
  call(host: Host, route: string): Promise<{ data?: unknown }>
  approve(host: Host, id: string | null): Promise<boolean>
  approveRepair(host: Host, id: string | null, operation: string): Promise<boolean>
}

interface SkillsModule {
  readonly appSkillName: (appId?: string | null) => string
  readonly startAgentSkills: (options: SkillOptions) => Promise<{ dir: string; refresh(): Promise<void>; close(): void }>
}

interface SessionHostModule {
  readonly VosSessionHostUnavailableError: new (message: string) => Error
}

const skillsUrl = new URL('../vos/vivi-vos-skills.mjs', import.meta.url)
const sessionHostsUrl = new URL('../vos/vivi-vos-session-hosts.mjs', import.meta.url)
const { appSkillName, startAgentSkills } = await import(skillsUrl.href) as SkillsModule
const { VosSessionHostUnavailableError } = await import(sessionHostsUrl.href) as SessionHostModule

const hostA: Host = {
  id: 'host-a', name: 'Office', username: 'alice',
  origin: 'https://a.example.test:1180', password: 'cipher', pin: 'aa', sshUser: '', sshPort: 22,
}
const hostB: Host = {
  id: 'host-b', name: 'Lab', username: 'bob',
  origin: 'https://b.example.test:1180', password: 'cipher', pin: 'bb', sshUser: '', sshPort: 22,
}

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function sourceFor() {
  const source = mkdtempSync(join(tmpdir(), 'vos-skill-source-'))
  dirs.push(source)
  mkdirSync(join(source, 'reimbursement'), { recursive: true })
  writeFileSync(join(source, 'reimbursement', 'SKILL.md'), 'intro\n3. V-Office 技能可用时执行\nbody\n5. 交付完成后记录一次交付\noutro\n')
  return join(source, 'reimbursement')
}

describe('generated VOS skills', () => {
  it('names skills by application and routes each request to the Session host', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vos-skills-'))
    dirs.push(root)
    const calls: { host: string; route: string }[] = []
    const skills = await startAgentSkills({
      root,
      reimbursement: sourceFor(),
      hosts: async () => [hostA, hostB],
      hostForSession: async sessionId => sessionId === 'session-b' ? hostB : hostA,
      call: async (host, route) => {
        calls.push({ host: host.id, route })
        if (route.startsWith('/v1000/app/list')) {
          return {
            data: host.id === 'host-a'
              ? [{ app_id: 'com.ictrek.v-office', name: 'V-Office', state: 'installed' }]
              : [{ app_id: 'com.ictrek.v-lens', name: 'V-Lens', state: 'installed' }],
          }
        }
        if (route.startsWith('/v1000/app/status')) {
          return { data: { app_id: 'com.ictrek.v-office', state: 'installed', version: '1.0.0', last_error: '', workflow: {} } }
        }
        return { data: {} }
      },
      approve: async () => true,
      approveRepair: async () => true,
    })
    try {
      await skills.refresh()
      expect(appSkillName(null)).toBe('vivi-vos-host')
      expect(appSkillName('com.ictrek.v-office')).toBe('vivi-v-office')
      expect(readFileSync(join(root, 'skills', 'vivi-v-office', 'SKILL.md'), 'utf8')).toContain('vivi-vos-call.mjs')
      expect(readFileSync(join(root, 'skills', 'vivi-v-lens', 'SKILL.md'), 'utf8')).toContain('vivi-vos-call.mjs')
      expect(readFileSync(join(root, 'skills', 'vivi-vos-host', 'SKILL.md'), 'utf8')).toContain('vivi-vos-call.mjs')

      const config = JSON.parse(readFileSync(join(root, 'vivi-v-office.json'), 'utf8')) as { url: string; key: string }
      const response = await fetch(`${config.url}/status`, {
        headers: { authorization: `Bearer ${config.key}`, 'x-dsh-session-id': 'session-b' },
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ appId: 'com.ictrek.v-office', state: 'installed' })
      expect(calls.filter(call => call.route.startsWith('/v1000/app/status')).at(-1)?.host).toBe('host-b')

      const refused = await fetch(`${config.url}/status`, {
        headers: { authorization: `Bearer ${config.key}` },
      })
      expect(refused.status).toBe(200)
      expect(calls.filter(call => call.route.startsWith('/v1000/app/status')).at(-1)?.host).toBe('host-a')

      const missing = await fetch(`${config.url}/status`, { headers: { authorization: 'Bearer wrong' } })
      expect(missing.status).toBe(403)
    } finally {
      skills.close()
    }
  })

  it('reports an unavailable Session host selection', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vos-skills-'))
    dirs.push(root)
    const skills = await startAgentSkills({
      root,
      reimbursement: sourceFor(),
      hosts: async () => [hostA],
      hostForSession: async () => { throw new VosSessionHostUnavailableError('selected host removed') },
      call: async () => ({ data: [] }),
      approve: async () => true,
      approveRepair: async () => true,
    })
    try {
      await skills.refresh()
      const config = JSON.parse(readFileSync(join(root, 'vivi-vos-host.json'), 'utf8')) as { url: string; key: string }
      const response = await fetch(`${config.url}/status`, {
        headers: { authorization: `Bearer ${config.key}`, 'x-dsh-session-id': 'session-1' },
      })
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ error: 'vos_host_unavailable' })
    } finally {
      skills.close()
    }
  })
})
