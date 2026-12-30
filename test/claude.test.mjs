// Set TEST_MONGODB_URI to a disposable MongoDB server without a database name in the path.
// Claude is replaced by a pretend server on this computer, so these tests are free.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { handle } from '../api.mjs';
import driver from '../claude-driver.cjs';
import { claudeSettings, createClaude } from '../claude.mjs';
import { createMongoStore } from '../mongo-store.mjs';
import { fakeClaude } from '../tools/fake-claude.mjs';

const base = process.env.TEST_MONGODB_URI;
const skip = !base && 'Set TEST_MONGODB_URI to run against a disposable MongoDB server';
const png = '\x89PNG\r\n\x1a\n';
const image = Buffer.concat([Buffer.from(png, 'latin1'), Buffer.from('picture')]);
const repository = 'https://github.com/leapai/shop';
const scenario = (n) => ({ id: 's' + n, title: 'Scenario ' + n, steps: 'Open page ' + n, expected: 'Page ' + n + ' opens' });
const makeProject = (extra) => ({
  id: 'p1',
  revision: 0,
  name: 'Shop',
  type: 'website',
  access: { endpoint: 'https://secret-host.example.test', user: 'secret-user', password: 'secret-pass', notes: 'secret-note' },
  code: { repository, branch: 'main' },
  cases: [{ id: 'c1', title: 'Pages', scenarios: [scenario(1), scenario(2), scenario(3)] }],
  results: {},
  tester: '',
  submittedAt: '',
  ...extra,
});
const save = (n, status = 'passed', extra) => ({
  tool: 'save_result',
  input: { scenario: 'SC-00' + n, status, note: 'Opened page ' + n, ...extra },
});

async function setup(t, { script = () => [], settings } = {}) {
  const url = new URL(base);
  url.pathname = '/leapqa_test_' + randomUUID().slice(0, 8);
  const store = await createMongoStore(url.href);
  const fake = fakeClaude(script);
  await fake.start();
  const options = { key: 'test-key', token: 'github-token', model: 'claude-opus-5-6', runLimit: 500, monthLimit: 5000, ...settings };
  const open = () =>
    createClaude(options, store, {
      pollMs: 10,
      client: new driver.Anthropic({ apiKey: options.key, baseURL: fake.url, maxRetries: 0 }),
    });
  const x = { store, fake, open, claude: await open() };
  t.after(async () => {
    x.claude.close();
    await pause(50);
    await fake.stop();
    await store.db.dropDatabase();
    await store.close();
  });
  x.call = async (path, body, { developer = true } = {}) => {
    const response = await x.claude.handle(
      new Request('http://qa.test/api/claude' + path, body && { method: 'POST', body: JSON.stringify(body) }),
      developer,
      'person@company.test',
    );
    return { status: response.status, data: await response.json() };
  };
  x.api = async (project, submit = false, publish = false) => {
    const response = await handle(
      new Request('http://qa.test/api/projects', {
        method: 'POST',
        headers: { 'x-leap-qa': '1' },
        body: JSON.stringify({ project, submit }),
      }),
      store,
      publish,
    );
    return { status: response.status, data: await response.json() };
  };
  x.project = async () => JSON.parse(await store.get('p1'));
  x.add = (extra) => {
    const project = makeProject(extra);
    return store.save(project.id, project.revision, JSON.stringify({ ...project, revision: project.revision + 1 }));
  };
  x.until = async (check, kind = 'test') => {
    for (let n = 0; n < 500; n++) {
      const { data } = await x.call('?kind=' + kind + '&id=p1');
      if (data.run && check(data.run)) return data.run;
      await pause(10);
    }
    assert.fail('Timed out');
  };
  x.ended = (kind) => x.until((run) => !run.running, kind);
  return x;
}

