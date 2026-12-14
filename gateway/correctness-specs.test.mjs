import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  MAX_SPEC_UPLOAD_BYTES,
  deleteSpecPack,
  deleteSpecUpload,
  isSafeSegment,
  isSafeUploadName,
  listSpecState,
  packsDir,
  saveSpecUpload,
  uploadsDir,
} from './correctness-specs.mjs';

const created = [];
after(async () => {
  for (const dir of created) await rm(dir, { recursive: true, force: true });
});

async function homeSandbox() {
  const dir = await mkdtemp(join(tmpdir(), 'vh-correctness-specs-'));
  created.push(dir);
  return dir;
}

test('accepts safe upload names and rejects path or hidden names', () => {
  assert.equal(isSafeUploadName('制度汇编.docx'), true);
  assert.equal(isSafeUploadName('report-template v2.md'), true);
  assert.equal(isSafeUploadName('NOTES.TXT'), true);
  for (const bad of ['', '.', '..', '.hidden.md', '../a.md', 'a/b.md', 'a\\b.md', 'a\u0000.md', 'x.', 'a.xlsx', 'a.pdf', '.docx']) {
    assert.equal(isSafeUploadName(bad), false, bad);
  }
  assert.equal(isSafeSegment('某银行'), true);
  assert.equal(isSafeSegment('gongwen'), true);
  for (const bad of ['', '.', '..', '.git', 'a/b', 'a\\b']) {
    assert.equal(isSafeSegment(bad), false, bad);
  }
});

test('stores, lists, overwrites and deletes uploads inside the tenant home', async () => {
  const home = await homeSandbox();
  assert.deepEqual(await listSpecState(home), { uploads: [], packs: [] });

  const saved = await saveSpecUpload(home, '制度汇编.md', Buffer.from('# 规范\n一、格式\n', 'utf8'));
  assert.deepEqual(saved, { name: '制度汇编.md', size: Buffer.byteLength('# 规范\n一、格式\n', 'utf8') });
  assert.equal(await readFile(join(uploadsDir(home), '制度汇编.md'), 'utf8'), '# 规范\n一、格式\n');

  await saveSpecUpload(home, '制度汇编.md', Buffer.from('更新版', 'utf8'));
  assert.equal(await readFile(join(uploadsDir(home), '制度汇编.md'), 'utf8'), '更新版');

  const state = await listSpecState(home);
  assert.equal(state.uploads.length, 1);
  assert.equal(state.uploads[0].name, '制度汇编.md');
  assert.equal(state.uploads[0].size, Buffer.byteLength('更新版', 'utf8'));
  assert.equal(typeof state.uploads[0].uploadedAt, 'number');

  assert.equal(await deleteSpecUpload(home, '制度汇编.md'), true);
  assert.equal(await deleteSpecUpload(home, '制度汇编.md'), false);
  assert.deepEqual((await listSpecState(home)).uploads, []);
});

test('rejects empty, oversized and invalid-name uploads', async () => {
  const home = await homeSandbox();
  await assert.rejects(() => saveSpecUpload(home, '../escape.md', Buffer.from('x')), /invalid upload name/);
  await assert.rejects(() => saveSpecUpload(home, 'ok.md', Buffer.alloc(0)), /empty/);
  await assert.rejects(
    () => saveSpecUpload(home, 'big.md', Buffer.alloc(MAX_SPEC_UPLOAD_BYTES + 1)),
    /size limit/,
  );
  await assert.rejects(() => deleteSpecUpload(home, '.hidden'), /invalid upload name/);
});

test('lists compiled packs with their versions and deletes them per unit', async () => {
  const home = await homeSandbox();
  await mkdir(join(packsDir(home), '某银行'), { recursive: true });
  await writeFile(
    join(packsDir(home), '某银行', 'gongwen.yaml'),
    'spec: 某银行-gongwen\nversion: 1.2.0\nscenes: {}\n',
    'utf8',
  );
  await writeFile(join(packsDir(home), '某银行', 'report.yaml'), 'spec: 某银行-report\n', 'utf8');
  await writeFile(join(packsDir(home), '某银行', 'notes.txt'), 'ignored', 'utf8');

  const state = await listSpecState(home);
  assert.deepEqual(state.packs, [
    { unit: '某银行', scene: 'gongwen', version: '1.2.0' },
    { unit: '某银行', scene: 'report', version: 'unknown' },
  ]);

  assert.equal(await deleteSpecPack(home, '某银行', 'gongwen'), true);
  assert.equal(await deleteSpecPack(home, '某银行', 'gongwen'), false);
  assert.ok(!(await listSpecState(home)).packs.some((pack) => pack.scene === 'gongwen'));
  assert.equal(await deleteSpecPack(home, '某银行', 'missing'), false);

  await deleteSpecPack(home, '某银行', 'report');
  await assert.rejects(() => deleteSpecPack(home, '../escape', 'gongwen'), /invalid pack name/);
});

test('ignores unsafe entries that were placed in the uploads directory', async () => {
  const home = await homeSandbox();
  await mkdir(uploadsDir(home), { recursive: true });
  await writeFile(join(uploadsDir(home), '.hidden'), 'x', 'utf8');
  await writeFile(join(uploadsDir(home), 'ok.md'), 'ok', 'utf8');
  const state = await listSpecState(home);
  assert.deepEqual(state.uploads.map((entry) => entry.name), ['ok.md']);
});
