// Follows a project from the developer to the QA tester and back, in a real Chrome browser.
// "npm run test:journey" runs only this test, with its own temporary database.
// SHOW_BROWSER=1 opens the windows and slows each step down, so you can watch.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import driver from '../mongo-driver.cjs';

const base = process.env.TEST_MONGODB_URI;
const chrome =
  process.env.CHROME_BIN ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(existsSync);
const visible = process.env.SHOW_BROWSER === '1';
const skip =
  (!base && 'Set TEST_MONGODB_URI, or run "npm run test:journey"') ||
  (!chrome && 'Install Chrome, or set CHROME_BIN') ||
  (typeof WebSocket === 'undefined' && 'Needs Node.js 22 or newer');
const host = '127.0.0.1';
const password = 'journey-password';

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  return port;
}

// Starts the app like the local Docker setup: behind a proxy that translates the HTTP address.
async function startApp(t) {
  const [port, front] = [await freePort(), await freePort()];
  const url = new URL(base);
  url.pathname = '/leapqa_test_' + randomUUID().slice(0, 8);
  const client = new driver.MongoClient(url.href);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(LEAP_QA_|MONGO|REDIS_|SMTP_|MAIL_|GOOGLE_|GITHUB_CLIENT)/i.test(key)) delete env[key];
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: {
      ...env,
      LEAP_QA_MODE: 'company',
      LEAP_QA_ORIGIN: 'https://localhost',
      LEAP_QA_PORT: String(port),
      LEAP_QA_SUPERADMINS: 'boss@company.test',
      LEAP_QA_EMAIL_DOMAINS: 'company.test',
      LEAP_QA_SIGNUP_CODE: 'off',
      LEAP_QA_NOTIFICATIONS: 'off',
      MONGODB_URI: url.href,
      SMTP_URL: 'smtp://127.0.0.1:1',
      MAIL_FROM: 'qa@company.test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (log += chunk));
  const site = 'http://localhost:' + front;
  const proxy = http.createServer((req, res) => {
    const headers = { ...req.headers, host: 'localhost' };
    if (headers.origin === site) headers.origin = 'https://localhost';
    const upstream = http.request({ host, port, path: req.url, method: req.method, headers }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  const closed = once(child, 'close');
  t.after(async () => {
    child.kill();
    await closed;
    proxy.close();
    proxy.closeAllConnections();
    await client.db().dropDatabase();
    await client.close();
  });
  proxy.listen(front, host);
  await once(proxy, 'listening');
  for (let n = 0; n < 200 && !log.includes('/qa') && child.exitCode === null; n++) await pause(50);
  assert.match(log, /\/qa/, log);
  return { site, db: client.db() };
}

async function startBrowser(t) {
  const profile = mkdtempSync(join(tmpdir(), 'leap-journey-'));
  const child = spawn(
    chrome,
    [
      ...(visible ? [] : ['--headless=new']),
      '--remote-debugging-port=0',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1300,900',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const closed = once(child, 'close');
  let socket;
  t.after(async () => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
    await Promise.race([closed, pause(5000)]);
    child.kill();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });
  const ready = join(profile, 'DevToolsActivePort');
  const address = () => (existsSync(ready) ? readFileSync(ready, 'utf8').split('\n') : []);
  for (let n = 0; n < 300 && !address()[1]; n++) await pause(100);
  assert.ok(address()[1], 'Chrome did not start');
  socket = new WebSocket('ws://' + host + ':' + address()[0] + address()[1].trim());
  await once(socket, 'open');
  const waiting = new Map();
  const listeners = [];
  let last = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const task = waiting.get(message.id);
    if (!task) return listeners.forEach((listen) => listen(message));
    waiting.delete(message.id);
    if (message.error) task.reject(Error(message.error.message));
    else task.resolve(message.result);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++last;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(Error('Chrome did not answer ' + method));
      }, 20000);
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return { send, listeners };
}

// Runs in the page. Finds visible elements by the text that people see.
function find(kind, text) {
  const shown = (el) => el.getClientRects().length > 0;
  const plain = (el) => (el.getAttribute('aria-label') || el.textContent).replace(/\s+/g, ' ').trim();
  // An open window covers the page behind it.
  const scope = [...document.querySelectorAll('[role="dialog"], dialog')].filter(shown).pop() || document;
  if (kind === 'field')
    return [...scope.querySelectorAll('label')]
      .filter((el) => shown(el) && plain(el).startsWith(text))
      .map((el) => el.control || el.querySelector('input, textarea, select'))[0];
  const all = [...scope.querySelectorAll('button, a, .segmented label')].filter(shown);
  return all.find((el) => plain(el) === text) || all.find((el) => plain(el).startsWith(text));
}

// Each person has a separate browser session, as if on their own computer.
async function person({ send, listeners }, site) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  const errors = [];
  listeners.push((event) => {
    if (event.sessionId !== sessionId) return;
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description);
    // For example, the warning about leaving with unsaved results. An open prompt blocks the page.
    if (event.method === 'Page.javascriptDialogOpening') {
      errors.push('Unexpected prompt: ' + event.params.type + ' ' + event.params.message);
      page('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    }
  });
  await page('Page.enable');
  await page('Runtime.enable');
  await page('Emulation.setLocaleOverride', { locale: 'en-US' });
  async function run(task, ...args) {
    const expression = `(${task})(${[find, ...args].map((x) => (typeof x === 'function' ? x : JSON.stringify(x))).join()})`;
    const { result, exceptionDetails } = await page('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description);
    return result.value;
  }
  async function until(what, task, ...args) {
    for (let n = 0; n < 150; n++) {
      // A page that is changing can interrupt the check, so ask again.
      const value = await run(task, ...args).catch(() => false);
      if (value) return value;
      await pause(100);
    }
    assert.fail('Timed out: ' + what + '\n' + (await run(() => document.body.innerText.slice(0, 1500))));
  }
  const step = () => (visible ? pause(900) : undefined);
  const sees = (text) => until('see "' + text + '"', (_, s) => document.body.innerText.includes(s), text);
  const focused = (id) => until('focus #' + id, (_, id) => document.activeElement?.id === id, id);
  const has = (kind, text) => run((find, kind, text) => !!find(kind, text), kind, text);
  async function click(text) {
    await step();
    await until(
      'click "' + text + '"',
      (find, text) => {
        const el = find('button', text);
        if (!el || el.disabled) return false;
        el.click();
        return true;
      },
      text,
    );
  }
  async function fill(label, text) {
    await step();
    await until(
      'fill "' + label + '"',
      (find, label) => {
        const el = find('field', label);
        if (!el || el.disabled) return false;
        el.focus();
        el.select?.();
        return document.activeElement === el;
      },
      label,
    );
    await page('Input.insertText', { text });
    const value = await run((find, label) => find('field', label)?.value, label);
    assert.equal(value, text, 'Typed into "' + label + '"');
  }
  async function choose(label, value) {
    await until(
      'choose "' + label + '"',
      (find, label, value) => {
        const el = find('field', label);
        if (!el) return false;
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return el.value === value;
      },
      label,
      value,
    );
  }
  async function attach(path) {
    const { result } = await page('Runtime.evaluate', { expression: 'document.querySelector("input[type=file]")' });
    await page('DOM.setFileInputFiles', { files: [path], objectId: result.objectId });
  }
  // A new page must replace the old one before the next step looks at it.
  async function go(path) {
    await step();
    await page('Runtime.evaluate', { expression: 'window.left = true' });
    await page('Page.navigate', { url: site + path });
    await until('open ' + path, () => !window.left && document.readyState === 'complete' && !!document.body.innerText.trim());
  }
  async function signUp(name, email, role) {
    await go('/qa');
    await click('Create an account');
    await fill('Full name', name);
    await fill('Work email', email);
    await click(role);
    await fill('Password', password);
    await click('Create account');
    await sees('Choose a project');
  }
  return { go, click, fill, choose, attach, sees, focused, has, signUp, errors };
}

test('A developer publishes a project, and a QA tester tests, submits and retests it', { skip, timeout: 240000 }, async (t) => {
  const { site, db } = await startApp(t);
  const browser = await startBrowser(t);
  const [boss, developer, tester] = [
    await person(browser, site),
    await person(browser, site),
    await person(browser, site),
  ];
  const projects = db.collection('projects');
  const latest = async () => (await projects.findOne({}, { sort: { updatedAt: -1 } })).project;
  // Autosave runs in the background, so wait for the database to catch up.
  async function stored(what, check) {
    for (let n = 0; n < 100; n++) {
      const project = await latest();
      if (check(project)) return project;
      await pause(100);
    }
    assert.fail('Not saved: ' + what + '\n' + JSON.stringify(await latest(), null, 1));
  }
  const statuses = ({ cases, results }) =>
    cases.flatMap((c) => c.scenarios).map((s) => results[s.id]?.status || 'untested');

  // Every stage continues from the one before, so the first failure skips the rest.
  let broken = false;
  const stage = (name, task) =>
    t.test(name, async (part) => {
      if (broken) return part.skip('An earlier stage failed');
      broken = true;
      await task();
      broken = false;
    });

  await stage('A new developer cannot publish until a superadmin approves', async () => {
    await boss.signUp('Boss', 'boss@company.test', 'QA Tester');
    await developer.signUp('Dana Developer', 'dana@company.test', 'Developer');
    assert.equal(await developer.has('button', 'Developer'), false);
    await boss.go('/users');
    await boss.sees('Wants Developer access');
    await boss.click('Approve');
    await developer.go('/developer');
    await developer.sees('Project details');
  });

  await stage('The developer creates a project and sends it to QA', async () => {
    await developer.click('Send to QA');
    await developer.sees('Complete the highlighted field before sending to QA.');
    // The page moves the cursor to the missing field shortly after the message.
    await developer.focused('name');
    await developer.fill('Project name', 'Online shop');
    await developer.choose('Project type', 'website');
    await developer.fill('Test website URL', 'https://shop.example.test');
    await developer.fill('Test username', 'demo');
    await developer.fill('Test password', 'demo-secret');
    await developer.click('Add use case');
    await developer.fill('Use case name', 'Checkout');
    await developer.fill('Scenario name', 'Pay by card');
    await developer.fill('Test steps', 'Open the cart\nPay with the test card');
    await developer.click('Save');
    await developer.sees('Complete the required fields.');
    await developer.fill('Expected result', 'The order is confirmed');
    await developer.click('Save');
    for (const [title, expected] of [
      ['رفض البطاقة', 'تظهر رسالة خطأ واضحة'],
      ['Refund', 'The money is returned'],
    ]) {
      await developer.click('Add scenario');
      await developer.fill('Scenario name', title);
      await developer.fill('Expected result', expected);
      await developer.click('Save');
      await developer.sees(title);
    }
    await developer.click('Send to QA');
    await developer.sees('is available in the QA project list.');
    const project = await latest();
    assert.deepEqual([project.name, project.owner, project.cases.length], ['Online shop', 'dana@company.test', 1]);
    assert.deepEqual(project.cases[0].scenarios.map((s) => s.title), ['Pay by card', 'رفض البطاقة', 'Refund']);
  });

  await stage('The tester finds the project but cannot use the developer page', async () => {
    await tester.signUp('Tariq Tester', 'tariq@company.test', 'QA Tester');
    await tester.sees('Online shop');
    assert.equal(await tester.has('button', 'Archive Online shop'), false);
    await tester.go('/developer');
    await tester.sees('You do not have access');
    await tester.go('/qa');
    await tester.click('Online shop');
    await tester.sees('0 of 3 scenarios tested');
    await tester.click('Test access');
    await tester.sees('https://shop.example.test');
    await tester.click('Close');
  });

  await stage('The tester records results and evidence, and must explain a failure', async () => {
    await tester.click('Passed');
    await tester.sees('1 of 3 scenarios tested');
    await tester.click('Next scenario');
    await tester.click('Failed');
    await tester.sees('Add a note or attach evidence for this result.');
    await tester.click('Next scenario');
    await tester.click('Blocked');
    await tester.fill('Tester notes', 'The refund page is offline');
    await tester.click('Submit results');
    await tester.sees('Complete testing first');
    await tester.sees('Missing evidence');
    await tester.click('Close');
    await tester.click('Previous scenario');
    await tester.fill('Tester notes', 'لا تظهر رسالة الخطأ');
    const folder = mkdtempSync(join(tmpdir(), 'leap-evidence-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, 'proof.txt'), 'No error message was shown.');
    await tester.attach(join(folder, 'proof.txt'));
    await tester.sees('proof.txt');
    const project = await stored('results and evidence', (p) => Object.values(p.results).some((r) => r.files.length && r.note));
    assert.deepEqual(statuses(project), ['passed', 'failed', 'blocked']);
    assert.equal(project.submittedAt, '');
    await tester.sees('All changes saved');
    // Results survive a reload.
    await tester.go('/qa?project=' + project.id);
    await tester.sees('3 of 3 scenarios tested');
  });

  let first;
  await stage('Submitting locks the results and records the real account', async () => {
    await tester.click('Submit results');
    await tester.fill('QA tester name', 'Someone Else');
    await tester.click('Submit results');
    await tester.sees('Tested by Someone Else (tariq@company.test)');
    first = await latest();
    assert.deepEqual([first.tester, first.submittedBy], ['Someone Else', 'tariq@company.test']);
    await tester.go('/qa?project=' + first.id);
    await tester.sees('Submitted by Someone Else (tariq@company.test)');
    assert.equal(await tester.has('button', 'Reset status'), false);
  });

  await stage('The developer reads the results', async () => {
    await developer.go('/dashboard');
    await developer.sees('Online shop');
    await developer.go('/qa?project=' + first.id);
    await developer.sees('Submitted by Someone Else (tariq@company.test)');
    await developer.click('SC-002');
    await developer.sees('لا تظهر رسالة الخطأ');
    await developer.sees('proof.txt');
  });

  await stage('The tester retests only what did not pass', async () => {
    await tester.click('New test run');
    await tester.click('Retest failed and blocked only');
    await tester.sees('1 of 3 scenarios tested');
    let second = await stored('the new run', (p) => p.id !== first.id);
    assert.deepEqual(statuses(second), ['passed', 'untested', 'untested']);
    // The run opens at the first scenario that still needs a result.
    await tester.click('Passed');
    await tester.sees('2 of 3 scenarios tested');
    await tester.click('Next scenario');
    await tester.click('Passed');
    await tester.sees('3 of 3 scenarios tested');
    await tester.click('Submit results');
    await tester.fill('QA tester name', 'Tariq Tester');
    await tester.click('Submit results');
    await tester.sees('Tested by Tariq Tester (tariq@company.test)');
    second = await latest();
    assert.deepEqual(statuses(second), ['passed', 'passed', 'passed']);
    assert.deepEqual(second.cases[0].scenarios.map((s) => !!second.results[s.id].carried), [true, false, false]);
    assert.deepEqual(await projects.findOne({ _id: first.id }).then((doc) => doc.project), first, 'The first report is unchanged');
  });

  await stage('No page reported a script error or an unexpected prompt', () => {
    assert.deepEqual([...boss.errors, ...developer.errors, ...tester.errors], []);
  });
});