test('Settings need both keys and sensible limits', () => {
  assert.equal(claudeSettings({}), null);
  assert.equal(claudeSettings({ ANTHROPIC_API_KEY: 'a' }), null);
  const both = { ANTHROPIC_API_KEY: 'a', CLAUDE_GITHUB_TOKEN: 'b' };
  assert.deepEqual(claudeSettings(both), { key: 'a', token: 'b', model: 'claude-opus-5-6', runLimit: 500, monthLimit: 5000 });
  assert.equal(claudeSettings({ ...both, CLAUDE_TEST_LIMIT: '2.5' }).runLimit, 250);
  assert.throws(() => claudeSettings({ ...both, CLAUDE_TEST_LIMIT: 'abc' }), /CLAUDE_TEST_LIMIT/);
  assert.throws(() => claudeSettings({ ...both, CLAUDE_MONTH_LIMIT: '-1' }), /CLAUDE_MONTH_LIMIT/);
});

test('Claude tests only open scenarios and saves drafts with evidence', { skip }, async (t) => {
  const x = await setup(t, {
    script: () => [
      { ask: true },
      save(1),
      save(9),
      { ...save(2, 'failed', { file: 'src/page.js', line: 12, suggestion: 'Check the route.', evidence: ['SC-002.png', 'SC-002.html', 'notes.txt', 'missing.png'] }),
        files: { 'SC-002.png': image, 'SC-002.html': '<script>', 'notes.txt': 'log' } },
      save(3, 'blocked'),
    ],
  });
  const mine = { status: 'passed', note: 'Mine', files: [] };
  await x.add({ results: { s1: mine } });
  const started = await x.call('/start', { id: 'p1' }, { developer: false });
  assert.equal(started.status, 200);
  assert.equal(started.data.total, 2);
  const run = await x.ended();
  assert.deepEqual([run.state, run.done, run.total, run.cost], ['done', 2, 2, 37]);
  const { results, tester, submittedAt } = await x.project();
  assert.deepEqual(results.s1, mine);
  assert.equal(results.s2.claude, 'draft');
  assert.equal(results.s2.note, 'Opened page 2\n\nLikely cause: src/page.js:12\n\nSuggested fix: Check the route.');
  assert.deepEqual(results.s2.files.map((f) => [f.name, f.type]), [['SC-002.png', 'image/png'], ['notes.txt', 'text/plain']]);
  assert.equal(await x.store.checkFile(results.s2.files[0].id, image.length, 'image/png'), true);
  assert.equal(results.s3.status, 'blocked');
  assert.deepEqual([tester, submittedAt], ['', '']);
  const sent = x.fake.requests.map((r) => r.raw).join('\n');
  for (const secret of ['secret-host', 'secret-user', 'secret-pass', 'secret-note', 'person@company.test'])
    assert.equal(sent.includes(secret), false, secret);
  const session = JSON.parse(x.fake.requests.find((r) => r.path === '/v1/sessions' && r.method === 'POST').raw);
  assert.equal(session.budget.max_list_cost.amount, '500');
  assert.deepEqual(session.resources[0].checkout, { type: 'branch', name: 'main' });
  const events = x.fake.requests.filter((r) => /events$/.test(r.path) && r.method === 'POST').flatMap((r) => JSON.parse(r.raw).events);
  assert.equal(events.find((e) => e.type === 'user.tool_confirmation').result, 'deny');
  assert.equal(events.filter((e) => e.is_error).length, 2, 'SC-001 and SC-009 are not in this run');
  for (let n = 0; n < 100 && x.fake.sessions.size; n++) await pause(10);
  assert.deepEqual([x.fake.sessions.size, x.fake.files.size], [0, 0], 'Nothing stays in the Claude account');
});

