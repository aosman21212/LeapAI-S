import { emptyResult, formattedId, scenarios, statuses, type Project } from './model';
import { dateLocale, kindText, statusText } from './shared';
import { toCsv } from './spreadsheet';

type Evidence = NonNullable<Project['results'][string]>['files'][number];

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function safeName(s: string) {
  return s
    .replace(/[\u0000-\u001f\u202a-\u202e<>:"/\\|?*]/g, '-')
    .trim()
    .slice(0, 180);
}

// Never place a live file URL, a test account or arbitrary MIME types in an exported document.
async function embed(src: string, mime: string) {
  const url = new URL(src, location.href);
  if (url.protocol !== 'data:' && url.origin !== location.origin)
    throw new Error('Unexpected attachment origin');
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) throw new Error('Could not load a report attachment');
  const bytes = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(bytes.slice(0, bytes.size, mime));
  });
}

async function attachment(file: Evidence, print: boolean, ar: boolean) {
  const image = /^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type);
  const data = image || !print ? await embed(file.url, image ? file.type : 'application/octet-stream') : '';
  const label = '<bdi>' + esc(file.name) + '</bdi>';
  const caption = print
    ? label
    : `<a download="${esc(safeName(file.name))}" href="${data}">${ar ? 'تنزيل' : 'Download'} ${label}</a>`;
  return `<figure>${image ? `<img src="${data}" alt="${esc(file.name)}">` : ''}<figcaption>${caption}</figcaption></figure>`;
}

const style = `
*{box-sizing:border-box}
html{background:#f3f6fa;color:#172c46;font:16px/1.55 Arial,Tahoma,sans-serif}
body{max-width:940px;margin:24px auto;background:white;padding:4%;overflow-wrap:anywhere}
header,.row,.stats{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{padding-bottom:16px;border-bottom:3px solid #255891;color:#255891;font-weight:bold;font-size:18px}
header img{width:108px}h1{line-height:1.25;margin:24px 0 16px;font-size:2em}
.meta{display:grid;grid-template-columns:1fr 1fr 1.5fr;gap:12px}
small,.id,figcaption{font-size:.86em;color:#566980}
small{display:block;margin-bottom:2px}.id{color:#004077;font-weight:bold}
.stats{border-block:1px solid #d7e0ea;padding:14px 0;margin-top:20px;flex-wrap:wrap}
.stats b{font-size:1.35em}.stats span{margin-inline-start:6px}
.passed{color:#1b6e46}.failed{color:#93000a}.blocked{color:#965800}.untested{color:#424750}
h2{font-size:1.3em;margin:30px 0 12px;padding-inline-start:10px;border-inline-start:4px solid #dd9529}
article{border:1px solid #d7e0ea;border-radius:10px;padding:18px;margin:0 0 14px}
h3{margin:6px 0;font-size:1.1em}h4{font-size:.94em;margin:10px 0 0;color:#475e78}
p{white-space:pre-wrap;margin:1px 0}figure{margin:8px 0 0}
figure img{display:block;max-width:100%;max-height:135mm;object-fit:contain;margin-bottom:5px}
a{color:#0762a6;text-underline-offset:3px}
footer{margin-top:26px;border-top:1px solid #d7e0ea;padding-top:14px;color:#475e78;font-size:.93em}
@media screen and (max-width:640px){body{margin:0}.meta{grid-template-columns:1fr}.stats{display:grid;grid-template-columns:1fr 1fr}}
@page{size:A4;margin:15mm}
@media print{html{background:white;font-size:11pt}body{margin:0;padding:0;max-width:none}
header img{width:26mm}article,.meta,.stats,figure,footer{break-inside:avoid}
article{padding:4mm}h2,h3,h4,.row{break-after:avoid}h2{margin-top:6mm}a{color:inherit;text-decoration:none}}
`;

async function printDocument(html: string) {
  // An iframe keeps the workspace intact and doesn't require opening a pop-up after a network request.
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-1200px;top:0;width:850px;height:1100px;border:0';
  try {
    await new Promise<void>((resolve, reject) => {
      frame.onload = () => resolve();
      frame.onerror = () => reject(new Error('Unable to open report'));
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    const win = frame.contentWindow;
    if (!win) throw new Error('Unable to open report');
    win.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 500), { once: true });
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 300000);
  } catch (e) {
    frame.remove();
    throw e;
  }
}

