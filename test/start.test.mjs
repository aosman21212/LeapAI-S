// The container entry point must show why the server could not start, without showing private values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const start = fileURLToPath(new URL('../start.mjs', import.meta.url));

async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function launch(t, settings) {
  const port = await freePort();
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (/^(LEAP_QA_|MONGO|REDIS_|SMTP_|MAIL_|GOOGLE_|GITHUB_)/.test(key)) delete env[key];
  Object.assign(env, {
    LEAP_QA_MODE: 'company',
    LEAP_QA_PORT: String(port),
    LEAP_QA_ORIGIN: 'https://localhost:8443',
    LEAP_QA_SUPERADMINS: 'owner@example.test',
    SMTP_URL: 'smtp://127.0.0.1:1',
    MAIL_FROM: 'qa@example.test',
    ...settings,
  });
  const child = spawn(process.execPath, [start], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const closed = once(child, 'close');
  t.after(async () => {
    child.kill();
    await closed;
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const get = (path) => fetch('http://127.0.0.1:' + port + path);
  for (let i = 0; i < 100; i++) {
    const res = await get('/qa').catch(() => null);
    if (res) return { status: res.status, html: await res.text(), get, log: () => output };
    await delay(150);
  }
  throw Error('No answer: ' + output);
}

test('shows the setting to fix on a local address', async (t) => {
  const app = await launch(t, { LEAP_QA_SUPERADMINS: 'not-an-email' });
  assert.equal(app.status, 503);
  assert.match(app.html, /LEAP_QA_SUPERADMINS=you@example\.com/);
  assert.match(app.html, /docker compose up -d --build/);
  assert.doesNotMatch(app.html, /not-an-email/);
  assert.equal((await app.get('/healthz')).status, 503);
  assert.match(app.log(), /Startup failed: Set LEAP_QA_SUPERADMINS/);
});

test('keeps a database password out of the page and the log', async (t) => {
  const app = await launch(t, { MONGODB_URI: 'mongodb://owner:private-pass@127.0.0.1:1/leapai_qa' });
  assert.match(app.html, /cannot connect to MongoDB/);
  assert.doesNotMatch(app.html + app.log(), /private-pass/);
});

test('gives no details on a real address', async (t) => {
  const app = await launch(t, { LEAP_QA_ORIGIN: 'https://qa.example.test', LEAP_QA_SUPERADMINS: '' });
  assert.equal(app.status, 503);
  assert.match(app.html, /could not start/);
  assert.doesNotMatch(app.html, /LEAP_QA_|SUPERADMIN|\.env/);
});

test('the container gets every setting in the env templates', () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const compose = read('compose.yaml') + read('compose.override.yaml');
  // The Dockerfile fixes these two. Compose itself reads COMPOSE_PROFILES.
  const elsewhere = ['LEAP_QA_MODE', 'LEAP_QA_STORAGE', 'COMPOSE_PROFILES'];
  for (const template of ['.env.example', 'deploy/company.env.example'])
    for (const [, name] of read(template).matchAll(/^([A-Z_]+)=/gm))
      if (!elsewhere.includes(name)) assert.ok(compose.includes('${' + name + ':'), name + ' in ' + template);
});
