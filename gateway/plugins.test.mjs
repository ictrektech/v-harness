import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import registryPlugins from './agent-plugins/registry-plugins.json' with { type: 'json' };
import optionalBundles from './agent-plugins/optional-bundles.json' with { type: 'json' };

// The lockfile refresh shells out to pnpm against the live registry; these
// tests cover the sync contract, not registry reachability.
process.env.VH_LOCKFILE_REFRESH = 'off';

/** Payload plugins the npm registry does not carry, mirroring gateway/plugins.mjs. */
const PAYLOAD_ONLY = new Set(['openmotion-dsh']);

/** The dependency set a profile may declare: registry plugins only. */
const declarablePlugins = Object.fromEntries(
  Object.entries(registryPlugins).filter(([name]) => !PAYLOAD_ONLY.has(name)),
);

const experimentalBundles = ['@deepseek-ai/dsh-experimental-voice-input-bundle', '@deepseek-ai/dsh-experimental-plugin-market-bundle', '@deepseek-ai/dsh-experimental-auto-review', '@deepseek-ai/dsh-experimental-forge-bundle'];
const defaultBundles = [...experimentalBundles, ...Object.keys(registryPlugins).filter(name => !optionalBundles.includes(name))];

/** Deployed browser plugins every image carries; the sync refuses a payload without them. */
const MANAGED = ['dsh-client-ui-settings-models', 'dsh-llm-pi-ai', 'dsh-api-session-controller', 'dsh-api-remotes'];

/**
 * Write a package directory with its manifest.
 * @param {string} dir - package directory.
 * @param {string} name - package name.
 * @param {string} version - package version.
 * @returns {Promise<void>}
 */
async function packageDir(dir, name, version) {
  await mkdir(join(dir, 'lib'), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name, version }));
  await writeFile(join(dir, 'lib', 'index.js'), '');
}

// Both payload roots are read when the module loads, so they are fixed first.
const plugins = await mkdtemp(join(tmpdir(), 'vh-plugins-'));
const agent = await mkdtemp(join(tmpdir(), 'vh-agent-plugins-'));
const installation = await mkdtemp(join(tmpdir(), 'vh-installation-'));
const stampsFile = join(await mkdtemp(join(tmpdir(), 'vh-plugin-stamps-')), 'plugin-stamps.json');
process.env.VH_PLUGIN_DIR = plugins;
process.env.VH_AGENT_PLUGIN_DIR = agent;
process.env.VH_DSH_MODULES_DIR = installation;
process.env.VH_PLUGIN_STAMPS_FILE = stampsFile;
for (const name of MANAGED) {
  await packageDir(join(plugins, name), name, '0.2.1-rc.2');
  await packageDir(join(installation, name), name, '0.2.1-rc.2');
}
await writeFile(join(agent, 'manifest.json'), JSON.stringify({
  plugins: [...Object.keys(registryPlugins), 'vh-agent-plugins'],
}));
for (const [name, version] of Object.entries(registryPlugins)) {
  await packageDir(join(agent, 'node_modules', name), name, version);
}
await writeFile(join(agent, 'node_modules', 'dsh-mnemon', 'package.json'), JSON.stringify({
  name: 'dsh-mnemon', version: registryPlugins['dsh-mnemon'],
  dependencies: { 'dsh-mnemon-source-runtime': '0.5.21' },
}));
await packageDir(join(agent, 'node_modules', 'dsh-mnemon-source-runtime'), 'dsh-mnemon-source-runtime', '0.5.21');
await packageDir(join(agent, 'node_modules', 'vh-agent-plugins'), 'vh-agent-plugins', '0.0.0');

const { refreshProfileLockfileInBackground, syncPlugins, writePluginStamps } = await import('./plugins.mjs');

// Module-level fixtures used to leak a fresh set of temp directories on every
// test run; the suite is run often enough that /tmp filled with them.
after(async () => {
  await Promise.all([plugins, agent, installation].map((dir) => rm(dir, { recursive: true, force: true })));
  await rm(join(stampsFile, '..'), { recursive: true, force: true });
});

/**
 * One tenant home.
 * @returns {Promise<{ home: string, linuxName: string, uid: number, profile: string }>} the tenant.
 */
async function tenant() {
  const home = await mkdtemp(join(tmpdir(), 'vh-tenant-'));
  return { home, linuxName: 'tenant', uid: 0, profile: join(home, '.dsh', 'profiles', 'web') };
}

