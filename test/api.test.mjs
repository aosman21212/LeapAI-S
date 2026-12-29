import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handle } from '../api.mjs';
import { createStore } from '../store.mjs';

const projects = '/api/projects';
const files = '/api/files';
const endpoints = {
  whatsapp: '+966 50 000 0000',
  website: 'https://portal.example.test/login',
  mobile: 'Android test build v1',
  api: 'http://staging.example.test/api/v1',
  other: 'Desktop client 2.1',
};
const result = (status, note = '', files = []) => ({ status, note, files });
const makeProject = (type = 'whatsapp', id = 'session-1') => ({
  id,
  type,
  name: 'اختبار دعم العملاء',
  revision: 0,
  access: { endpoint: endpoints[type], user: 'qa-test', password: 'fake-password', notes: 'Test data only' },
  cases: [
    {
      id: 'uc1',
      title: 'الدعم',
      scenarios: [
        { id: 's1', title: 'Welcome', steps: 'Start a conversation', expected: 'Greet user' },
        {
          id: 's2',
          title: 'Choose language',
          steps: 'اختيار اللغة العربية',
          expected: 'عرض الخيارات باللغة العربية',
        },
      ],
    },
    {
      id: 'uc2',
      title: 'Support',
      scenarios: [
        { id: 's3', title: 'Transfer', steps: 'Request an agent', expected: 'Show queue position' },
      ],
    },
  ],
  results: {},
  tester: '',
  submittedAt: '',
});
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'leap-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let db = createStore(directory);
  const request = (path, opts = {}) => handle(new Request('http://127.0.0.1:8787' + path, opts), db, true);
  const post = (path, body, type = 'application/json', extra = {}) =>
    request(path, {
      method: 'POST',
      body,
      headers: {
        'x-leap-qa': '1',
        'content-type': type,
        ...extra,
      },
    });
  const save = (project, submit = false) => post(projects, JSON.stringify({ project, submit }));
  const get = async (path) => {
    const response = await request(path);
    assert.equal(response.status, 200);
    return response.json();
  };
  const getProject = (id) => get(projects + '?id=' + id);
  // Send a request as someone who can or cannot publish.
  const as = (canPublish, path, body) =>
    handle(
      new Request('http://127.0.0.1:8787' + path, {
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
        headers: { 'x-leap-qa': '1' },
      }),
      db,
      canPublish,
    );
  const submitAs = (email, project) =>
    handle(
      new Request('http://127.0.0.1:8787' + projects, {
        method: 'POST',
        body: JSON.stringify({ project, submit: true }),
        headers: { 'x-leap-qa': '1' },
      }),
      db,
      true,
      { email },
    );
  return {
    as,
    submitAs,
    request,
    post,
    save,
    get,
    getProject,
    restart: () => {
      db = createStore(directory);
    },
  };
}
async function saved(response) {
  assert.equal(response.status, 200);
  return await response.json();
}
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO8H9mQAAAAASUVORK5CYII=',
  'base64',
);

test('Create, resume, complete, submit and lock a bilingual project across restarts', async (t) => {
  const { get, getProject, save, post, restart } = fixture(t);
  const p = makeProject();
  assert.deepEqual(await get(projects), []);
  const create = await saved(await save(p));
  assert.deepEqual(create, { revision: 1, submittedAt: '', tester: '' });
  assert.equal((await save(p)).status, 409);
  Object.assign(p, create);
  assert.deepEqual(await getProject(p.id), p);
  p.results.s1 = result('passed');
  p.results.s2 = result('blocked', 'يتعذر فتح القائمة');
  Object.assign(p, await saved(await save(p)));
  assert.equal(p.revision, 2);
  restart();
  assert.deepEqual(await getProject(p.id), p);
  const [summary] = await get(projects);
  assert.equal(summary.done, 2);
  assert.equal(summary.count, 3);
  assert.equal(summary.name, p.name);
  assert.ok(!('access' in summary) && !('results' in summary) && !('cases' in summary));
  const file = await saved(await post(files, png, 'image/png'));
  p.results.s3 = result('failed', '', [{ ...file, type: 'image/png', name: 'لقطة.png', size: png.length }]);
  p.tester = '  أحمد الخالد  ';
  const submission = await saved(await save(p, true));
  assert.equal(submission.tester, 'أحمد الخالد');
  assert.ok(Number.isFinite(Date.parse(submission.submittedAt)));
  assert.equal(submission.revision, 3);
  Object.assign(p, submission);
  restart();
  assert.deepEqual(await getProject(p.id), p);
  const [complete] = await get(projects);
  assert.equal(complete.done, 3);
  assert.equal(complete.submittedAt, p.submittedAt);
  assert.equal(complete.tester, p.tester);
  for (const submit of [false, true]) {
    assert.equal((await save({ ...p, name: 'Late change', submittedAt: '' }, submit)).status, 409);
  }
  assert.deepEqual(await getProject(p.id), p);
});