export function download(name: string, content: string, type: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function save(project: Project, content: string, type: string, extension: string) {
  const name = safeName(`${project.name.slice(0, 65)} - QA - ${project.tester.slice(0, 50)}`);
  download(name + extension, content, type);
}

// Like the report, the spreadsheet never includes the test account.
export function exportCsv(project: Project, ar: boolean) {
  if (!project.submittedAt || !project.tester.trim()) throw new Error('Submit results before exporting');
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const header = [
    t('ID', 'المعرّف'),
    t('Use case', 'حالة الاستخدام'),
    t('Scenario', 'السيناريو'),
    t('Test steps', 'خطوات الاختبار'),
    t('Expected result', 'النتيجة المتوقعة'),
    t('Status', 'الحالة'),
    t('Kept from the previous run', 'من الجولة السابقة'),
    t('Tester notes', 'ملاحظات المختبِر'),
    t('Evidence', 'أدلة الاختبار'),
    t('Tested by', 'المختبِر'),
    t('Signed-in account', 'الحساب المستخدم'),
    t('Submitted (UTC)', 'تاريخ التسليم (UTC)'),
  ];
  const rows = scenarios(project).map((s, i) => {
    const r = project.results[s.id] || emptyResult;
    return [
      formattedId(i),
      s.group.title,
      s.title,
      s.steps,
      s.expected,
      statusText(ar)[r.status],
      r.carried ? t('Yes', 'نعم') : '',
      r.note,
      r.files.map((f) => f.name).join('\n'),
      project.tester,
      project.submittedBy || '',
      project.submittedAt.slice(0, 16).replace('T', ' '),
    ];
  });
  save(project, toCsv([header, ...rows]), 'text/csv', '.csv');
}

export async function exportReport(project: Project, ar: boolean, mode: 'print' | 'html'): Promise<void> {
  if (!project.submittedAt || !project.tester.trim()) throw new Error('Submit results before exporting');
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const labels = statusText(ar);
  const title = t('QA test report', 'تقرير اختبار الجودة');
  const date = new Date(project.submittedAt).toLocaleString(dateLocale(ar), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  const logo = await embed('/leapai.webp', 'image/webp');
  const counts = { passed: 0, failed: 0, blocked: 0, untested: 0 };
  const field = (label: string, value: string) =>
    value ? `<h4>${label}</h4><p dir="auto">${esc(value)}</p>` : '';
  const sections: string[] = [];
  let n = 0;
  for (const group of project.cases) {
    sections.push(`<h2><bdi>${esc(group.title)}</bdi></h2>`);
    for (const scenario of group.scenarios) {
      const result = project.results[scenario.id];
      const status = result?.status ?? 'untested';
      if (!statuses.includes(status)) throw new Error('Invalid scenario result');
      counts[status]++;
      let files = '';
      for (const file of result?.files ?? []) files += await attachment(file, mode === 'print', ar);
      sections.push(`<article>
        <div class="row"><span class="id" dir="ltr">SC-${String(++n).padStart(3, '0')}</span><strong class="${status}">${labels[status]}</strong></div>
        <h3 dir="auto">${esc(scenario.title)}</h3>
        ${field(t('Test steps', 'خطوات الاختبار'), scenario.steps)}
        ${field(t('Expected result', 'النتيجة المتوقعة'), scenario.expected)}
        ${result?.carried ? `<small>${t('Kept from the previous test run', 'نتيجة محفوظة من الجولة السابقة')}</small>` : ''}
        ${field(t('Tester notes', 'ملاحظات المختبِر'), result?.note ?? '')}
        ${files ? `<h4>${t('Evidence', 'أدلة الاختبار')}</h4>${files}` : ''}
      </article>`);
    }
  }
  const meta = (k: string, v: string) => `<div><small>${k}</small><bdi>${esc(v)}</bdi></div>`;
  const html = `<!doctype html><html lang="${t('en', 'ar')}" dir="${t('ltr', 'rtl')}"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <title>${esc(project.name)} — ${title} — ${esc(project.tester)}</title><style>${style}</style></head><body>
    <header><img src="${logo}" alt="LeapAI"><span>${title}</span></header>
    <h1 dir="auto">${esc(project.name)}</h1>
    <div class="meta">${meta(t('Project type', 'نوع المشروع'), kindText(ar)[project.type])}
      ${meta(t('Tested by', 'المختبِر'), project.tester)}${meta(t('Submitted', 'تاريخ التسليم'), date)}
      ${project.submittedBy ? meta(t('Signed-in account', 'الحساب المستخدم'), project.submittedBy) : ''}</div>
    <div class="stats"><div><b>${n}</b><span>${t('Scenarios', 'السيناريوهات')}</span></div>
      ${statuses.map((s) => `<div class="${s}"><b>${counts[s]}</b><span>${labels[s]}</span></div>`).join('')}</div>
    ${sections.join('')}
    <footer>${t('Submitted by', 'قدّم التقرير')} <strong><bdi>${esc(project.tester)}</bdi></strong> · <bdi>${esc(project.name)}</bdi> · <bdi>${esc(date)}</bdi></footer>
    </body></html>`;
  if (mode === 'print') return printDocument(html);
  save(project, html, 'text/html', '.html');
}
