// Container entry point. Runs the server. If it cannot start, shows the reason in the browser
// for a short time instead of leaving the proxy with "HTTP ERROR 502", then exits so Docker retries.
import { createServer } from 'node:http';

const env = process.env;
const seconds = 30;
const apply = 'docker compose up -d --build';
const log = 'docker compose logs --tail 30 qa';

// The page shows only the texts below, never the error itself, which could contain an address or password.
const problems = [
  {
    match: /^MongoDB startup failed|^MONGODB_URI|^Set MONGODB_URI/,
    lines: ['COMPOSE_PROFILES=mongo', 'MONGODB_URI=mongodb://mongo:27017/leapai_qa'],
    en: 'The app cannot connect to MongoDB. To use the database that comes with the app, set these lines:',
    ar: 'لا يستطيع التطبيق الاتصال بقاعدة بيانات MongoDB. لاستخدام القاعدة المرفقة مع التطبيق، اضبط هذه الأسطر:',
  },
  {
    match: /^Could not connect to Redis|^REDIS_URL/,
    lines: ['REDIS_URL=redis://redis:6379'],
    en: 'The app cannot connect to Redis. To use the one that comes with the app, set this line:',
    ar: 'لا يستطيع التطبيق الاتصال بخدمة Redis. لاستخدام الخدمة المرفقة مع التطبيق، اضبط هذا السطر:',
  },
  {
    match: /^Set LEAP_QA_SUPERADMINS/,
    lines: ['LEAP_QA_SUPERADMINS=you@example.com'],
    en: 'The Superadmin email is missing or not valid. Set this line to your own email:',
    ar: 'بريد المشرف العام غير موجود أو غير صحيح. اكتب بريدك في هذا السطر:',
  },
  {
    match: /^Set SMTP_URL/,
    lines: ['SMTP_URL=smtp://mailpit:1025', 'MAIL_FROM=LeapAI QA <qa@example.com>'],
    en: 'The mail settings are missing or not valid. The app needs both lines, even when you do not use email:',
    ar: 'إعدادات البريد غير موجودة أو غير صحيحة. يحتاج التطبيق إلى السطرين حتى إن لم تستخدم البريد:',
  },
  {
    match: /^LEAP_QA_EMAIL_DOMAINS/,
    lines: ['LEAP_QA_EMAIL_DOMAINS=example.com'],
    en: 'The list of email domains is not valid. Use domains separated by commas, or leave it empty:',
    ar: 'قائمة نطاقات البريد غير صحيحة. اكتب النطاقات مفصولة بفواصل، أو اترك السطر فارغًا:',
  },
  {
    match: /^LEAP_QA_(SIGNUP_CODE|SIGNIN_CODE|NOTIFICATIONS) must be/,
    lines: ['LEAP_QA_SIGNUP_CODE=off', 'LEAP_QA_SIGNIN_CODE=off', 'LEAP_QA_NOTIFICATIONS=off'],
    en: 'These settings accept only on or off:',
    ar: 'هذه الإعدادات تقبل on أو off فقط:',
  },
  {
    match: /^LEAP_QA_SESSION_MINUTES/,
    lines: ['LEAP_QA_SESSION_MINUTES=15'],
    en: 'The sign-out time is not valid. Use a whole number of minutes from 5 to 720:',
    ar: 'مدة تسجيل الخروج غير صحيحة. اكتب عدد الدقائق من 5 إلى 720:',
  },
  {
    match: /^Set both (GOOGLE|GITHUB)_/,
    lines: ['GOOGLE_CLIENT_ID=', 'GOOGLE_CLIENT_SECRET=', 'GITHUB_CLIENT_ID=', 'GITHUB_CLIENT_SECRET='],
    en: 'Google or GitHub sign-in is only half set up. Fill in both the ID and the secret, or leave both empty:',
    ar: 'إعداد الدخول عبر Google أو GitHub غير مكتمل. املأ المعرّف والمفتاح السري معًا، أو اتركهما فارغين:',
  },
];

function isLocal() {
  try {
    return ['localhost', '127.0.0.1'].includes(new URL(env.LEAP_QA_ORIGIN).hostname);
  } catch {
    return false;
  }
}

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const code = (lines) => '<pre dir="ltr">' + lines.map(escape).join('\n') + '</pre>';

function page(problem, local) {
  let en, ar;
  if (!local) {
    // A real server does not tell visitors what is wrong with it.
    en = '<p>Please try again later. If you manage this server, check the app\'s log.</p>';
    ar = '<p>حاول مرة أخرى لاحقًا. إذا كنت تدير هذا الخادم، فراجع سجل التطبيق.</p>';
  } else if (problem) {
    en = `<p>${problem.en}</p>${code(problem.lines)}<p>Edit the <b>.env</b> file in the project folder, then run:</p>${code([apply])}`;
    ar = `<p>${problem.ar}</p>${code(problem.lines)}<p>عدّل ملف <b dir="ltr">.env</b> في مجلد المشروع، ثم شغّل:</p>${code([apply])}`;
  } else {
    en = `<p>The reason is in the app's log. To read it, run this in the project folder:</p>${code([log])}`;
    ar = `<p>السبب موجود في سجل التطبيق. لقراءته، شغّل هذا الأمر في مجلد المشروع:</p>${code([log])}`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5"><title>LeapAI QA could not start</title><style>
body{margin:0;background:#f6f8fc;color:#191b22;font:16px/1.5 'Instrument Sans',Arial,sans-serif}
main{max-width:640px;margin:0 auto;padding:48px 24px}
section+section{margin-top:32px;padding-top:32px;border-top:1px solid #e1e5ef}
h1,h2{margin:0 0 12px;font-size:24px;line-height:32px}
pre{margin:12px 0;padding:12px 16px;overflow-x:auto;background:#fff;border:1px solid #e1e5ef;border-radius:8px;font:14px/1.6 Consolas,monospace;text-align:left}
.note{color:#424753}
</style></head><body><main>
<section><h1>LeapAI QA could not start</h1>${en}<p class="note">This page reloads by itself.</p></section>
<section lang="ar" dir="rtl"><h2>تعذّر تشغيل LeapAI QA</h2>${ar}<p class="note">تُحدَّث هذه الصفحة تلقائيًا.</p></section>
</main></body></html>`;
}

function showProblem(error) {
  const message = error instanceof Error ? error.message : '';
  const problem = problems.find(({ match }) => match.test(message));
  if (error?.code === 'ERR_INVALID_URL') console.error('Startup failed: LEAP_QA_ORIGIN is not a valid address.');
  else console.error('Startup failed:', problem ? message : error?.stack || error?.name);

  const html = page(problem, isLocal());
  const port = Number(env.LEAP_QA_PORT);
  const server = createServer((req, res) => {
    const headers = { 'cache-control': 'no-store', 'retry-after': '5', 'x-content-type-options': 'nosniff' };
    if (req.url === '/healthz' || req.url.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(503, { ...headers, 'content-type': 'application/json' });
      res.end('{"error":"The app could not start"}');
      return;
    }
    res.writeHead(503, {
      ...headers,
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : html);
  });
  server.on('error', () => process.exit(1));
  server.listen(port >= 1024 && port <= 65535 ? port : 8787, env.LEAP_QA_HOST === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1');
  setTimeout(() => process.exit(1), seconds * 1000);
}

try {
  await import('./server.mjs');
} catch (error) {
  showProblem(error);
}