test('A person must confirm drafts before submitting', { skip }, async (t) => {
  const x = await setup(t, { script: () => [save(1), save(2), save(3)] });
  await x.add();
  await x.call('/start', { id: 'p1' });
  await x.ended();
  const project = { ...(await x.project()), tester: 'Sara' };
  assert.equal((await x.api(project, true)).status, 422);
  for (const result of Object.values(project.results)) result.claude = 'confirmed';
  assert.equal((await x.api(project, true)).status, 200);
  assert.equal((await x.project()).results.s1.claude, 'confirmed');
  assert.equal((await x.call('/start', { id: 'p1' })).data.problem, 'submitted');
});

test('Testers cannot change the repository or ask for scenarios', { skip }, async (t) => {
  const x = await setup(t);
  await x.add();
  const project = await x.project();
  assert.equal((await x.api({ ...project, code: { repository: repository + '2', branch: '' } })).status, 403);
  assert.equal((await x.api({ ...project, code: { repository: 'https://evil.test/a/b', branch: '' } }, false, true)).status, 400);
  assert.equal((await x.api(project)).status, 200);
  const tester = { developer: false };
  assert.equal((await x.call('/start', { id: 'p1', kind: 'draft', repository, branch: '' }, tester)).status, 403);
  assert.equal((await x.call('?kind=draft&id=p1', undefined, tester)).status, 403);
  assert.equal((await x.call('/start', { id: '../x' })).status, 400);
  assert.equal((await x.call('/start', { id: 'none' })).status, 404);
});

test('Refuses projects without a repository or open scenarios, and a second run', { skip }, async (t) => {
  const x = await setup(t, { script: () => [{ wait: true }] });
  await x.add({ code: undefined });
  assert.equal((await x.call('/start', { id: 'p1' })).data.problem, 'repository');
  const done = { status: 'passed', note: '', files: [] };
  await x.add({ revision: 1, results: { s1: done, s2: done, s3: done } });
  assert.equal((await x.call('/start', { id: 'p1' })).data.problem, 'nothing');
  await x.add({ revision: 2 });
  assert.equal((await x.call('/start', { id: 'p1' })).status, 200);
  assert.equal((await x.call('/start', { id: 'p1' })).data.problem, 'running');
});

test('The monthly limit counts running tests in full', { skip }, async (t) => {
  const x = await setup(t, { script: () => [{ wait: true }], settings: { monthLimit: 900 } });
  await x.add();
  await x.add({ id: 'p2' });
  assert.equal((await x.call('/start', { id: 'p1' })).status, 200);
  assert.deepEqual((await x.call('/start', { id: 'p2' })).data, { error: 429, problem: 'month' });
  await x.call('/stop', { id: 'p1' });
  await x.ended();
  assert.equal((await x.call('/start', { id: 'p2' })).status, 200, 'Only the real cost counts after the end');
});

test('Stop keeps the finished drafts', { skip }, async (t) => {
  const x = await setup(t, { script: () => [save(1), { wait: true }] });
  await x.add();
  await x.call('/start', { id: 'p1' });
  await x.until((run) => run.done === 1);
  assert.equal((await x.call('/stop', { id: 'p1' }, { developer: false })).status, 200);
  assert.equal((await x.ended()).state, 'stopped');
  assert.deepEqual(Object.keys((await x.project()).results), ['s1']);
  assert.equal((await x.call('/stop', { id: 'p1' })).status, 409);
});

test('Saving at the same time as a person keeps both results', { skip }, async (t) => {
  const x = await setup(t, { script: () => [save(1), save(2), save(3)] });
  await x.add();
  const real = x.store.save;
  let raced = false;
  x.store.save = async (id, previous, json) => {
    if (!raced) {
      raced = true;
      const project = await x.project();
      project.results.s3 = { status: 'failed', note: 'By hand', files: [] };
      project.revision++;
      await real(id, previous, JSON.stringify(project));
    }
    return real(id, previous, json);
  };
  await x.call('/start', { id: 'p1' });
  const run = await x.ended();
  const { results } = await x.project();
  assert.equal(run.done, 2);
  assert.deepEqual(results.s3, { status: 'failed', note: 'By hand', files: [] });
  assert.equal(results.s1.claude, 'draft');
});

