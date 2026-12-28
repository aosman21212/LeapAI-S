import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../store.mjs';

const tool = fileURLToPath(new URL('../tools/backup.mjs', import.meta.url));
async function setup(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'leap test ')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const source = join(base, 'server data'),
    backup = join(base, 'backup'),
    target = join(base, 'restored');
  const db = createStore(source);
  const project = {
    id: 'project1',
    revision: 1,
    name: 'تجربة',
    type: 'other',
    access: { endpoint: 'Demo', user: '', password: 'SAMPLE_ONLY', notes: '' },
    cases: [
      {
        id: 'c1',
        title: 'Case',
        scenarios: [{ id: 's1', title: 'Scenario', steps: 'Start', expected: 'Hello' }],
      },
    ],
    results: {
      s1: {
        note: '',
        status: 'passed',
        files: [{ id: 'file1', url: '/api/files?id=file1', type: 'text/plain', name: 'sample.txt', size: 4 }],
      },
    },
    tester: 'Test',
    submittedAt: new Date().toISOString(),
  };
  await db.putFile('file1', new TextEncoder().encode('demo'), 'text/plain');
  await db.save(project.id, 0, JSON.stringify(project));
  function run(command, ok = true, where = backup, dir = command === 'restore' ? target : source) {
    const p = spawnSync(process.execPath, [tool, command, where], {
      encoding: 'utf8',
      cwd: base,
      env: { ...process.env, MONGODB_URI: undefined, LEAP_QA_DATA_DIR: dir, LEAP_QA_STORAGE: 'files' },
    });
    assert.doesNotMatch(p.stdout + p.stderr, /SAMPLE_ONLY/);
    assert.equal(p.status, ok ? 0 : 1, p.stdout + p.stderr);
    if (ok) assert.match(p.stdout, /Projects: 1 .* Evidence files: 1/);
  }
  return { run, base, source, backup, target, project };
}
test('backup verifies and restores into a pre-existing empty mount', async (t) => {
  const { run, target, project } = await setup(t);
  run('create');
  run('verify');
  mkdirSync(target);
  run('restore');
  const db = createStore(target);
  assert.deepEqual(JSON.parse(await db.get('project1')), project);
  assert.equal(await (await db.getFile('file1')).text(), 'demo');
  run('restore', false);
  run('create', false);
  run('verify');
});
test('refuses altered, incomplete or path-injecting manifests', async (t) => {
  const { run, backup, target } = await setup(t);
  run('create');
  const path = join(backup, 'manifest.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const original = manifest.files[0].path;
  manifest.files[0].path = '../outside';
  writeFileSync(path, JSON.stringify(manifest));
  run('verify', false);
  run('restore', false);
  assert.throws(() => readdirSync(target));
  manifest.files[0].path = original;
  writeFileSync(path, JSON.stringify(manifest));
  const f = join(backup, 'data', 'evidence', readdirSync(join(backup, 'data', 'evidence'))[0]);
  writeFileSync(f, 'text/plain\ntest');
  run('verify', false);
  run('restore', false);
  rmSync(f);
  run('verify', false);
});
test('refuses nested destinations and missing evidence', async (t) => {
  const { run, source } = await setup(t);
  run('create', false, join(source, 'backup'));
  rmSync(join(source, 'evidence', readdirSync(join(source, 'evidence'))[0]));
  run('create', false);
});
test('rejects linked directories', { skip: process.platform === 'win32' }, async (t) => {
  const { run, source, base, target } = await setup(t);
  run('create');
  symlinkSync(source, join(base, 'link'));
  run('create', false, join(base, 'link', 'copy'));
  symlinkSync(source, target);
  run('restore', false);
});
