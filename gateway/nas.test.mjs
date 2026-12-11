/**
 * The NAS grant resolver and the jail contract it feeds.
 *
 * These tests describe which granted directories a tenant is offered: the shared
 * directory of every space read-only, its own user directory alone, and nothing
 * that resolves outside the granted root.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { forgetNasScan, nasEnvironment, nasLaunchDrift, rememberNasLaunch, resolveNasRoots } from './nas.mjs';

/** @type {string[]} */
const created = [];

after(async () => {
  await Promise.all(created.map(path => rm(path, { recursive: true, force: true })));
});

/**
 * Build a granted tree from a list of directory paths.
 * @param {string[]} paths - directories to create below the new root.
 * @returns {Promise<string>} the root.
 */
async function grantedTree(paths) {
  const root = await mkdtemp(join(tmpdir(), 'vh-nas-'));
  created.push(root);
  for (const path of paths) await mkdir(join(root, path), { recursive: true });
  forgetNasScan();
  return root;
}

test('every space contributes its shared directory, and one user gets only its own', async () => {
  const root = await grantedTree([
    'spaceA/public',
    'spaceA/public/lost+found',
    'spaceA/.hidden',
    'spaceA/users/alice/data',
    'spaceA/users/bob/data',
    'spaceB/public',
  ]);
  const { publics, mine } = await resolveNasRoots({ root, username: 'alice' });
  assert.deepEqual(publics.map(entry => entry.name), ['spaceA', 'spaceB']);
  assert.deepEqual(mine.map(entry => entry.name), ['spaceA']);
  assert.equal(mine[0].path, join(root, 'spaceA/users/alice/data'));
  for (const entry of publics) assert.ok(entry.path.startsWith(`${root}/`));
});

test('another tenant is not offered a user directory that is not its own', async () => {
  const root = await grantedTree(['space/users/alice/data', 'space/users/bob/data']);
  const { mine, publics } = await resolveNasRoots({ root, username: 'carol' });
  assert.deepEqual(mine, []);
  assert.deepEqual(publics, []);
});

test('a single user directory is adopted when the username does not name it', async () => {
  const root = await grantedTree(['space/users/carol/data']);
  const { mine } = await resolveNasRoots({ root, username: 'dave' });
  assert.equal(mine.length, 1);
  assert.equal(mine[0].path, join(root, 'space/users/carol/data'));
});

test('a grant that resolves outside the granted root is dropped', async () => {
  const root = await grantedTree(['space']);
  const outside = await grantedTree(['shared']);
  await symlink(join(outside, 'shared'), join(root, 'space/public'));
  forgetNasScan();
  const { publics, mine } = await resolveNasRoots({ root, username: 'alice' });
  assert.deepEqual(publics, []);
  assert.deepEqual(mine, []);
  await rm(join(root, 'space/public'), { force: true });
});

test('the launch environment names read-only shared directories and writable own ones', async () => {
  const root = await grantedTree(['space/public', 'space/users/alice/data']);
  const nas = await nasEnvironment({
    exposedRoot: root,
    username: 'alice',
    uid: 20000,
    jailHome: '/home/alice',
    probeWritable: async () => true,
  });
  assert.equal(nas.env.VH_JAIL_NAS_ROOT, root);
  const lines = nas.env.VH_JAIL_NAS_BINDS.split('\n');
  assert.deepEqual(lines, [
    `public|space|ro|${join(root, 'space/public')}`,
    `mine|space|rw|${join(root, 'space/users/alice/data')}`,
  ]);
  assert.deepEqual(JSON.parse(nas.env.VH_WRITABLE_ROOTS), ['/home/alice/nas/mine/space']);
  assert.equal(nas.summary, 'public=1 mine=1 writable=1');
});

test('a volume the tenant cannot write keeps the directory read-only', async () => {
  const root = await grantedTree(['space/users/alice/data']);
  const nas = await nasEnvironment({
    exposedRoot: root,
    username: 'alice',
    uid: 20000,
    jailHome: '/home/alice',
    probeWritable: async () => false,
  });
  assert.equal(nas.env.VH_JAIL_NAS_BINDS, `mine|space|ro|${join(root, 'space/users/alice/data')}`);
  assert.equal(nas.env.VH_WRITABLE_ROOTS, undefined);
  assert.equal(nas.summary, 'public=0 mine=1 writable=0');
});

test('a deployment can open the shared directory for writing', async () => {
  const root = await grantedTree(['space/public']);
  const previous = process.env.VH_NAS_PUBLIC_WRITABLE;
  process.env.VH_NAS_PUBLIC_WRITABLE = '1';
  try {
    const nas = await nasEnvironment({
      exposedRoot: root,
      username: 'alice',
      uid: 20000,
      jailHome: '/home/alice',
      probeWritable: async () => true,
    });
    assert.match(nas.env.VH_JAIL_NAS_BINDS, /^public\|space\|rw\|/u);
  } finally {
    if (previous === undefined) delete process.env.VH_NAS_PUBLIC_WRITABLE;
    else process.env.VH_NAS_PUBLIC_WRITABLE = previous;
  }
});

test('no granted root means no binding and no environment', async () => {
  const nas = await nasEnvironment({
    exposedRoot: join(tmpdir(), 'vh-nas-does-not-exist'),
    username: 'alice',
    uid: 20000,
    jailHome: '/home/alice',
  });
  assert.deepEqual(nas, { env: {}, summary: '', bindings: [] });
});

test('the jail only binds sources under the granted root and re-mounts shared ones read-only', async () => {
  const source = await readFile(new URL('../bin/vh-jail', import.meta.url), 'utf8');
  assert.match(source, /VH_JAIL_NAS_ROOT/u);
  assert.match(source, /VH_JAIL_NAS_BINDS/u);
  // The prefix check is what keeps a crafted binding line from mounting /etc.
  assert.match(source, /"\$nas_root_real"\/\*/u);
  assert.match(source, /mount -o remount,bind,ro "\$target"/u);
});

test('a grant added after the launch reports drift until a launch re-baselines it', async () => {
  const root = await grantedTree([]);
  const tenant = { subject: 's-drift', username: 'alice', uid: 20000, exposedRoot: root };
  // An instance launched before any grant existed carries an empty baseline.
  rememberNasLaunch(tenant.subject, []);
  assert.equal(await nasLaunchDrift({ ...tenant, probeWritable: async () => false }), false);
  await mkdir(join(root, 'space/public'), { recursive: true });
  forgetNasScan();
  assert.equal(await nasLaunchDrift({ ...tenant, probeWritable: async () => false }), true);
  // The restart's own launch re-baselines: no repeated restart for the same grant.
  const rebound = await nasEnvironment({ exposedRoot: root, username: 'alice', uid: 20000, jailHome: '/home/alice', probeWritable: async () => false });
  rememberNasLaunch(tenant.subject, rebound.bindings);
  assert.equal(await nasLaunchDrift({ ...tenant, probeWritable: async () => false }), false);
});

test('a writability change alone is drift, and an adopted tenant never drifts on first sight', async () => {
  const root = await grantedTree(['space/users/alice/data']);
  const tenant = { subject: 's-adopted', username: 'alice', uid: 20000, exposedRoot: root };
  // No launch in this process: the current grant becomes the baseline.
  assert.equal(await nasLaunchDrift({ ...tenant, probeWritable: async () => false }), false);
  assert.equal(await nasLaunchDrift({ ...tenant, probeWritable: async () => false }), false);
  // The volume became writable: the running jail still binds read-only.
  assert.equal(await nasLaunchDrift({ ...tenant, probeWritable: async () => true }), true);
  forgetNasScan();
});
