/**
 * The NAS grant resolver and the jail contract it feeds.
 *
 * v-harness is a pure receiver: every directory the platform projects is bound
 * for every tenant, read-write exactly as the platform mounted it. These tests
 * describe that contract — the full projection under stable names, writability
 * mirrored from the mount table, and drift when either changes.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { forgetNasScan, nasEnvironment, nasLaunchDrift, rememberNasLaunch, resolveNasRoots } from './nas.mjs';

/** @type {string[]} */
const created = [];

after(async () => {
  await Promise.all(created.map(path => rm(path, { recursive: true, force: true })));
});

/** Every test passes an explicit mount table, so writability never depends on the host. */
const RW_MOUNTS = new Map([['/', false]]);
const RO_MOUNTS = new Map([['/', true]]);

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

test('every projected directory is bound for every tenant', async () => {
  const root = await grantedTree([
    'spaceA/public',
    'spaceA/public/lost+found',
    'spaceA/.hidden',
    'spaceA/users/alice/data',
    'spaceA/users/bob/data',
    'spaceB/public',
  ]);
  const { publics, mine, gids } = await resolveNasRoots({ root });
  assert.deepEqual(publics.map(entry => entry.name), ['spaceA', 'spaceB']);
  assert.deepEqual(mine.map(entry => entry.name), ['spaceA-alice', 'spaceA-bob']);
  assert.deepEqual(mine.map(entry => entry.path), [
    join(root, 'spaceA/users/alice/data'),
    join(root, 'spaceA/users/bob/data'),
  ]);
  for (const entry of publics) assert.ok(entry.path.startsWith(`${root}/`));
  const gid = (await stat(join(root, 'spaceA/public'))).gid;
  assert.notEqual(gid, 0);
  assert.deepEqual(gids, [gid]);
});

test('a volume nickname replaces the UUID in binding names, and a mounted subdirectory names itself', async () => {
  const root = await grantedTree(['space/public/office', 'space/users/alice/data']);
  await mkdir(join(root, 'volumes'), { recursive: true });
  await symlink(join(root, 'space'), join(root, 'volumes', 'vos_workspace'));
  forgetNasScan();
  const office = join(root, 'space/public/office');
  const nas = await nasEnvironment({
    exposedRoot: root,
    jailHome: '/home/admin',
    mounts: new Map([['/', false], [office, false]]),
  });
  const lines = nas.env.VH_JAIL_NAS_BINDS.split('\n').sort();
  assert.deepEqual(lines, [
    `mine|vos_workspace-alice|rw|${join(root, 'space/users/alice/data')}`,
    `public|vos_workspace-office|rw|${office}`,
  ]);
});

test('a grant that resolves outside the granted root is dropped', async () => {
  const root = await grantedTree(['space']);
  const outside = await grantedTree(['shared']);
  await symlink(join(outside, 'shared'), join(root, 'space/public'));
  forgetNasScan();
  const { publics, mine } = await resolveNasRoots({ root });
  assert.deepEqual(publics, []);
  assert.deepEqual(mine, []);
  await rm(join(root, 'space/public'), { force: true });
});

test('the launch environment mirrors what the platform mounted', async () => {
  const root = await grantedTree(['space/public', 'space/users/alice/data']);
  const nas = await nasEnvironment({
    exposedRoot: root,
    jailHome: '/home/admin',
    mounts: RO_MOUNTS,
  });
  assert.equal(nas.env.VH_JAIL_NAS_ROOT, root);
  const lines = nas.env.VH_JAIL_NAS_BINDS.split('\n');
  assert.deepEqual(lines, [
    `public|space|ro|${join(root, 'space/public')}`,
    `mine|space-alice|ro|${join(root, 'space/users/alice/data')}`,
  ]);
  assert.equal(nas.env.VH_WRITABLE_ROOTS, undefined);
  assert.equal(nas.summary, 'dirs=2 writable=0');
});

test('a mount the platform made read-write binds read-write and joins the writable roots', async () => {
  const root = await grantedTree(['space/public', 'space/users/alice/data']);
  const nas = await nasEnvironment({
    exposedRoot: root,
    jailHome: '/home/admin',
    mounts: RW_MOUNTS,
  });
  const lines = nas.env.VH_JAIL_NAS_BINDS.split('\n');
  assert.deepEqual(lines, [
    `public|space|rw|${join(root, 'space/public')}`,
    `mine|space-alice|rw|${join(root, 'space/users/alice/data')}`,
  ]);
  assert.deepEqual(JSON.parse(nas.env.VH_WRITABLE_ROOTS), [
    '/home/admin/nas/public/space',
    '/home/admin/nas/mine/space-alice',
  ]);
  const gid = (await stat(join(root, 'space/public'))).gid;
  assert.equal(nas.env.VH_JAIL_NAS_GIDS, String(gid));
});

test('no granted root means no binding and no environment', async () => {
  const nas = await nasEnvironment({
    exposedRoot: join(tmpdir(), 'vh-nas-does-not-exist'),
    jailHome: '/home/admin',
  });
  assert.deepEqual(nas, { env: {}, summary: '', bindings: [] });
});

test('a grant added after the launch reports drift until a launch re-baselines it', async () => {
  const root = await grantedTree([]);
  const tenant = { subject: 's-drift', exposedRoot: root };
  // An instance launched before any grant existed carries an empty baseline.
  rememberNasLaunch(tenant.subject, []);
  assert.equal(await nasLaunchDrift({ ...tenant, mounts: RW_MOUNTS }), false);
  await mkdir(join(root, 'space/public'), { recursive: true });
  forgetNasScan();
  assert.equal(await nasLaunchDrift({ ...tenant, mounts: RW_MOUNTS }), true);
  // The restart's own launch re-baselines: no repeated restart for the same grant.
  const rebound = await nasEnvironment({ exposedRoot: root, jailHome: '/home/admin', mounts: RW_MOUNTS });
  rememberNasLaunch(tenant.subject, rebound.bindings);
  assert.equal(await nasLaunchDrift({ ...tenant, mounts: RW_MOUNTS }), false);
});

test('a mount flipped from read-write to read-only is drift, and an adopted tenant never drifts on first sight', async () => {
  const root = await grantedTree(['space/public']);
  const tenant = { subject: 's-adopted', exposedRoot: root };
  // No launch in this process: the current grant becomes the baseline.
  assert.equal(await nasLaunchDrift({ ...tenant, mounts: RW_MOUNTS }), false);
  assert.equal(await nasLaunchDrift({ ...tenant, mounts: RW_MOUNTS }), false);
  assert.equal(await nasLaunchDrift({ ...tenant, mounts: RO_MOUNTS }), true);
  forgetNasScan();
});

test('the jail joins the tenant to the collected share groups and binds sources under the root', async () => {
  const source = await readFile(new URL('../bin/vh-jail', import.meta.url), 'utf8');
  assert.match(source, /VH_JAIL_NAS_ROOT/u);
  assert.match(source, /VH_JAIL_NAS_BINDS/u);
  assert.match(source, /VH_JAIL_NAS_GIDS/u);
  // Group membership, not the mount, is what opens `2770 nobody:*` directories.
  assert.match(source, /nas%s:x:%s:%s/u);
  assert.match(source, /invalid NAS share gid/u);
  // The prefix check is what keeps a crafted binding line from mounting /etc.
  assert.match(source, /"\$nas_root_real"\/\*/u);
  assert.match(source, /mount -o remount,bind,ro "\$target"/u);
  // Targets of previous launches must not linger in the home.
  assert.match(source, /rm -rf "\$nas_parent\/public" "\$nas_parent\/mine"/u);
});
