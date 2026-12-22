import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { startAgentSkills } from '../apps/desktop/vos/vivi-vos-skills.mjs'

test('CitrusMail requires the private view header and serves the local mailbox', { timeout: 30000 }, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'mail-'))
  const child = fork(new URL('./openmail/runtime/service.mjs', import.meta.url), [], {
    cwd, env: { ...process.env, CITRUSMAIL_DESKTOP: '1', NUXT_APP_BASE_URL: '/', NODE_ENV: 'production' },
  })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
    await rm(cwd, { recursive: true, force: true })
  })
  const [{ origin, token }] = await once(child, 'message')
  assert.equal((await fetch(origin)).status, 403)
  const page = await fetch(origin, { headers: { 'x-vivi-key': token } })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<html/i)
  child.send({ id: 'probe', input: { agent: { action: 'help' } } })
  const [reply] = await once(child, 'message')
  assert.equal(reply.id, 'probe')
  assert.ok(reply.value)
})

test('the generated mail skill uses a separate credential and rejects browser requests', async t => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name !== 'electron') return next(name, context)
      const stub = 'export const app={once(){}}, BrowserWindow={}, WebContentsView={}, utilityProcess={}, shell={}, session={}'
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stub) }
    },
  })
  t.after(() => hooks.deregister())
  const { mailBridge } = await import('./openmail/bridge.mjs')
  const root = await mkdtemp(join(tmpdir(), 'agent-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const skills = await startAgentSkills({ root, mail: mailBridge(), hosts: async () => [] })
  t.after(() => skills.close())
  await skills.refresh()
  const guide = await readFile(join(skills.dir, 'openmail', 'SKILL.md'), 'utf8')
  const url = guide.match(/http:\/\/127\.0\.0\.1:\d+\/openmail/)[0]
  const config = await readFile(join(root, 'openmail.curl'), 'utf8')
  const authorization = config.match(/Bearer [a-f0-9]+/)[0]
  assert.ok(!guide.includes(authorization))
  assert.equal((await fetch(url)).status, 403)
  assert.equal((await fetch(url, { headers: { authorization, origin: 'https://example.org' } })).status, 403)
  assert.equal((await fetch(url, { headers: { authorization } })).status, 405)
  assert.equal((await fetch(url, { method: 'POST', headers: { authorization }, body: '{' })).status, 400)
})
