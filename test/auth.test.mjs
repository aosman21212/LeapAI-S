// Set TEST_MONGODB_URI to a disposable MongoDB server without a database name in the path.
// Each run uses its own randomly named database and removes it afterward.
// The Redis test also needs TEST_REDIS_URL, a disposable Redis server.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http, { request } from 'node:http';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { authSettings, createAuth } from '../auth.mjs';
import driver from '../mongo-driver.cjs';
import { redisLogins } from '../login-store.mjs';
import { createMongoStore } from '../mongo-store.mjs';
import { oauthSettings } from '../oauth.mjs';
import redisDriver from '../redis-driver.cjs';

const base = process.env.TEST_MONGODB_URI;
const skip = !base && 'Set TEST_MONGODB_URI to run against a disposable MongoDB server';
const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
const host = '127.0.0.1';
const origin = 'https://qa.example.test';
const boss = 'boss@outside.test';
const password = 'correct horse battery';

async function listen(socket) {
  socket.listen(0, host);
  await once(socket, 'listening');
  return socket.address().port;
}
function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(LEAP_QA_|MONGO|REDIS_|SMTP_|MAIL_)/i.test(key)) delete env[key];
  return env;
}
// Accepts every message and keeps its text.
function mailbox() {
  const mails = [];
  const socket = createServer((client) => {
    let body = null;
    let pending = '';
    client.on('error', () => {});
    client.write('220 test\r\n');
    client.on('data', (chunk) => {
      pending += chunk;
      const lines = pending.split('\r\n');
      pending = lines.pop();
      for (const line of lines) {
        if (body) {
          if (line === '.') {
            mails.push(body.join('\n'));
            body = null;
            client.write('250 ok\r\n');
          } else body.push(line);
        } else if (/^DATA/i.test(line)) {
          body = [];
          client.write('354 go\r\n');
        } else client.write(/^QUIT/i.test(line) ? '221 bye\r\n' : '250 ok\r\n');
      }
    });
  });
  return { mails, socket };
}