test('a new profile declares the published payload plugins as dependencies', async () => {
  const user = await tenant();

  assert.equal(await syncPlugins(user), true);

  const manifest = JSON.parse(await readFile(join(user.profile, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.dependencies, declarablePlugins);
  assert.equal('openmotion-dsh' in manifest.dependencies, false);
  assert.ok(manifest.dsh.profile.bundles.includes('openmotion-dsh'));
  assert.ok(manifest.dsh.profile.bundles.includes('billion-context'));
  assert.deepEqual(manifest.dsh.profile.bundles, [
    '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'vh-agent-plugins', ...defaultBundles,
  ]);
  for (const name of Object.keys(registryPlugins)) {
    // Payload-only plugins ride the shared layer: a declared copy would make
    // every profile-scoped pnpm run fail at resolution.
    const expected = PAYLOAD_ONLY.has(name)
      ? join(user.home, '.dsh', 'profiles', 'node_modules', name)
      : join(user.profile, 'node_modules', name);
    assert.equal(existsSync(join(expected, 'package.json')), true, name);
  }
  assert.equal(existsSync(join(user.profile, 'node_modules', 'ds-bot')), false);
  assert.equal(existsSync(join(user.profile, 'node_modules', 'dsh-mnemon-source-runtime', 'package.json')), true);
  // The undeclared ones live in the shared layer, out of every profile install's reach.
  assert.equal(existsSync(join(user.home, '.dsh', 'profiles', 'node_modules', 'vh-agent-plugins')), true);
  assert.equal(existsSync(join(user.profile, 'node_modules', 'vh-agent-plugins')), false);
  await rm(user.home, { recursive: true, force: true });
});

test('an existing profile drops DS Bot and keeps other user plugins and Bot data', async (t) => {
  const user = await tenant();
  t.after(() => rm(user.home, { recursive: true, force: true }));
  const botDir = join(user.profile, 'node_modules', 'ds-bot');
  const sharedBotDir = join(user.profile, '..', 'node_modules', 'ds-bot');
  const botData = join(user.home, '.dsh', 'ds-bot-data.json');
  await packageDir(botDir, 'ds-bot', '0.3.6');
  await packageDir(sharedBotDir, 'ds-bot', '0.3.6');
  await writeFile(botData, '{}');
  await writeFile(join(user.profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web',
    private: true,
    dependencies: { 'dsh-pet': '0.4.4', 'ds-bot': '0.3.6' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'ds-bot', 'dsh-pet', 'billion-context', 'ds-bot'] } },
  }));

  assert.equal(await syncPlugins(user), true);
  const path = join(user.profile, 'package.json');
  const upgraded = await readFile(path, 'utf8');
  const manifest = JSON.parse(upgraded);
  assert.deepEqual(manifest.dependencies, { 'dsh-pet': '0.4.4', ...declarablePlugins });
  assert.deepEqual(manifest.dsh.profile.bundles, [
    '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-pet', 'billion-context', 'vh-agent-plugins', ...defaultBundles.filter(name => name !== 'billion-context'),
  ]);
  assert.equal(existsSync(botDir), false);
  assert.equal(existsSync(sharedBotDir), false);
  assert.equal(await readFile(botData, 'utf8'), '{}');
  assert.equal(await syncPlugins(user), true);
  assert.equal(await readFile(path, 'utf8'), upgraded);
});

test('an unchanged payload neither recopies packages nor rewrites the ledger', async () => {
  const user = await tenant();
  assert.equal(await syncPlugins(user), true);
  const modules = join(user.home, '.dsh', 'profiles', 'node_modules', '@deepseek-ai');
  const ledger = join(modules, '.vh-sync.json');
  const first = await readFile(ledger, 'utf8');
  const inodes = () => Promise.all(MANAGED.map(async (name) => (await stat(join(modules, name))).ino));
  const before = await inodes();

  assert.equal(await syncPlugins(user), true);

  assert.deepEqual(await inodes(), before, 'matching stamps skip the copy');
  assert.equal(await readFile(ledger, 'utf8'), first, 'the ledger is written once, not once per package');
  await rm(user.home, { recursive: true, force: true });
});

test('one stale package is refreshed without losing the other stamps', async () => {
  const user = await tenant();
  assert.equal(await syncPlugins(user), true);
  const modules = join(user.home, '.dsh', 'profiles', 'node_modules', '@deepseek-ai');
  const source = join(plugins, MANAGED[0], 'lib', 'index.js');
  await writeFile(source, 'updated');
  try {
    assert.equal(await syncPlugins(user), true);
    const stamps = JSON.parse(await readFile(join(modules, '.vh-sync.json'), 'utf8'));
    assert.equal(Object.keys(stamps).length, MANAGED.length, 'the ledger keeps every package');
    assert.equal(await readFile(join(modules, MANAGED[0], 'lib', 'index.js'), 'utf8'), 'updated');
  } finally {
    await writeFile(source, '');
    await rm(user.home, { recursive: true, force: true });
  }
});

test('a rebuild that only changes source mtimes does not recopy plugins', async () => {
  const user = await tenant();
  assert.equal(await syncPlugins(user), true);
  const modules = join(user.home, '.dsh', 'profiles', 'node_modules', '@deepseek-ai');
  const inodes = () => Promise.all(MANAGED.map(async (name) => (await stat(join(modules, name))).ino));
  const before = await inodes();
  const source = join(plugins, MANAGED[0], 'lib', 'index.js');
  const original = await stat(source);
  await utimes(source, new Date('2030-01-01T00:00:00Z'), new Date('2030-01-01T00:00:00Z'));
  try {
    assert.equal(await syncPlugins(user), true);
    assert.deepEqual(await inodes(), before, 'mtime alone is not a content change');
  } finally {
    await utimes(source, original.atime, original.mtime);
    await rm(user.home, { recursive: true, force: true });
  }
});