test('Reject incomplete, unnamed, or unsupported failure/blocked submissions without changing storage', async (t) => {
  const { save, getProject } = fixture(t);
  const p = makeProject();
  Object.assign(p, await saved(await save(p)));
  const draft = structuredClone(p);
  p.tester = 'Tester';
  assert.equal((await save(p, true)).status, 422);
  p.results = { s1: result('passed'), s2: result('passed'), s3: result('untested') };
  assert.equal((await save(p, true)).status, 422);
  for (const status of ['failed', 'blocked']) {
    p.results.s3 = result(status, '  \n');
    assert.equal((await save(p, true)).status, 422);
  }
  p.results.s3 = result('failed', 'Unexpected error');
  p.tester = '    ';
  assert.equal((await save(p, true)).status, 422);
  assert.deepEqual(await getProject(p.id), draft);
  p.tester = 'QA lead';
  assert.equal((await save(p, true)).status, 200);
});

test('Blocked status can use an attachment alone, passed status needs no attachment', async (t) => {
  const { save, post } = fixture(t);
  const p = makeProject('website');
  Object.assign(p, await saved(await save(p)));
  const bytes = Buffer.from('التطبيق غير متاح');
  const file = await saved(await post(files, bytes, 'text/plain'));
  p.results = {
    s1: result('passed'),
    s2: result('passed'),
    s3: result('blocked', '', [{ ...file, type: 'text/plain', name: 'تفاصيل.txt', size: bytes.length }]),
  };
  p.tester = 'Tester';
  assert.equal((await save(p, true)).status, 200);
});

test('Only one of two concurrent updates wins and stale revisions cannot overwrite it', async (t) => {
  const { save, getProject } = fixture(t);
  const p = makeProject();
  Object.assign(p, await saved(await save(p)));
  const names = ['QA-A', 'QA-B'];
  const outcomes = await Promise.all(names.map((name) => save({ ...p, name })));
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
  const winner = await getProject(p.id);
  assert.equal(winner.name, names[outcomes.findIndex((r) => r.ok)]);
  assert.equal(winner.revision, 2);
  assert.equal((await save(p)).status, 409);
  assert.deepEqual(await getProject(p.id), winner);
});

test('All five project types round-trip and reject malformed or empty endpoints', async (t) => {
  const { save, getProject } = fixture(t);
  for (const type of Object.keys(endpoints)) {
    const p = makeProject(type, type + '-test');
    assert.equal((await save({ ...p, access: { ...p.access, endpoint: ' ' } })).status, 400, type);
    Object.assign(p, await saved(await save(p)));
    assert.deepEqual(await getProject(p.id), p);
  }
  for (const [type, endpoint] of [
    ['whatsapp', 'abcd123'],
    ['whatsapp', '1234'],
    ['api', 'www.example.test'],
    ['website', 'ftp://example.test/'],
    ['api', 'https://foo:bar@example.test'],
  ]) {
    const p = makeProject(type);
    p.access.endpoint = endpoint;
    assert.equal((await save(p)).status, 400);
  }
});