async function start(t, extra) {
  // Signing up without a code is allowed only on localhost.
  const site = extra?.LEAP_QA_SIGNUP_CODE === 'off' ? 'https://localhost' : origin;
  const { mails, socket } = mailbox();
  const smtp = await listen(socket);
  const spare = createServer();
  const port = await listen(spare);
  await new Promise((done) => spare.close(done));
  const url = new URL(base);
  url.pathname = '/leapqa_test_' + randomUUID().slice(0, 8);
  const client = new driver.MongoClient(url.href);
  const db = client.db();
  const child = spawn(process.execPath, [server], {
    env: {
      ...cleanEnv(),
      LEAP_QA_MODE: 'company',
      LEAP_QA_ORIGIN: site,
      LEAP_QA_PORT: String(port),
      MONGODB_URI: url.href,
      LEAP_QA_SUPERADMINS: boss,
      LEAP_QA_EMAIL_DOMAINS: 'company.test',
      SMTP_URL: 'smtp://' + host + ':' + smtp,
      MAIL_FROM: 'LeapAI QA <qa@company.test>',
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (log += chunk));
  const closed = once(child, 'close');
  t.after(async () => {
    child.kill();
    await closed;
    socket.close();
    await db.dropDatabase();
    await client.close();
  });
  for (let n = 0; n < 200 && !log.includes('/qa'); n++) await pause(50);
  assert.match(log, /\/qa/, log);

  function send(path, { body, cookie, headers } = {}) {
    return new Promise((resolve, reject) => {
      // Say which request failed. A connection can also break while the answer is being read.
      const fail = (error) => reject(Object.assign(Error(error.message + ' at ' + path), { code: error.code }));
      const req = request(
        {
          host,
          port,
          path,
          agent: false,
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            host: new URL(site).host,
            origin: site,
            'content-type': 'application/json',
            'x-leap-qa': '1',
            ...(cookie && { cookie }),
            ...headers,
          },
        },
        (res) => {
          let text = '';
          res.on('error', fail);
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              cookie: res.headers['set-cookie']?.[0],
              text,
              data: /json/.test(res.headers['content-type']) ? JSON.parse(text) : null,
            }),
          );
        },
      );
      req.on('error', fail);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  // Skips the one-minute wait by ageing the stored codes.
  async function age() {
    for (const doc of await db.collection('loginCodes').find().toArray()) {
      await db.collection('loginCodes').deleteOne({ _id: doc._id });
      await db.collection('loginCodes').insertOne({ ...doc, _id: doc._id + randomUUID() });
    }
  }
  async function ask(purpose, body) {
    const count = mails.length;
    const res = await send('/api/auth/' + purpose, { body: { password, ...body } });
    assert.equal(res.status, 200, res.text);
    // Reset answers before its email is sent.
    for (let n = 0; n < 100 && mails.length === count; n++) await pause(20);
    return { challenge: res.data.challenge, code: /code: (\d{6})/.exec(mails.at(-1))[1] };
  }
  async function finish(body) {
    const res = await send('/api/auth/verify', { body });
    assert.equal(res.status, 200, res.text);
    return { ...res.data, cookie: res.cookie.split(';')[0] };
  }
  const join = async (email, extra) => finish(await ask('signup', { email, ...extra }));
  return { db, mails, send, age, ask, finish, join };
}

const project = () => ({
  id: 'site',
  revision: 0,
  name: 'Site',
  type: 'website',
  access: { endpoint: 'https://site.example.test', user: 'demo', password: 'secret', notes: '' },
  cases: [{ id: 'c1', title: 'Pages', scenarios: [{ id: 's1', title: 'Home', steps: '', expected: 'Loads' }] }],
  results: {},
  tester: '',
  submittedAt: '',
});

test('Company mode does not start without sign-in settings', () => {
  const result = spawnSync(process.execPath, [server], {
    env: { ...cleanEnv(), LEAP_QA_MODE: 'company', LEAP_QA_ORIGIN: origin, MONGODB_URI: 'mongodb://127.0.0.1:1/x' },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /LEAP_QA_SUPERADMINS/);
});

test('Sign-up without a code is refused outside localhost', () => {
  const result = spawnSync(process.execPath, [server], {
    env: {
      ...cleanEnv(),
      LEAP_QA_MODE: 'company',
      LEAP_QA_ORIGIN: origin,
      LEAP_QA_SUPERADMINS: boss,
      LEAP_QA_SIGNUP_CODE: 'off',
      MONGODB_URI: 'mongodb://127.0.0.1:1/x',
    },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /localhost origin/);
});

test('Sign-up needs an allowed email and a single-use code', { skip }, async (t) => {
  const { db, mails, send, age, ask, join } = await start(t);
  for (const path of ['/api/projects', '/api/projects?id=site', '/api/files?id=x', '/api/users', '/api/auth/me'])
    assert.equal((await send(path)).status, 401, path);
  assert.equal((await send('/api/projects', { body: { project: project() } })).status, 401);
  assert.match((await send('/qa')).text, /data-auth="true" data-providers=""/);

  const signup = (body) => send('/api/auth/signup', { body: { password, ...body } });
  for (const email of ['', 'nope', 'a@b', 'x@company.test\r\nBcc: y@z.test', { $ne: '' }])
    assert.equal((await signup({ email })).status, 400);
  for (const email of ['x@other.test', 'x@sub.company.test', 'x@company.test.evil.test'])
    assert.equal((await signup({ email })).status, 403, email);
  for (const bad of ['short', '', undefined, { $ne: '' }, 'x'.repeat(201)])
    assert.equal((await signup({ email: 'x@company.test', password: bad ?? null })).status, 400);
  assert.equal(mails.length, 0);

  const first = await ask('signup', { email: 'Sam@Company.test', name: 'Sam Lee', developer: true });
  assert.match(mails[0], /sam@company\.test/);
  assert.equal(await db.collection('users').countDocuments(), 0, 'No account before the code');
  const stored = JSON.stringify(await db.collection('loginCodes').findOne());
  for (const secret of [first.challenge, '"' + first.code + '"', password]) assert.ok(!stored.includes(secret));
  const verify = (body) => send('/api/auth/verify', { body });
  const wrong = first.code === '000000' ? '000001' : '000000';
  assert.equal((await verify({ ...first, code: wrong })).status, 400);
  assert.equal((await verify({ ...first, challenge: 'a'.repeat(64) })).status, 400);
  // Only one of several simultaneous uses of a correct code may succeed.
  const race = await Promise.all([verify(first), verify(first), verify(first)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 400, 400]);
  const winner = race.find((r) => r.status === 200);
  // Choosing Developer only records a request.
  assert.deepEqual([winner.data.role, winner.data.name, winner.data.requested], ['user', 'Sam Lee', true]);
  assert.match(winner.cookie, /^__Host-leapqa=.*Secure; HttpOnly; SameSite=Strict/);
  assert.ok(!JSON.stringify(await db.collection('users').findOne()).includes(password));

  // Signing up again cannot replace the password.
  await age();
  const again = await ask('signup', { email: 'sam@company.test', password: 'another-password' });
  assert.equal((await verify(again)).status, 409);
  assert.equal((await send('/api/auth/signin', { body: { email: 'sam@company.test', password: 'another-password' } })).status, 401);

  const before = mails.length;
  const burst = await Promise.all([1, 2, 3, 4].map(() => signup({ email: 'burst@company.test' })));
  assert.ok(burst.filter((r) => r.status === 200).length <= 2);
  assert.ok(mails.length - before <= 2);

  const kim = await join('kim@company.test');
  assert.equal(
    (await send('/api/auth/logout', { cookie: kim.cookie, body: {}, headers: { origin: 'https://evil.test' } })).status,
    403,
  );
  await send('/api/auth/logout', { cookie: kim.cookie, body: {} });
  assert.equal((await send('/api/auth/me', { cookie: kim.cookie })).status, 401);
});

test('Sign-in needs only the password, and reset replaces it with an emailed code', { skip }, async (t) => {
  const { db, mails, send, age, ask, finish, join } = await start(t);
  const email = 'sam@company.test';
  const old = await join(email);
  const signin = (body) => send('/api/auth/signin', { body: { email, password, ...body } });
  const verify = (body) => send('/api/auth/verify', { body });
  await age();
  const sent = mails.length;
  assert.equal((await signin({ password: 'wrong-password' })).status, 401);
  assert.equal((await signin({ email: 'nobody@company.test' })).status, 401);
  assert.equal((await signin({ password: { $ne: '' } })).status, 401);
  const entered = await signin();
  assert.deepEqual([entered.status, entered.data.email], [200, email]);
  assert.match(entered.cookie, /^__Host-leapqa=.*Secure; HttpOnly; SameSite=Strict/);
  const cookie = entered.cookie.split(';')[0];
  assert.equal((await send('/api/auth/me', { cookie })).data.email, email);
  assert.equal(mails.length, sent, 'Sign-in sends no code');

  await age();
  const guessed = await ask('reset', { email });
  const bad = guessed.code === '000000' ? '000001' : '000000';
  for (let n = 0; n < 5; n++) assert.equal((await verify({ ...guessed, code: bad, password })).status, 400);
  assert.equal((await verify({ ...guessed, password })).status, 400, 'Locked after five wrong codes');

  await age();
  const count = mails.length;
  const unknown = await send('/api/auth/reset', { body: { email: 'nobody@company.test' } });
  assert.deepEqual([unknown.status, unknown.data.challenge.length, mails.length], [200, 64, count]);
  const repeats = await Promise.all(
    [1, 2, 3].map(() => send('/api/auth/reset', { body: { email: 'nobody@company.test' } })),
  );
  assert.ok(repeats.some((r) => r.status === 429), 'Unknown emails have the same limit');
  assert.equal(mails.length, count);
  // The server answers before reading everything, so the connection can close before the answer arrives.
  const large = await send('/api/auth/signin', { body: { email, password: 'x'.repeat(17000) } }).catch((e) => e);
  assert.ok(large.status === 413 || ['ECONNRESET', 'EPIPE'].includes(large.code), String(large.status ?? large));
  const reset = await ask('reset', { email });
  assert.equal((await verify({ ...reset, password: 'short' })).status, 400);
  await finish({ ...reset, password: 'a-new-password' });
  assert.equal((await send('/api/auth/me', { cookie: old.cookie })).status, 401, 'Old sessions end');
  assert.equal((await send('/api/auth/me', { cookie })).status, 401, 'Old sessions end');
  assert.equal((await signin()).status, 401);
  assert.equal((await signin({ password: 'a-new-password' })).status, 200);
  await age();
  const expired = await ask('reset', { email });
  await db.collection('loginCodes').updateMany({}, { $set: { expiresAt: new Date(0) } });
  assert.equal((await verify({ ...expired, password })).status, 400, 'Expired');
  await age();
  await ask('reset', { email });
  await age();
  assert.equal((await send('/api/auth/reset', { body: { email } })).status, 429, 'Hourly code limit');

  await db.collection('loginFailures').deleteMany({});
  const guesses = await Promise.all(Array.from({ length: 14 }, () => signin({ password: 'wrong-password' })));
  assert.ok(guesses.filter((r) => r.status === 401).length <= 20 && guesses.some((r) => r.status === 429));
});

for (const [store, extra, skipped] of [
  ['MongoDB', {}, skip],
  ['Redis', { REDIS_URL: process.env.TEST_REDIS_URL }, skip || (!process.env.TEST_REDIS_URL && 'Set TEST_REDIS_URL')],
])
  test('Sign-in can also ask for an emailed code with ' + store, { skip: skipped }, async (t) => {
    const settings = { ...extra, LEAP_QA_SIGNUP_CODE: 'off', LEAP_QA_SIGNIN_CODE: 'on' };
    const { mails, send, finish } = await start(t, settings);
    const email = randomUUID() + '@company.test';
    const post = (path, body) => send('/api/auth/' + path, { body: { email, password, ...body } });
    const verify = (body) => send('/api/auth/verify', { body });
    assert.equal((await post('signup')).status, 200);
    assert.equal((await post('signin', { password: 'wrong-password' })).status, 401);
    assert.equal((await post('signin', { email: randomUUID() + '@company.test' })).status, 401);
    assert.equal(mails.length, 0, 'A wrong password sends nothing');

    // Reset requests by a stranger must not use up the owner's sign-in codes.
    assert.equal((await post('reset')).status, 200);
    assert.equal((await post('reset')).status, 429);
    for (let n = 0; n < 100 && !mails.length; n++) await pause(20);

    const count = mails.length;
    const asked = await post('signin');
    assert.deepEqual([asked.status, asked.cookie, Object.keys(asked.data)], [200, undefined, ['challenge']]);
    assert.equal(mails.length, count + 1);
    assert.equal((await post('signin')).data.error, 'wait');
    const good = { challenge: asked.data.challenge, code: /code: (\d{6})/.exec(mails.at(-1))[1] };
    const bad = good.code === '000000' ? '000001' : '000000';
    assert.equal((await verify({ ...good, code: bad })).status, 400);
    const entered = await finish(good);
    assert.equal(entered.email, email);
    assert.equal((await send('/api/auth/me', { cookie: entered.cookie })).status, 200);
    assert.equal((await verify(good)).status, 400, 'Works once');
  });

test('A password change cancels a waiting sign-in code', { skip }, async (t) => {
  const { send, ask, join } = await start(t, { LEAP_QA_SIGNIN_CODE: 'on' });
  const email = 'sam@company.test';
  const { cookie } = await join(email);
  const waiting = await ask('signin', { email });
  const body = { current: password, password: 'a-new-password' };
  assert.equal((await send('/api/auth/password', { cookie, body })).status, 200);
  assert.equal((await send('/api/auth/verify', { body: waiting })).status, 400);
  assert.throws(() => authSettings({ LEAP_QA_SUPERADMINS: boss, LEAP_QA_SIGNIN_CODE: 'yes' }), /LEAP_QA_SIGNIN_CODE/);
});

test('Reset does not reveal which emails have an account', { skip }, async (t) => {
  // Accepts connections but never answers, like a mail server that is stuck.
  const clients = [];
  const stuck = createServer((client) => clients.push(client.on('error', () => {})));
  const smtp = await listen(stuck);
  t.after(() => {
    stuck.close();
    for (const client of clients) client.destroy();
  });
  for (const url of ['smtp://' + host + ':' + smtp, 'smtp://' + host + ':1']) {
    const { send } = await start(t, { LEAP_QA_SIGNUP_CODE: 'off', SMTP_URL: url });
    const email = 'sam@company.test';
    assert.equal((await send('/api/auth/signup', { body: { email, password } })).status, 200);
    for (const address of [email, 'nobody@company.test']) {
      const started = Date.now();
      const res = await send('/api/auth/reset', { body: { email: address } });
      assert.deepEqual([res.status, Object.keys(res.data)], [200, ['challenge']], address);
      assert.ok(Date.now() - started < 3000, 'Does not wait for the mail server');
    }
  }
});
test('Sign-up codes can be turned off, but reset still needs one', { skip }, async (t) => {
  const { mails, send, ask, finish } = await start(t, { LEAP_QA_SIGNUP_CODE: 'off' });
  const email = 'sam@company.test';
  const signup = (body) => send('/api/auth/signup', { body: { email, password, ...body } });
  assert.equal((await signup({ email: 'x@other.test' })).status, 403);
  assert.equal((await signup({ password: 'short' })).status, 400);
  const joined = await signup({ name: 'Sam Lee', developer: true });
  assert.deepEqual([joined.status, joined.data.role, joined.data.requested], [200, 'user', true]);
  const cookie = joined.cookie.split(';')[0];
  assert.equal((await send('/api/auth/me', { cookie })).data.email, email);
  assert.equal((await signup({ password: 'another-password' })).status, 409, 'Never replaces a password');
  assert.equal(mails.length, 0);
  const reset = await ask('reset', { email });
  assert.equal(mails.length, 1);
  await finish({ ...reset, password: 'a-new-password' });
  assert.throws(
    () => authSettings({ LEAP_QA_SUPERADMINS: boss, LEAP_QA_SIGNUP_CODE: 'no' }),
    /LEAP_QA_SIGNUP_CODE/,
  );
});

const redisUrl = process.env.TEST_REDIS_URL;
const skipRedis = skip || (!redisUrl && 'Set TEST_REDIS_URL to run against a disposable Redis server');
test('Redis keeps sessions, codes and limits with the same rules', { skip: skipRedis }, async (t) => {
  const { db, mails, send, ask, finish, join } = await start(t, { REDIS_URL: redisUrl });
  const redis = redisDriver.createClient({ url: redisUrl });
  await redis.connect();
  t.after(() => redis.close());
  const email = randomUUID() + '@company.test';
  const age = () => redis.del('leapqa:wait:' + email);
  const me = async (who) => (await send('/api/auth/me', { cookie: who.cookie })).status;
  const verify = (body) => send('/api/auth/verify', { body });
  const signin = (body) => send('/api/auth/signin', { body: { email, password, ...body } });
  assert.equal((await send('/healthz')).status, 200);

  const first = await ask('signup', { email });
  const stored = await redis.hGetAll('leapqa:code:' + (await redis.zRange('leapqa:codes:' + email, 0, 0))[0].slice(12));
  for (const secret of [first.challenge, '"' + first.code + '"', password]) assert.ok(!stored.entry.includes(secret));
  const race = await Promise.all([verify(first), verify(first), verify(first)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 400, 400]);
  const old = { cookie: race.find((r) => r.status === 200).cookie.split(';')[0] };
  assert.equal(await me(old), 200);
  assert.ok((await redis.ttl('leapqa:sessions:' + email)) > 43000);

  const entered = { cookie: (await signin()).cookie.split(';')[0] };
  assert.equal(await me(entered), 200);
  await send('/api/auth/logout', { cookie: entered.cookie, body: {} });
  assert.deepEqual([await me(entered), await me(old)], [401, 200]);

  await age();
  const sent = mails.length;
  const reset = () => send('/api/auth/reset', { body: { email } });
  const burst = await Promise.all([reset(), reset(), reset()]);
  assert.deepEqual(burst.map((r) => r.status).sort(), [200, 429, 429]);
  for (let n = 0; n < 100 && mails.length === sent; n++) await pause(20);
  assert.equal(mails.length, sent + 1);
  await age();
  const guessed = await ask('reset', { email });
  const bad = guessed.code === '000000' ? '000001' : '000000';
  for (let n = 0; n < 5; n++) assert.equal((await verify({ ...guessed, code: bad, password })).status, 400);
  assert.equal((await verify({ ...guessed, password })).status, 400, 'Locked after five wrong codes');
  await age();
  const unused = await ask('reset', { email });
  await age();
  const fresh = await finish({ ...(await ask('reset', { email })), password: 'a-new-password' });
  assert.deepEqual([await me(old), await me(fresh)], [401, 200], 'Reset ends old sessions');
  assert.equal((await verify({ ...unused, password })).status, 400, 'Reset cancels other codes');
  await age();
  assert.equal((await reset()).data.error, 'limit');

  assert.equal((await signin()).status, 401);
  assert.equal((await signin({ password: 'a-new-password' })).status, 200);
  const guesses = await Promise.all(Array.from({ length: 24 }, () => signin()));
  assert.ok(guesses.filter((r) => r.status === 401).length <= 20 && guesses.some((r) => r.status === 429));

  await redis.del('leapqa:wait:' + boss);
  await redis.del('leapqa:codes:' + boss);
  const chief = await join(boss);
  const disabled = await send('/api/users/update', {
    cookie: chief.cookie,
    body: { email, role: 'user', disabled: true },
  });
  assert.equal(disabled.status, 200);
  assert.equal(await redis.exists('leapqa:sessions:' + email), 0);
  assert.equal(await me(fresh), 401);
  const names = (await db.listCollections().toArray()).map((c) => c.name);
  for (const name of ['sessions', 'loginCodes', 'loginFailures']) assert.ok(!names.includes(name), name);
});

for (const [store, extra, skipped] of [
  ['MongoDB', {}, skip],
  ['Redis', { REDIS_URL: redisUrl }, skipRedis],
])
  test('People can change their password and sign out everywhere with ' + store, { skip: skipped }, async (t) => {
    const { db, send } = await start(t, { ...extra, LEAP_QA_SIGNUP_CODE: 'off' });
    const post = (path, body, cookie) => send('/api/auth/' + path, { body, cookie });
    const enter = async (path, body) => {
      const res = await post(path, { password, ...body });
      assert.equal(res.status, 200, res.text);
      return res.cookie.split(';')[0];
    };
    const status = async (cookie) => (await send('/api/auth/me', { cookie })).status;
    const email = randomUUID() + '@company.test';
    const next = 'a-new-password';
    const here = await enter('signup', { email });
    const there = await enter('signin', { email });
    const other = await enter('signup', { email: randomUUID() + '@company.test' });

    for (const path of ['password', 'logout-all']) assert.equal((await post(path, {})).status, 401, path);
    const change = (body, cookie = here) => post('password', { current: password, password: next, ...body }, cookie);
    assert.equal((await change({ password: 'short' })).data.error, 'password');
    for (const current of ['wrong-password', undefined, { $ne: '' }])
      assert.equal((await change({ current: current ?? null })).data.error, 'current');
    assert.deepEqual([await status(here), await status(there)], [200, 200]);

    // The email in the request is ignored, and only one of two simultaneous changes wins.
    const race = await Promise.all([change({ email: boss }), change({ email: boss })]);
    assert.equal(race.filter((r) => r.status === 200).length, 1);
    const kept = race.find((r) => r.status === 200).cookie.split(';')[0];
    assert.deepEqual([await status(kept), await status(here), await status(there)], [200, 401, 401]);
    assert.equal((await post('signin', { email, password })).status, 401);
    const again = await enter('signin', { email, password: next });

    const out = await post('logout-all', {}, again);
    assert.match(out.cookie, /Max-Age=0/);
    assert.deepEqual([await status(kept), await status(again), await status(other)], [401, 401, 200]);

    const last = await enter('signin', { email, password: next });
    const guesses = await Promise.all(Array.from({ length: 24 }, () => change({ current: 'wrong-password' }, last)));
    assert.ok(guesses.some((r) => r.data.error === 'attempts'));
    await db.collection('users').updateOne({ _id: email }, { $unset: { password: '' } });
    assert.equal((await change({}, last)).data.error, 'nopassword');
  });

test('Company mode does not start with an unreachable Redis or repeat its password', { skip }, () => {
  for (const url of ['redis://:hidden-secret@127.0.0.1:1', 'http://:hidden-secret@127.0.0.1']) {
    const result = spawnSync(process.execPath, [server], {
      env: {
        ...cleanEnv(),
        LEAP_QA_MODE: 'company',
        LEAP_QA_ORIGIN: origin,
        LEAP_QA_SUPERADMINS: boss,
        SMTP_URL: 'smtp://127.0.0.1:1',
        MAIL_FROM: 'qa@company.test',
        MONGODB_URI: new URL('/leapqa_test_redis', base).href,
        REDIS_URL: url,
      },
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /REDIS_URL/);
    assert.ok(!result.stderr.includes('hidden-secret'));
  }
});

test('Emails tell testers and publishers about projects, and deletion clears MongoDB', { skip }, async (t) => {
  const { db, mails, send } = await start(t, { LEAP_QA_SIGNUP_CODE: 'off' });
  const post = (cookie, path, body) => send(path, { cookie, body });
  const enter = async (email) =>
    (await send('/api/auth/signup', { body: { email, password } })).cookie.split(';')[0];
  const chief = await enter(boss);
  const [tester, quiet] = [await enter('tester@company.test'), await enter('quiet@company.test')];
  await post(chief, '/api/users', { email: 'dev@company.test', role: 'admin' });
  const dev = await enter('dev@company.test');
  assert.equal((await post(quiet, '/api/auth/notifications', { enabled: 'no' })).status, 400);
  assert.equal((await post(quiet, '/api/auth/notifications', { enabled: false })).status, 200);
  assert.equal((await send('/api/auth/me', { cookie: quiet })).data.notify, false);
  // Returns the decoded messages that arrive, after waiting long enough to notice extra ones.
  const arrived = async (task) => {
    const before = mails.length;
    const res = await task();
    assert.equal(res.status, 200, res.text);
    await pause(700);
    return { res, sent: mails.slice(before).map((m) => ({ to: /^To: (.*)$/m.exec(m)[1], text: m })) };
  };
  const made = await arrived(() => post(dev, '/api/projects', { project: project() }));
  assert.deepEqual(made.sent.map((m) => m.to), ['tester@company.test']);
  assert.ok(!made.sent[0].text.includes('secret') && !made.sent[0].text.includes('quiet@'));
  let current = { ...project(), ...made.res.data };
  assert.equal((await db.collection('projects').findOne()).project.owner, 'dev@company.test');
  assert.ok(!('owner' in (await send('/api/projects?id=site', { cookie: tester })).data));

  current.results = { s1: { status: 'passed', note: '', files: [] } };
  const edited = await arrived(() => post(tester, '/api/projects', { project: current }));
  assert.deepEqual(edited.sent, [], 'Saving progress sends nothing');
  current = { ...current, ...edited.res.data, tester: 'Tester' };
  const done = await arrived(() => post(tester, '/api/projects', { project: current, submit: true }));
  assert.deepEqual(done.sent.map((m) => m.to), ['dev@company.test']);
  // The account comes from the session, whatever name was typed.
  assert.equal(done.res.data.submittedBy, 'tester@company.test');
  assert.equal((await send('/api/projects?id=site', { cookie: dev })).data.submittedBy, 'tester@company.test');
  // A new run is not announced, and its results go to the original publisher.
  const copy = { ...current, id: 'copy', revision: 0, results: {}, tester: '', submittedAt: '' };
  const run = await arrived(() => post(chief, '/api/projects', { project: copy, from: 'site' }));
  assert.deepEqual(run.sent, []);
  assert.equal((await db.collection('projects').findOne({ _id: 'copy' })).project.owner, 'dev@company.test');

  assert.equal((await post(tester, '/api/projects/archive', { id: 'copy', archived: true })).status, 403);
  assert.equal((await post(tester, '/api/projects/delete', { id: 'copy', revision: 1 })).status, 403);
  assert.equal((await post(dev, '/api/projects/archive', { id: 'copy', archived: true })).status, 200);
  assert.equal((await post(chief, '/api/projects', { project: { ...copy, revision: 1 } })).status, 409);
  assert.deepEqual((await send('/api/projects', { cookie: tester })).data.map((p) => p.id), ['site']);
  assert.equal((await post(dev, '/api/projects/archive', { id: 'copy', archived: false })).status, 200);
  const file = await send('/api/files', { cookie: tester, body: 'proof', headers: { 'content-type': 'text/plain' } });
  const files = [{ id: file.data.id, url: file.data.url, name: 'a.txt', type: 'text/plain', size: 7 }];
  const kept = { ...copy, revision: 1, results: { s1: { status: 'failed', note: '', files } } };
  assert.equal((await post(tester, '/api/projects', { project: kept })).status, 200);
  assert.equal(await db.collection('evidence').countDocuments(), 1);
  assert.equal((await post(dev, '/api/projects/delete', { id: 'copy', revision: 1 })).status, 409);
  assert.equal((await post(dev, '/api/projects/delete', { id: 'copy', revision: 2 })).status, 200);
  assert.equal(await db.collection('evidence').countDocuments(), 0);
  assert.equal(await db.collection('projects').countDocuments(), 1);
});

test('Cleanup deletes only old evidence that no project uses', { skip }, async (t) => {
  const url = new URL(base);
  url.pathname = '/leapqa_test_' + randomUUID().slice(0, 8);
  const store = await createMongoStore(url.href);
  t.after(async () => {
    await store.db.dropDatabase();
    await store.close();
  });
  const evidence = store.db.collection('evidence');
  const now = Date.now();
  const age = (days) => ({ $set: { createdAt: new Date(now - days * 86400000) } });
  const add = async (id, change) => {
    await store.putFile(id, new TextEncoder().encode(id), 'text/plain');
    const last = await evidence.findOne({}, { sort: { $natural: -1 } });
    assert.ok(last.createdAt instanceof Date);
    await evidence.updateOne({ _id: last._id }, change);
  };
  await add('unused', age(8));
  await add('used', age(30));
  await add('archived', age(30));
  await add('recent', age(6));
  await add('undated', { $unset: { createdAt: '' } });
  const file = (id) => ({ id, name: id, type: 'text/plain', size: id.length, url: '/api/files?id=' + id });
  const save = (id, evidenceId) =>
    store.save(id, 0, JSON.stringify({ ...project(), id, revision: 1, results: { s1: { status: 'failed', note: '', files: [file(evidenceId)] } } }));
  await save('open', 'used');
  await save('old', 'archived');
  await store.archive('old', new Date().toISOString());

  const left = async () => {
    const found = [];
    for (const id of ['unused', 'used', 'archived', 'recent', 'undated']) if (await store.getFile(id)) found.push(id);
    return found;
  };
  assert.equal(await store.cleanEvidence(now), 1);
  assert.deepEqual(await left(), ['used', 'archived', 'recent', 'undated']);
  assert.equal(await store.cleanEvidence(now), 0);
  // A week later the recent and undated files are old too.
  assert.equal(await store.cleanEvidence(now + 8 * 86400000), 2);
  assert.deepEqual(await left(), ['used', 'archived']);
  // An unreadable project stops the cleanup before anything is deleted.
  await add('orphan', age(30));
  await store.db.collection('projects').insertOne({ _id: 'broken', project: { id: 'broken' } });
  await assert.rejects(store.cleanEvidence(now));
  assert.ok(await store.getFile('orphan'));
});

test('Roles limit publishing and account management', { skip }, async (t) => {
  const { db, send, join } = await start(t);
  const chief = await join(boss);
  assert.equal(chief.role, 'superadmin');
  const user = await join('tester@company.test', { developer: true });
  const post = (who, path, body) => send(path, { cookie: who.cookie, body });
  const save = (who, p, extra) => post(who, '/api/projects', { project: p, ...extra });

  const added = await post(chief, '/api/users', { email: 'dev@partner.test', name: 'Dev', role: 'admin' });
  assert.equal(added.status, 200);
  assert.equal((await post(chief, '/api/users', { email: 'dev@partner.test', role: 'user' })).status, 409);
  const admin = await join('dev@partner.test');
  assert.equal(admin.role, 'admin');
  for (const who of [user, admin]) {
    assert.equal((await send('/api/users', { cookie: who.cookie })).status, 403);
    assert.equal((await post(who, '/api/users', { email: 'x@company.test', role: 'superadmin' })).status, 403);
    assert.equal(
      (await post(who, '/api/users/update', { email: who.email, role: 'superadmin', disabled: false })).status,
      403,
    );
  }

  assert.equal((await send('/api/auth/me', { cookie: chief.cookie })).data.requests, 1);

  // Only admins publish and edit. Users add results.
  assert.equal((await save(user, project())).status, 403);
  let current = { ...project(), ...(await save(admin, project())).data };
  assert.equal(current.revision, 1);
  assert.equal((await save(user, { ...current, name: 'Changed' })).status, 403);
  assert.equal((await save(user, { ...current, access: { ...current.access, password: 'x' } })).status, 403);
  const copy = { ...current, id: 'copy', revision: 0, results: {} };
  assert.equal((await save(user, copy, { from: 'site' })).status, 403, 'Source is not submitted');
  current = { ...current, results: { s1: { status: 'passed', note: '', files: [] } } };
  const saved = await save(user, current);
  assert.equal(saved.status, 200);
  current = { ...current, ...saved.data };
  const submitted = await save(user, { ...current, tester: 'Tester' }, { submit: true });
  assert.equal(submitted.status, 200);
  assert.ok(submitted.data.submittedAt);
  assert.equal((await save(user, copy)).status, 403);
  assert.equal((await save(user, { ...copy, name: 'Other' }, { from: 'site' })).status, 403);
  assert.equal((await save(user, copy, { from: 'site' })).status, 200);

  // Role changes and disabling apply to sessions that are already open.
  const update = (body) => post(chief, '/api/users/update', body);
  assert.equal((await update({ email: user.email, role: 'user', disabled: false })).data.requested, true);
  assert.equal((await update({ email: user.email, role: 'admin', disabled: false })).data.requested, false);
  assert.equal((await send('/api/auth/me', { cookie: chief.cookie })).data.requests, 0);
  assert.equal((await save(user, { ...project(), id: 'new' })).status, 200);
  assert.equal((await update({ email: user.email, role: 'owner', disabled: false })).status, 400);
  assert.equal((await update({ email: boss, role: 'user', disabled: true })).status, 403);
  assert.equal((await update({ email: user.email, role: 'admin', disabled: true })).status, 200);
  assert.equal((await send('/api/projects', { cookie: user.cookie })).status, 401);
  assert.equal((await send('/api/auth/signin', { body: { email: user.email, password } })).data.error, 'disabled');
  assert.equal(await db.collection('sessions').countDocuments({ email: user.email }), 0);
});

test('A superadmin who chose Developer at sign-up is not counted as a request', { skip }, async (t) => {
  const { send, join } = await start(t);
  const chief = await join(boss, { developer: true });
  const requests = async () => (await send('/api/auth/me', { cookie: chief.cookie })).data.requests;
  assert.equal(await requests(), 0);
  await join('dev@company.test', { developer: true });
  assert.equal(await requests(), 1);
  await send('/api/users/update', { cookie: chief.cookie, body: { email: 'dev@company.test', role: 'admin', disabled: false } });
  assert.equal(await requests(), 0);
});

test('Google and GitHub sign-in check state, verified emails and account rules', { skip }, async (t) => {
  let profile;
  const seen = [];
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      seen.push(body);
      const data = {
        '/token': { access_token: 'token' },
        '/v1/userinfo': profile,
        '/user': { login: 'sam' },
        '/user/emails': profile,
      }[req.url];
      if (req.url !== '/token') assert.equal(req.headers.authorization, 'Bearer token');
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(data));
    });
  });
  const api = 'http://' + host + ':' + (await listen(fake));
  const url = new URL(base);
  url.pathname = '/leapqa_test_' + randomUUID().slice(0, 8);
  const client = new driver.MongoClient(url.href);
  t.after(async () => {
    fake.close();
    await client.db().dropDatabase();
    await client.close();
  });
  const env = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 's' };
  const enabled = oauthSettings(env, origin);
  for (const provider of Object.values(enabled)) Object.assign(provider, { api, token: api + '/token' });
  const auth = await createAuth(
    client.db(),
    authSettings({ LEAP_QA_SUPERADMINS: boss, LEAP_QA_EMAIL_DOMAINS: 'company.test' }),
    async () => {},
    enabled,
  );
  const get = (path, cookie = '') => auth.handle(new Request(origin + path, { headers: { cookie } }), null);
  async function login(name, change = {}) {
    const begin = await get('/api/auth/' + name);
    const target = new URL(begin.headers.get('location'));
    assert.equal(target.searchParams.get('redirect_uri'), origin + '/api/auth/' + name + '/callback');
    assert.equal(target.searchParams.get('code_challenge_method'), 'S256');
    const [set] = begin.headers.getSetCookie();
    assert.match(set, /Secure; HttpOnly; SameSite=Lax/);
    const res = await get(
      '/api/auth/' + name + '/callback?code=abc&state=' + (change.state || target.searchParams.get('state')),
      change.cookie ?? set.split(';')[0],
    );
    assert.equal(res.status, 302);
    const session = res.headers.getSetCookie().find((c) => c.startsWith('__Host-leapqa='));
    return { to: res.headers.get('location'), account: await auth.session(session?.split(';')[0]) };
  }
  profile = { email: 'Sam@company.test', email_verified: true, name: 'Sam Lee' };
  const ok = await login('google');
  assert.deepEqual([ok.to, ok.account.email, ok.account.role, ok.account.name], ['/qa', 'sam@company.test', 'user', 'Sam Lee']);
  assert.match(seen[0], /code_verifier=[a-f0-9]{64}/);
  for (const change of [{ state: 'a'.repeat(64) }, { cookie: '' }, { state: 'x' }])
    assert.deepEqual(await login('google', change), { to: '/qa?signin=provider', account: null });
  profile = { email: boss, email_verified: false };
  assert.deepEqual(await login('google'), { to: '/qa?signin=domain', account: null });
  profile = { email: 'x@other.test', email_verified: true };
  assert.deepEqual(await login('google'), { to: '/qa?signin=domain', account: null });
  profile = [
    { email: 'sam@home.test', primary: true, verified: true },
    { email: 'fake@company.test', verified: false },
    { email: 'sam@company.test', verified: true },
  ];
  assert.equal((await login('github')).account.email, 'sam@company.test');
  await client.db().collection('users').updateOne({ _id: 'sam@company.test' }, { $set: { disabled: true } });
  assert.deepEqual(await login('github'), { to: '/qa?signin=disabled', account: null });
  assert.equal(await client.db().collection('users').countDocuments(), 1);
  assert.throws(() => oauthSettings({ GOOGLE_CLIENT_ID: 'id' }, origin), /GOOGLE_CLIENT_SECRET/);
});

