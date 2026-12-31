import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extname, join, resolve, sep } from 'node:path';
import { access, readFile, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { handle } from './api.mjs';
import { storagePath } from './storage-path.mjs';
import { createStore } from './store.mjs';
import { createMongoStore } from './mongo-store.mjs';
import { mongoTarget } from './mongo-target.mjs';
import { authSettings, createAuth } from './auth.mjs';
import { redisLogins } from './login-store.mjs';
import { createMailer, smtpUrl } from './mailer.mjs';
import { createNotifier } from './notify.mjs';
import { oauthSettings } from './oauth.mjs';
import { claudeSettings, createClaude } from './claude.mjs';

const env = process.env;
const mode = env.LEAP_QA_MODE || 'local';
const company = mode === 'company';
if (!['local', 'company'].includes(mode)) throw Error('LEAP_QA_MODE must be local or company.');
const port = Number(env.LEAP_QA_PORT || 8787);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Choose a port from 1024 to 65535.');
const host = env.LEAP_QA_HOST || '127.0.0.1';
if (host !== '127.0.0.1' && !(company && host === '0.0.0.0' && env.LEAP_QA_CONTAINER === '1')) {
  throw Error('Use 127.0.0.1. Only the isolated company container uses a wildcard bind.');
}
const local = 'http://127.0.0.1:' + port;
let origin = local;
if (company) {
  if (!env.LEAP_QA_ORIGIN) throw Error('Configure LEAP_QA_ORIGIN with the company HTTPS address.');
  const endpoint = new URL(env.LEAP_QA_ORIGIN);
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error('Use an HTTPS origin with no path or credentials.');
  origin = endpoint.origin;
}
const origins = new Map([[new URL(origin).host, origin]]);
if (!company) origins.set('localhost:' + port, 'http://localhost:' + port);
const base = fileURLToPath(new URL('./', import.meta.url));
const root = await realpath(join(base, 'public'));
async function openStorage() {
  // Legacy files are available only by explicit request, never after a database failure.
  if (env.LEAP_QA_STORAGE === 'files' && env.MONGODB_URI === undefined) {
    const folder = resolve(storagePath());
    const store = createStore(folder);
    const dataPath = await realpath(folder);
    if (dataPath === root || dataPath.startsWith(root + sep))
      throw Error('Keep private data outside the public directory.');
    const health = () => Promise.all(
      ['projects', 'evidence'].map((name) => access(join(dataPath, name), constants.R_OK | constants.W_OK)),
    );
    await health();
    return { ...store, health, close: async () => {}, description: 'Legacy files' };
  }
  if (env.LEAP_QA_STORAGE !== undefined && env.LEAP_QA_STORAGE !== 'mongodb')
    throw Error('Invalid storage settings. Use MongoDB or explicitly select files without MONGODB_URI.');
  const target = await mongoTarget();
  try {
    const store = await createMongoStore(target.uri);
    return {
      ...store,
      description: 'MongoDB',
      close: () => store.close().finally(target.close),
    };
  } catch (error) {
    await target.close();
    throw error;
  }
}
// Company mode requires sign-in unless a test or an external gateway explicitly turns it off.
const authMode = env.LEAP_QA_AUTH || (company ? 'on' : 'off');
if (!['on', 'off'].includes(authMode)) throw Error('LEAP_QA_AUTH must be on or off.');
if (authMode === 'on' && !company) throw Error('Sign-in requires company mode with an HTTPS origin.');
let settings, mailer, providers;
if (authMode === 'on') {
  settings = authSettings(env);
  // Without the code, anyone could claim an unregistered address, including a superadmin's.
  if (!settings.signupCode && !['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
    throw Error('LEAP_QA_SIGNUP_CODE=off works only with a localhost origin. Remove it on a real server.');
  mailer = createMailer(smtpUrl(env), env.MAIL_FROM);
  providers = oauthSettings(env, origin);
}
const claudeOptions = claudeSettings(env);
const db = await openStorage();
let auth = null;
let redis;
let notify;
if (settings) {
  try {
    if (!db.db) throw Error('Sign-in requires MongoDB storage.');
    if (env.REDIS_URL?.trim()) redis = await redisLogins(env.REDIS_URL.trim());
    auth = await createAuth(db.db, settings, mailer.sendCode, providers, redis);
    if (settings.notifications)
      notify = createNotifier({ contacts: auth.contacts, send: mailer.send, origin });
  } catch (error) {
    await db.close();
    throw error;
  }
}

let claude = null;
if (claudeOptions) {
  if (!db.db) console.log('Testing with Claude is off. It needs MongoDB storage.');
  else
    try {
      claude = await createClaude(claudeOptions, db, { onEnd: notify?.claude });
    } catch (error) {
      await Promise.all([db.close(), redis?.close()]);
      throw error;
    }
}

const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const assets = new Set([
  '/index.html',
  '/app.js',
  '/app.css',
  '/leapai.webp',
  '/leapai-light.webp',
  '/mark.png',
  '/red-hat-display.woff2',
  '/instrument-sans.woff2',
  '/source-code-pro.woff2',
  '/noto-arabic.woff2',
]);
const problem = (status, error) => Response.json({ error }, { status });
async function asset(pathname) {
  if (/^\/(?:developer\/?|qa\/?|users\/?|dashboard\/?)?$/.test(pathname)) pathname = '/index.html';
  if (!assets.has(pathname)) return problem(404, 'Not found');
  const path = await realpath(join(root, pathname));
  if (!path.startsWith(root + sep)) return problem(404, 'Not found');
  let data = await readFile(path);
  if (pathname === '/index.html' && claude)
    data = data.toString('utf8').replace('<html lang="en"', '<html data-claude="true" lang="en"');
  if (pathname === '/index.html' && company)
    data = data.toString('utf8').replace('lang="en">', 'lang="en" data-company="true"' + (auth ? ' data-auth="true" data-providers="' + Object.keys(providers).join(' ') + '">' : '>'));
  return new Response(data, { headers: { 'content-type': types[extname(pathname)] } });
}
async function route(req) {
  const { headers, method } = req;
  if (req.url === '/healthz' && ['GET', 'HEAD'].includes(method)) {
    try {
      await Promise.all([db.health(), redis?.health()]);
      return Response.json({ status: 'ok' });
    } catch {
      return problem(503, 'Storage unavailable');
    }
  }
  const site = origins.get(headers.host?.toLowerCase());
  if (!site || (headers.origin !== undefined && headers.origin !== site)) return problem(403, 'Forbidden');
  if (!req.url.startsWith('/') || req.url.startsWith('//')) return problem(404, 'Not found');
  const url = new URL(req.url, site);
  if (url.origin !== site) return problem(403, 'Forbidden');
  if (!url.pathname.startsWith('/api/'))
    return ['GET', 'HEAD'].includes(method) ? asset(url.pathname) : problem(405, 'Method not allowed');
  if (!['GET', 'POST'].includes(method)) return problem(405, 'Method not allowed');
  // Google and GitHub send the browser back from their own site. A state cookie protects that request.
  const callback = auth && method === 'GET' && /^\/api\/auth\/\w+\/callback$/.test(url.pathname);
  if (!callback && headers['sec-fetch-site'] && !['none', 'same-origin'].includes(headers['sec-fetch-site']))
    return problem(403, 'Forbidden');
  let account = null;
  if (auth) {
    account = await auth.session(headers.cookie);
    // Reject before reading the body. Only the sign-in routes are public.
    if (!account && !url.pathname.startsWith('/api/auth/')) return problem(401, 'session');
  }
  const options = { method, headers };
  if (method === 'POST') {
    if (headers.origin !== site || headers['x-leap-qa'] !== '1') return problem(403, 'Forbidden');
    // Sign-in requests are small, and strangers can send them.
    const limit = url.pathname.startsWith('/api/auth/')
      ? 16 * 1024
      : url.pathname.replace(/\/$/, '') === '/api/files'
        ? 10 * 1024 * 1024
        : 1700000;
    if (Number(headers['content-length']) > limit) return problem(413, 'Too large');
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > limit) return problem(413, 'Too large');
      chunks.push(chunk);
    }
    options.body = Buffer.concat(chunks);
  }
  const request = new Request(url, options);
  const handled = await auth?.handle(request, account);
  if (handled) return handled;
  if (claude && /^\/api\/claude(\/|$)/.test(url.pathname))
    return claude.handle(request, !auth || account.role !== 'user', account?.email);
  return handle(request, db, !auth || account.role !== 'user', {
    email: account?.email,
    notify: notify && ((event, project, summary) => notify.project(event, project, summary, account.email)),
  });
}
const server = createServer(async (req, res) => {
  try {
    const response = await route(req);
    for (const [key, value] of response.headers) if (key !== 'set-cookie') res.setHeader(key, value);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) res.setHeader('Set-Cookie', cookies);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (response.headers.get('content-type')?.startsWith('text/html')) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'self' about:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
      );
    }
    res.writeHead(response.status);
    if (req.method === 'HEAD' || !response.body) {
      res.end();
      return;
    }
    await pipeline(Readable.fromWeb(response.body), res);
  } catch (e) {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    console.error('Request failed:', e.code || e.name);
    res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'Request failed' }));
  }
});
// Removes evidence that no project uses. A failure is only logged, and the next run tries again.
async function cleanEvidence() {
  try {
    const removed = await db.cleanEvidence();
    if (removed) console.log('Removed unused evidence files: ' + removed);
  } catch (error) {
    if (!closing) console.error('Evidence cleanup failed:', error.code || error.name);
  }
}
let closing = false;
function closeStorage() {
  if (closing) return;
  closing = true;
  claude?.close();
  void Promise.all([db.close(), redis?.close()]).catch(() => {
    console.error('Unable to close storage cleanly.');
    process.exitCode = 1;
  });
}
server.once('close', closeStorage);
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? 'Port ' + port + ' is busy. If LeapAI QA is already running, use the existing window.'
      : 'Startup failed (' + e.code + '). Check the port and bind settings.',
  );
  process.exitCode = 1;
  if (!server.listening) closeStorage();
});
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
server.listen(port, host, async () => {
  console.log('LeapAI QA 1.2.0 | ' + mode);
  console.log('Developer  ' + origin + '/developer');
  console.log('QA Tester  ' + origin + '/qa');
  console.log('Storage    ' + db.description);
  console.log('Keep this window open. Press Ctrl+C to stop.');
  if (db.cleanEvidence) {
    void cleanEvidence();
    setInterval(cleanEvidence, 24 * 3600000).unref();
  }
  if (!company && process.platform === 'win32' && process.argv.includes('--open')) {
    const first = (await db.list()).length ? '/qa' : '/developer';
    const child = spawn(
      join(env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'),
      ['url.dll,FileProtocolHandler', origin + first],
      { stdio: 'ignore' },
    );
    child.on('error', () => console.log('Open ' + origin + first + ' manually.'));
    child.unref();
  }
});
