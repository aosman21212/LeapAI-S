// Run with node --test test/http.test.mjs. All sockets use the local loopback
// interface, and each test gets an isolated, disposable project directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
const host = '127.0.0.1';
const qa = 'https://qa.example.test';
const project = {
  id: 'qa-rollout',
  revision: 0,
  type: 'website',
  name: 'مراجعة الموقع',
  access: { endpoint: 'https://site.example.test', user: 'demo', password: '', notes: '' },
  cases: [
    {
      id: 'case-1',
      title: 'Languages',
      scenarios: [{ id: 'sc-1', title: 'Arabic', steps: 'اختر العربية', expected: 'تظهر القائمة بالعربية' }],
    },
  ],
  results: {},
  tester: '',
  submittedAt: '',
};

async function reservePort() {
  const socket = createServer();
  socket.listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

function send(port, path, headers = {}, data) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        port,
        path,
        headers,
        agent: false,
        method: data === undefined ? 'GET' : 'POST',
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: Buffer.concat(chunks),
            json: () => JSON.parse(Buffer.concat(chunks).toString()),
          }),
        );
      },
    );
    req.on('error', reject);
    req.setTimeout(4000, () => req.destroy(new Error('Local test request timed out')));
    req.end(data);
  });
}

async function start(t, company = false) {
  const directory = await mkdtemp(join(tmpdir(), 'leap-qa-http-'));
  const data = join(directory, 'private data');
  const port = await reservePort();
  const origin = company ? qa : 'http://' + host + ':' + port;
  const env = { ...process.env };
  delete env.MONGODB_URI;
  delete env.MONGOD_BIN;
  for (const key of Object.keys(env)) if (key.startsWith('LEAP_QA_')) delete env[key];
  Object.assign(env, { LEAP_QA_PORT: String(port), LEAP_QA_HOST: host, LEAP_QA_DATA_DIR: data, LEAP_QA_STORAGE: 'files' });
  if (company) Object.assign(env, { LEAP_QA_MODE: 'company', LEAP_QA_ORIGIN: origin, LEAP_QA_AUTH: 'off' });
  const browser = { host: new URL(origin).host, origin, 'sec-fetch-site': 'same-origin' };
  const get = (path, headers) => send(port, path, { ...browser, ...headers });
  const save = (headers = {}) =>
    send(
      port,
      '/api/projects',
      {
        ...browser,
        'content-type': 'application/json',
        'x-leap-qa': '1',
        ...headers,
      },
      JSON.stringify({ project }),
    );
  const health = () => send(port, '/healthz');
  let child, closed;
  async function stop() {
    if (!child) return;
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
    child = undefined;
  }
  t.after(async () => {
    await stop();
    await rm(directory, { recursive: true, force: true });
  });
  async function launch() {
    child = spawn(process.execPath, [server], {
      env,
      cwd: directory,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    closed = once(child, 'close');
    for (let n = 0; n < 150; n++) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      try {
        const result = await health();
        assert.equal(result.status, 200, 'Health check failed. ' + output);
        assert.equal(result.json().status, 'ok');
        return;
      } catch (error) {
        if (!['ECONNREFUSED', 'ECONNRESET'].includes(error.code)) throw error;
      }
      await delay(50);
    }
    assert.fail('Test service did not start. ' + output);
  }
  await launch();
  return {
    directory: data,
    get,
    save,
    restart: async () => {
      await stop();
      await launch();
    },
  };
}

test('Laptop mode serves both workspaces and all bundled assets offline', async (t) => {
  const { get } = await start(t);
  for (const page of ['/', '/developer', '/qa', '/dashboard']) {
    const res = await get(page);
    assert.equal(res.status, 200, page);
    assert.match(res.headers['content-type'], /^text\/html/);
    assert.match(res.data.toString(), /<title>LeapAI QA<\/title>/);
    assert.match(res.data.toString(), /src="\/app.js"/);
    assert.match(res.data.toString(), /href="\/app.css"/);
  }
  for (const [path, type] of [
    ['/app.js', 'javascript'],
    ['/app.css', 'text/css'],
    ['/mark.png', 'image/png'],
    ['/leapai.webp', 'image/webp'],
    ['/leapai-light.webp', 'image/webp'],
    ['/red-hat-display.woff2', 'font/woff2'],
    ['/instrument-sans.woff2', 'font/woff2'],
    ['/source-code-pro.woff2', 'font/woff2'],
    ['/noto-arabic.woff2', 'font/woff2'],
  ]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers['content-type'].includes(type), path);
    assert.ok(res.data.length > 0, path);
  }
});

test('Laptop mode keeps projects across restarts and serves only public files', async (t) => {
  const { directory, get, save, restart } = await start(t);
  assert.equal((await save({ origin: 'https://other.example.test' })).status, 403);
  assert.deepEqual((await get('/api/projects')).json(), []);
  const created = await save();
  assert.equal(created.status, 200);
  const [filename] = await readdir(join(directory, 'projects'));
  assert.ok(filename);
  await restart();
  const item = await get('/api/projects?id=' + project.id);
  assert.equal(item.status, 200);
  assert.deepEqual(item.json(), { ...project, ...created.json() });
  assert.match(item.headers['cache-control'], /no-store/);
  for (const path of ['/server.mjs', '/api.mjs', '/store.mjs', '/data/projects/' + filename]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('Company mode accepts its HTTPS origin through a local proxy and rejects mismatches', async (t) => {
  const { get, save } = await start(t, true);
  assert.equal((await get('/qa')).status, 200);
  assert.equal((await save({ origin: 'http://qa.example.test' })).status, 403);
  assert.equal((await save({ origin: 'https://other.example.test' })).status, 403);
  assert.equal((await get('/api/projects', { host: 'other.example.test' })).status, 403);
  assert.deepEqual((await get('/api/projects')).json(), []);
  assert.equal((await save()).status, 200);
  const list = (await get('/api/projects')).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, project.name);
  assert.equal('access' in list[0], false);
});

test('Only the company page requests a workspace without sample data', async (t) => {
  const local = await start(t);
  const remote = await start(t, true);
  const flag = /data-company="true"/;
  assert.doesNotMatch((await local.get('/qa')).data.toString(), flag);
  assert.match((await remote.get('/qa')).data.toString(), flag);
});