test('LEAP_QA_SESSION_MINUTES must be a whole number from 5 to 720', () => {
  const read = (value) => authSettings({ LEAP_QA_SUPERADMINS: boss, LEAP_QA_SESSION_MINUTES: value }).sessionMinutes;
  assert.deepEqual([read(undefined), read(''), read('5'), read('720')], [15, 15, 5, 720]);
  for (const bad of ['0', '4', '721', '-15', '7.5', 'off']) assert.throws(() => read(bad), /LEAP_QA_SESSION_MINUTES/, bad);
});

test('MongoDB sessions end without activity and never outlive the limit', { skip }, async (t) => {
  const { db, send, join } = await start(t);
  const sessions = db.collection('sessions');
  const { cookie, sessionMinutes } = await join('idle@company.test');
  assert.equal(sessionMinutes, 15);
  const me = async () => (await send('/api/auth/me', { cookie })).status;
  const left = async () => ((await sessions.findOne()).expiresAt - Date.now()) / 60000;
  const set = (fields) => sessions.updateOne({}, { $set: fields });
  const soon = (minutes) => new Date(Date.now() + minutes * 60000);

  await set({ expiresAt: soon(1) });
  assert.equal(await me(), 200);
  assert.ok((await left()) > 14.5 && (await left()) <= 15, 'A request extends the session');
  await set({ endsAt: soon(3) });
  assert.equal(await me(), 200);
  assert.ok((await left()) <= 3, 'Not past the limit');
  await set({ expiresAt: soon(-1), endsAt: soon(60) });
  assert.equal(await me(), 401, 'No activity');
  await set({ expiresAt: soon(10), endsAt: soon(-1) });
  assert.equal(await me(), 401, 'Limit reached');
});

