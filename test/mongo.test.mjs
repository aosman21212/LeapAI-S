// Set MONGOD_BIN to a local mongod executable. This test never uses a configured database.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createStore } from '../store.mjs';

const host = '127.0.0.1';
const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
const backupTool = fileURLToPath(new URL('../tools/backup.mjs', import.meta.url));
const skip = !process.env.MONGOD_BIN && 'Set MONGOD_BIN to run against a disposable MongoDB server';

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

function launch(program, args, cwd, env, message) {
  const child = spawn(program, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let started = false;
  const capture = (chunk) => {
    const text = log + chunk;
    if (text.includes(message)) started = true;
    log = text.slice(-4000);
  };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.on('error', capture);
  const closed = new Promise((resolve) => child.once('close', resolve));
  return {
    async ready() {
      for (let n = 0; n < 400 && child.pid && child.exitCode === null; n++) {
        if (started) return;
        await pause(50);
      }
      assert.fail('Server failed to start. ' + log);
    },
    async stop() {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    },
  };
}

function isolatedEnv(dir) {
  const env = { ...process.env, LOCALAPPDATA: dir };
  for (const key of Object.keys(env)) if (/^(LEAP_QA_|MONGO)/i.test(key)) delete env[key];
  return env;
}

async function fixture(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'leap-qa-mongo-')));
  const env = isolatedEnv(dir);
  const data = join(dir, 'db');
  const port = await freePort();
  const uri = (name) => 'mongodb://' + host + ':' + port + '/' + name + '?directConnection=true';
  await mkdir(data);
  const mongo = launch(resolve(process.env.MONGOD_BIN), [
    '--bind_ip', host, '--port', String(port), '--dbpath', data, '--wiredTigerCacheSizeGB', '0.25',
  ], dir, env, 'Waiting for connections');
  let app;
  t.after(async () => {
    await app?.stop();
    await mongo.stop();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  await mongo.ready();
  const appPort = await freePort();
  async function startApp(url, origin, settings = {}) {
    app = launch(process.execPath, [server], dir, {
      ...env,
      MONGODB_URI: url,
      LEAP_QA_PORT: String(appPort),
      LEAP_QA_DATA_DIR: join(dir, 'unused'),
      ...settings,
    }, origin + '/qa');
    await app.ready();
    return app;
  }
  return { dir, env, uri, mongo, appPort, startApp };
}

function testProject() {
  return {
    id: 'qa-web', name: 'اختبار الويب', type: 'website', revision: 0,
    access: { endpoint: 'https://example.test', user: 'qa', password: 'test-password', notes: '' },
    cases: [{
      id: 'case', title: 'Language',
      scenarios: [{ id: 's1', title: 'Arabic', steps: 'اختبار', expected: 'العربية' }],
    }],
    tester: '', submittedAt: '', results: {},
  };
}

test('MongoDB HTTP API preserves submissions, concurrent revisions and binary evidence across restore', { skip }, async (t) => {
  const { dir, env, uri, mongo, appPort, startApp } = await fixture(t);
  const backup = join(dir, 'backup');
  const source = uri('leapai_qa_test');
  const target = uri('leapai_qa_restored');
  let app;
  const origin = 'http://' + host + ':' + appPort;
  const get = (path) => fetch(origin + path, { signal: AbortSignal.timeout(15000) });
  const post = (path, body, type = 'application/json') => fetch(origin + path, {
    method: 'POST', body,
    headers: { origin, 'x-leap-qa': '1', 'content-type': type },
    signal: AbortSignal.timeout(15000),
  });
  const save = (project, submit = false) => post('/api/projects', JSON.stringify({ project, submit }));
  async function json(response) {
    assert.equal(response.status, 200);
    return response.json();
  }
  async function start(url) {
    app = await startApp(url, origin);
    assert.equal((await json(await get('/healthz'))).status, 'ok');
  }
  function run(command, url, expected = 0) {
    const result = spawnSync(process.execPath, [backupTool, command, backup], {
      env: { ...env, MONGODB_URI: url, LEAP_QA_DATA_DIR: join(dir, 'unused') },
      cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 30000,
    });
    const log = result.stdout + result.stderr;
    assert.doesNotMatch(log, /test-password|mongodb:\/\//);
    assert.equal(result.status, expected, log);
  }

  await start(source);
  const project = testProject();
  const path = '/api/projects?id=' + project.id;
  assert.deepEqual(await json(await get('/api/projects')), []);
  assert.equal((await get(path)).status, 404);
  for (const revision of [1, 2]) {
    const attempts = [1, 2].map((n) => ({ ...project, name: 'اختبار ' + revision + '-' + n }));
    const responses = await Promise.all(attempts.map((p) => save(p)));
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    const winner = responses.findIndex((r) => r.ok);
    Object.assign(project, attempts[winner], await json(responses[winner]));
    assert.equal(project.revision, revision);
    assert.deepEqual(await json(await get(path)), project);
  }
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO8H9mQAAAAASUVORK5CYII=',
    'base64',
  );
  const uploaded = await json(await post('/api/files', bytes, 'image/png'));
  const unlinked = await json(await post('/api/files', 'orphan', 'text/plain'));
  const file = { ...uploaded, name: 'لقطة.png', type: 'image/png', size: bytes.length };
  project.results.s1 = { status: 'failed', note: '', files: [file] };
  for (const change of [{ type: 'image/jpeg' }, { size: bytes.length + 1 }]) {
    project.results.s1.files = [{ ...file, ...change }];
    assert.equal((await save(project)).status, 424);
  }
  project.results.s1.files = [file];
  project.tester = 'مختبر';
  Object.assign(project, await json(await save(project, true)));
  assert.ok(project.submittedAt);
  assert.equal(project.revision, 3);
  const [summary] = await json(await get('/api/projects'));
  assert.equal(summary.done, 1);
  assert.ok(!('access' in summary) && !('results' in summary));
  await app.stop();

  async function verifyPersisted() {
    assert.deepEqual(await json(await get(path)), project);
    assert.equal((await save({ ...project, submittedAt: '' })).status, 409);
    const evidence = await get(file.url);
    assert.equal(evidence.headers.get('content-type'), file.type);
    assert.deepEqual(Buffer.from(await evidence.arrayBuffer()), bytes);
    assert.equal(await (await get(unlinked.url)).text(), 'orphan');
  }
  await start(source);
  await verifyPersisted();
  await app.stop();
  run('create', source);
  run('verify', source);
  const files = createStore(join(backup, 'data'));
  assert.deepEqual(JSON.parse(await files.get(project.id)), project);
  assert.deepEqual(Buffer.from(await (await files.getFile(file.id)).arrayBuffer()), bytes);
  run('restore', target);
  run('restore', target, 1);
  // Verify real BSON records in the requested database, independently of the API and backup tools.
  const { default: driver } = await import('../mongo-driver.cjs');
  const client = new driver.MongoClient(target, { serverSelectionTimeoutMS: 3000 });
  try {
    const db = client.db();
    const doc = await db.collection('projects').findOne({ _id: project.id });
    assert.deepEqual(doc.project, project);
    const binary = await db.collection('evidence').findOne({ type: file.type });
    assert.deepEqual(Buffer.from(binary.bytes.value()), bytes);
  } finally {
    await client.close();
  }
  await start(target);
  await verifyPersisted();
  await mongo.stop();
  assert.equal((await get('/healthz')).status, 503);
});

const company = { LEAP_QA_MODE: 'company', LEAP_QA_AUTH: 'off', LEAP_QA_ORIGIN: 'https://qa.internal.example.test' };

test('Company API starts empty and persists projects in the configured MongoDB database', { skip }, async (t) => {
  const { appPort, startApp, uri } = await fixture(t);
  const origin = company.LEAP_QA_ORIGIN;
  const url = uri('leapai_qa_company');
  // Simulate an HTTPS reverse proxy on the local machine, including the original Host header.
  function proxy(path, project) {
    return new Promise((resolve, reject) => {
      const req = request({
        hostname: host, port: appPort, path, agent: false,
        method: project ? 'POST' : 'GET',
        headers: {
          host: new URL(origin).host, origin, 'sec-fetch-site': 'same-origin',
          'content-type': 'application/json', 'x-leap-qa': '1',
        },
        signal: AbortSignal.timeout(10000),
      }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { body += chunk; });
        response.on('error', reject);
        response.on('end', () => {
          if (response.statusCode !== 200) reject(Error(path + ' returned ' + response.statusCode));
          else resolve(body);
        });
      });
      req.on('error', reject);
      req.end(project && JSON.stringify({ project }));
    });
  }
  const app = await startApp(url, origin, company);
  assert.match(await proxy('/qa'), /data-company="true"/);
  assert.deepEqual(JSON.parse(await proxy('/api/projects')), []);
  const project = testProject();
  Object.assign(project, JSON.parse(await proxy('/api/projects', project)));
  assert.equal(project.revision, 1);
  await app.stop();
  await startApp(url, origin, company);
  assert.deepEqual(JSON.parse(await proxy('/api/projects?id=' + project.id)), project);
  const { default: driver } = await import('../mongo-driver.cjs');
  const client = new driver.MongoClient(url, { serverSelectionTimeoutMS: 3000 });
  try {
    const records = await client.db('leapai_qa_company').collection('projects').find().toArray();
    assert.deepEqual(records.map((doc) => doc.project), [project]);
  } finally {
    await client.close();
  }
});

test('Company API refuses to start without a MongoDB URI, even with a writable data path', async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'leap-qa-config-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const result = spawnSync(process.execPath, [server], {
    env: {
      ...isolatedEnv(dir), ...company, LEAP_QA_PORT: String(await freePort()), LEAP_QA_DATA_DIR: dir,
    },
    cwd: dir, windowsHide: true, timeout: 5000, encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MONGODB_URI/);
  assert.doesNotMatch(result.stdout, /Legacy files|QA Tester/);
});