test('a stage that failed inside the sync is reported, not swallowed', async () => {
  const user = await tenant();
  const manifestPath = join(agent, 'manifest.json');
  const original = await readFile(manifestPath, 'utf8');
  try {
    const manifest = JSON.parse(original);
    // The payload lacks this package: the per-package copy loop only walks
    // packages that exist, so the missing name is the silent failure this flag
    // exists to surface.
    await writeFile(manifestPath, JSON.stringify({ plugins: [...manifest.plugins, 'vh-missing-plugin'] }));
    assert.equal(await syncPlugins(user), false);
  } finally {
    await writeFile(manifestPath, original);
    await rm(user.home, { recursive: true, force: true });
  }
});

test('a build-time stamp manifest is written and used instead of walking the payload', async () => {
  const report = await writePluginStamps({ pluginRoot: plugins, agentRoot: agent, out: stampsFile });
  for (const name of MANAGED) {
    assert.equal(typeof report.client[name], 'string', name);
  }
  assert.equal(typeof report.agent['vh-agent-plugins'], 'string');
  assert.equal(typeof report.agent['dshmarket'], 'string');
  const written = JSON.parse(await readFile(stampsFile, 'utf8'));
  assert.deepEqual(written, report);

  const user = await tenant();
  assert.equal(await syncPlugins(user), true);
  const layerStamps = JSON.parse(await readFile(join(user.home, '.dsh', 'profiles', 'node_modules', '@deepseek-ai', '.vh-sync.json'), 'utf8'));
  assert.equal(layerStamps[MANAGED[0]], report.client[MANAGED[0]], 'the layer ledger records the build-time stamp');
  const agentStamps = JSON.parse(await readFile(join(user.profile, '.vh-agent-sync.json'), 'utf8'));
  assert.equal(agentStamps['vh-agent-plugins'], report.agent['vh-agent-plugins'], 'the profile ledger records the build-time stamp');

  // With the manifest present the sync trusts it instead of re-walking the
  // payload: a source edit the image build did not stamp is not seen as stale.
  const source = join(agent, 'node_modules', 'vh-agent-plugins', 'lib', 'index.js');
  await writeFile(source, 'unrecorded');
  try {
    assert.equal(await syncPlugins(user), true);
    assert.equal(
      await readFile(join(user.home, '.dsh', 'profiles', 'node_modules', 'vh-agent-plugins', 'lib', 'index.js'), 'utf8'),
      '',
      'the recorded stamp decides, not a source walk',
    );
  } finally {
    await writeFile(source, '');
    await rm(user.home, { recursive: true, force: true });
  }
});

test('a manifest change marks the lockfile stale instead of running pnpm during the sync', async () => {
  const user = await tenant();
  process.env.VH_LOCKFILE_REFRESH = 'on';
  try {
    assert.equal(await syncPlugins(user), true);
    assert.equal(existsSync(join(user.profile, '.vh-lockfile-stale')), true, 'the refresh is pending');
    assert.equal(existsSync(join(user.profile, 'pnpm-lock.yaml')), false, 'pnpm did not run before the launch');
  } finally {
    process.env.VH_LOCKFILE_REFRESH = 'off';
    await rm(user.home, { recursive: true, force: true });
  }
});

test('the background refresh clears the marker and keeps it when pnpm fails', async () => {
  const bin = await mkdtemp(join(tmpdir(), 'vh-pnpm-bin-'));
  const originalPath = process.env.PATH;
  const user = await tenant();
  process.env.VH_LOCKFILE_REFRESH = 'on';
  try {
    assert.equal(await syncPlugins(user), true);
    const marker = join(user.profile, '.vh-lockfile-stale');
    assert.equal(existsSync(marker), true);
    await writeFile(join(bin, 'pnpm'), '#!/bin/sh\nprintf "lockfileVersion: 9\\n" > pnpm-lock.yaml\n', { mode: 0o755 });
    process.env.PATH = `${bin}:${originalPath}`;
    await refreshProfileLockfileInBackground(user);
    assert.equal(existsSync(marker), false, 'a successful refresh clears the marker');
    assert.equal(existsSync(join(user.profile, 'pnpm-lock.yaml')), true, 'pnpm ran in the profile directory');

    // A failed refresh leaves the marker so the next launch retries.
    await writeFile(marker, 'pending\n');
    await writeFile(join(bin, 'pnpm'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    await refreshProfileLockfileInBackground(user);
    assert.equal(existsSync(marker), true, 'a failed refresh keeps the marker');
  } finally {
    process.env.VH_LOCKFILE_REFRESH = 'off';
    process.env.PATH = originalPath;
    await rm(bin, { recursive: true, force: true });
    await rm(user.home, { recursive: true, force: true });
  }
});