test('Redis sessions end without activity and never outlive the limit', { skip: skipRedis }, async (t) => {
  const store = await redisLogins(process.env.TEST_REDIS_URL);
  const redis = redisDriver.createClient({ url: process.env.TEST_REDIS_URL });
  await redis.connect();
  const id = randomUUID(),
    email = id + '@company.test',
    key = 'leapqa:session:' + id;
  t.after(async () => {
    await redis.del([key, 'leapqa:sessions:' + email]);
    await redis.close();
    await store.close();
  });
  await store.openSession(id, email, 900, 43200);
  await redis.expire(key, 60);
  assert.equal(await store.sessionEmail(id, 900), email);
  assert.ok((await redis.ttl(key)) > 890, 'A request extends the session');
  await redis.set(key, Date.now() + 100000 + ' ' + email, { EX: 900 });
  assert.equal(await store.sessionEmail(id, 900), email);
  assert.ok((await redis.ttl(key)) <= 100, 'Not past the limit');
  // Values from before this change have no end time.
  for (const old of [Date.now() - 1 + ' ' + email, email]) {
    await redis.set(key, old, { EX: 900 });
    assert.equal(await store.sessionEmail(id, 900), null);
  }
  await redis.del(key);
  assert.equal(await store.sessionEmail(id, 900), null);
});