test('Check project schema, unique scenario IDs, file links and attachment count', async (t) => {
  const { save, get } = fixture(t);
  const invalid = [
    (p) => (p.name = ' '),
    (p) => (p.type = 'bad'),
    (p) => (p.cases = []),
    (p) => (p.cases[0].scenarios = []),
    (p) => (p.cases[0].scenarios[0].expected = ' '),
    (p) => (p.cases[1].scenarios[0].id = 's2'),
    (p) => (p.results.s1 = result('maybe')),
    (p) => (p.results.unknown = result('passed')),
    (p) =>
      (p.results.s1 = result('failed', '', [
        { id: 'test', name: 'a.jpg', type: 'image/jpeg', size: 3, url: 'https://example.test/a.jpg' },
      ])),
    (p) =>
      (p.results.s1 = result(
        'failed',
        '',
        Array(7).fill({ id: 'test', name: 'a.jpg', type: 'image/jpeg', size: 3, url: files + '?id=test' }),
      )),
  ];
  for (const change of invalid) {
    const p = makeProject();
    change(p);
    assert.equal((await save(p)).status, 400);
  }
  assert.deepEqual(await get(projects), []);
});

test('Eight allowed MIME types round-trip bytes and response headers, including a real PNG', async (t) => {
  const { post, request, restart } = fixture(t);
  for (const type of [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'video/mp4',
    'video/webm',
    'application/pdf',
    'text/plain',
  ]) {
    const payload = type === 'image/png' ? png : Buffer.from('Sample byte payload ' + type + ' عربي');
    const file = await saved(await post(files, payload, type));
    assert.equal(file.url, files + '?id=' + file.id);
    restart();
    const response = await request(file.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(response.headers.get('cache-control').includes('no-store'));
    if (!type.startsWith('image/')) assert.equal(response.headers.get('content-disposition'), 'attachment');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), payload);
  }
});

test('Reject empty and oversized evidence, unsupported MIME types and malformed requests', async (t) => {
  const { request, post } = fixture(t);
  assert.equal((await post(files, new Uint8Array(), 'image/png')).status, 413);
  assert.equal((await post(files, new Uint8Array(10 * 1024 * 1024 + 1), 'image/jpeg')).status, 413);
  for (const mime of ['image/svg+xml', 'application/octet-stream', 'text/html']) {
    assert.equal((await post(files, png, mime)).status, 415);
  }
  assert.equal((await request(files)).status, 400);
  assert.equal((await request(files + '?id=missing')).status, 404);
  assert.equal((await request(projects + '?id=missing')).status, 404);
  assert.equal((await request(projects, { method: 'PUT' })).status, 405);
  assert.equal((await request(projects, { method: 'POST', body: '{}' })).status, 403);
  assert.equal(
    (await post(projects, '{}', 'application/json', { 'sec-fetch-site': 'cross-site' })).status,
    403,
  );
  assert.equal((await post(projects, 'not JSON')).status, 400);
});

test('An evidence reference must match a saved attachment', async (t) => {
  const { save, post } = fixture(t);
  const p = makeProject();
  const file = await saved(await post(files, png, 'image/png'));
  const meta = { ...file, type: 'image/png', name: 'test.png', size: png.length };
  for (const change of [
    { id: 'missing', url: '/api/files?id=missing' },
    { size: png.length + 1 },
    { type: 'image/jpeg' },
  ]) {
    p.results.s1 = result('failed', '', [{ ...meta, ...change }]);
    assert.equal((await save(p)).status, 424);
  }
  p.results.s1 = result('failed', '', [meta]);
  assert.equal((await save(p)).status, 200);
});

test('Archived projects are read-only and hidden from testers until restored', async (t) => {
  const { save, get, getProject, post, as } = fixture(t);
  const p = makeProject();
  Object.assign(p, await saved(await save(p)));
  const archive = (archived, id = p.id) => post(projects + '/archive', JSON.stringify({ id, archived }));
  const { archivedAt } = await saved(await archive(true));
  assert.ok(Number.isFinite(Date.parse(archivedAt)));
  assert.equal((await get(projects))[0].archivedAt, archivedAt);
  assert.deepEqual(await (await as(false, projects)).json(), []);
  assert.equal((await save(p)).status, 409);
  assert.equal((await as(false, projects + '?id=' + p.id)).status, 404);
  assert.equal((await as(true, projects + '?id=' + p.id)).status, 200);
  await saved(await archive(false));
  assert.equal((await as(false, projects + '?id=' + p.id)).status, 200);
  assert.deepEqual(await getProject(p.id), p);
  // The client cannot set server-only fields.
  Object.assign(p, await saved(await save({ ...p, archivedAt, owner: 'x@y.test' })));
  assert.deepEqual(await getProject(p.id), p);
  assert.equal((await archive(true, 'missing')).status, 404);
  assert.equal((await archive('yes')).status, 400);
  for (const path of ['/archive', '/delete'])
    assert.equal((await as(false, projects + path, { id: p.id, revision: p.revision, archived: true })).status, 403);
});