test('A project submitted or changed meanwhile is left alone', { skip }, async (t) => {
  const x = await setup(t, { script: () => [{ wait: true }] });
  await x.add();
  await x.call('/start', { id: 'p1' });
  await x.until(() => x.fake.sessions.size && [...x.fake.sessions.values()][0].events.length > 1);
  await x.store.archive('p1', new Date().toISOString());
  const before = await x.project();
  const [session] = x.fake.sessions.values();
  session.steps = [];
  x.fake.add(session, { id: 'late', type: 'agent.custom_tool_use', name: 'save_result', input: save(1).input, evaluated_permission: 'allow' });
  const run = await x.ended();
  assert.equal(run.state, 'stopped');
  assert.deepEqual(await x.project(), before);
});

test('Continues after dropped connections and a restart', { skip }, async (t) => {
  const x = await setup(t, { script: () => [save(1), save(2), save(3)] });
  await x.add();
  let n = 0;
  x.fake.fail = () => (++n % 3 === 0 ? [0] : null);
  await x.call('/start', { id: 'p1' });
  await x.until((run) => run.done >= 1);
  x.claude.close();
  await pause(60);
  x.claude = await x.open();
  const run = await x.ended();
  assert.deepEqual([run.state, run.done], ['done', 3]);
  const messages = [...x.fake.requests].filter((r) => r.raw.includes('"user.message"')).length;
  assert.equal(messages <= 2, true);
  for (let i = 0; i < 100 && x.fake.sessions.size; i++) await pause(10);
  assert.equal(x.fake.sessions.size, 0, 'Deleting the finished run is tried again');
});

test('Explains runs that cannot work', { skip }, async (t) => {
  const x = await setup(t);
  await x.add();
  const outcome = async (script, fail = null) => {
    x.fake.script = () => script;
    x.fake.fail = fail;
    assert.equal((await x.call('/start', { id: 'p1' })).status, 200);
    const { state, problem } = await x.ended();
    return [state, problem];
  };
  assert.deepEqual(await outcome([{ error: 'repository_not_found_error' }]), ['failed', 'repository']);
  assert.equal(x.fake.sessions.size, 1, 'A failed run stays available in the Claude account');
  assert.deepEqual(await outcome([{ stop: 'budget_reached' }]), ['stopped', 'budget']);
  assert.deepEqual(await outcome([{ stop: 'retries_exhausted' }]), ['failed', 'claude']);
  const denied = [401, { type: 'error', error: { type: 'authentication_error', message: 'no' } }];
  assert.deepEqual(await outcome([], () => denied), ['failed', 'key']);
});

test('Drafts scenarios for a developer', { skip }, async (t) => {
  const cases = [{ title: 'Sign in', scenarios: [{ title: 'Wrong password', steps: 'Type it', expected: 'An error' }] }];
  const x = await setup(t, {
    script: () => [{ tool: 'save_scenarios', input: { cases: [{ title: '', scenarios: [] }] } }, { tool: 'save_scenarios', input: { cases } }],
  });
  const body = { id: 'p1', kind: 'draft', repository, branch: '', type: 'website', name: 'Shop', focus: 'payments', arabic: true };
  assert.equal((await x.call('/start', { ...body, repository: 'https://gitlab.com/a/b' })).data.problem, 'repository');
  assert.equal((await x.call('/start', { ...body, branch: '../x' })).data.problem, 'repository');
  assert.equal((await x.call('/start', body)).status, 200);
  const run = await x.ended('draft');
  assert.deepEqual([run.state, run.cases], ['done', cases]);
  assert.equal(await x.store.get('p1'), null, 'Nothing is published');
  assert.match(x.fake.requests.find((r) => r.raw.includes('user.message')).raw, /payments[^]*Arabic/);
});