test('Testers cannot start a new run from an archived project', async (t) => {
  const { save, post, as } = fixture(t);
  const p = makeProject();
  Object.assign(p, await saved(await save(p)));
  p.results = { s1: result('passed'), s2: result('passed'), s3: result('passed') };
  await saved(await save({ ...p, tester: 'Tester' }, true));
  const archive = (archived) => post(projects + '/archive', JSON.stringify({ id: p.id, archived }));
  const run = (id) => as(false, projects, { project: { ...p, id, revision: 0, results: {} }, from: p.id });
  await saved(await archive(true));
  assert.equal((await run('run-1')).status, 403);
  await saved(await archive(false));
  assert.equal((await run('run-1')).status, 200);
});

test('Deleting a project removes its own evidence and needs the latest revision', async (t) => {
  const { save, request, post } = fixture(t);
  const attach = async () => ({
    ...(await saved(await post(files, png, 'image/png'))),
    type: 'image/png',
    name: 'a.png',
    size: png.length,
  });
  const own = await attach(),
    shared = await attach();
  const p = makeProject('whatsapp', 'first'),
    other = makeProject('whatsapp', 'second');
  p.results = { s1: result('failed', '', [own, shared]) };
  other.results = { s1: result('failed', '', [shared]) };
  Object.assign(p, await saved(await save(p)));
  await saved(await save(other));
  const remove = (body) => post(projects + '/delete', JSON.stringify(body));
  assert.equal((await remove({ id: p.id })).status, 400);
  assert.equal((await remove({ id: p.id, revision: 9 })).status, 409);
  assert.equal((await request(own.url)).status, 200);
  assert.equal((await remove({ id: p.id, revision: p.revision })).status, 200);
  assert.equal((await request(projects + '?id=' + p.id)).status, 404);
  assert.equal((await request(own.url)).status, 404);
  assert.equal((await request(shared.url)).status, 200);
  assert.equal((await remove({ id: p.id, revision: p.revision })).status, 404);
  assert.equal((await save(p)).status, 409, 'An open tab cannot bring it back');
});

test('The server records the submitting account, and a retest keeps passed results with their evidence', async (t) => {
  const { post, save, getProject, request, submitAs } = fixture(t);
  const upload = await saved(await post(files, png, 'image/png'));
  const proof = { id: upload.id, url: upload.url, name: 'a.png', type: 'image/png', size: png.length };
  const first = { ...makeProject(), submittedBy: 'fake@example.test' };
  first.results = { s1: result('passed', 'ok', [proof]), s2: result('failed', 'broken'), s3: result('blocked', 'offline') };
  const meta = await saved(await save(first));
  assert.equal((await getProject(first.id)).submittedBy, undefined, 'Not submitted yet');
  await saved(await submitAs('sam@example.test', { ...first, ...meta, tester: 'Someone else', submittedBy: 'fake@example.test' }));
  const submitted = await getProject(first.id);
  assert.deepEqual([submitted.tester, submitted.submittedBy], ['Someone else', 'sam@example.test']);

  const results = { s1: { ...submitted.results.s1, carried: true } };
  const next = { ...submitted, id: 'retest', revision: 0, results, tester: '', submittedAt: '' };
  await saved(await post(projects, JSON.stringify({ project: next, from: first.id })));
  const retest = await getProject('retest');
  assert.deepEqual(retest.results, results);
  assert.equal(retest.submittedBy, undefined, 'The previous account is not carried over');
  assert.equal((await save({ ...retest, tester: 'Sam' }, true)).status, 422, 'The other scenarios need a new result');

  await saved(await post(projects + '/delete', JSON.stringify({ id: first.id, revision: submitted.revision })));
  assert.equal((await request(proof.url)).status, 200, 'The retest still uses the file');
});
