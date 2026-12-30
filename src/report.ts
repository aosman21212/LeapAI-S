import { emptyResult, formattedId, scenarios, statuses, type Project, type Status } from './model';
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

const fonts = [
  ['Red Hat Display', '300 900', '/red-hat-display.woff2'],
  ['Instrument Sans', '400 700', '/instrument-sans.woff2'],
  ['Source Code Pro', '200 900', '/source-code-pro.woff2'],
  ['Noto', '100 900', '/noto-arabic.woff2'],
];
// A saved file carries its own fonts, and the large Arabic one only when it is needed.
async function fontFaces(print: boolean, arabic: boolean) {
  const faces = fonts
    .filter(([name]) => arabic || name !== 'Noto')
    .map(async ([name, weight, path]) => {
      const src = print ? new URL(path, location.href).href : await embed(path, 'font/woff2');
      return `@font-face{font-family:'${name}';font-weight:${weight};src:url(${src}) format('woff2')}`;
    });
  return (await Promise.all(faces)).join('\n');
}

// The same shapes as the status icons in the app.
const shapes: Record<Status, string> = {
  passed: '<path d="m8.5 12.5 2.5 2.5 5-5.5"/>',
  failed: '<path d="m9 9 6 6m0-6-6 6"/>',
  blocked: '<path d="M8 12h8"/>',
  untested: '',
};
const icon = (status: Status) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/>${shapes[status]}</svg>`;

// Follows desgin/leapai_design_system.md, always in light colors.
const style = `
:root{--blue:#255891;--deep:#004077;--ink:#1a1c20;--muted:#424750;--line:#c2c6d1;--low:#f3f3f9;
--display:'Red Hat Display',Noto,Arial,sans-serif;--body:'Instrument Sans',Noto,Arial,sans-serif;--mono:'Source Code Pro',Consolas,monospace}
*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
html{background:#f9f9fe;color:var(--ink);font:15px/1.5 var(--body)}
[dir=rtl]{line-height:1.7}
body{max-width:960px;margin:0 auto;padding:32px;overflow-wrap:anywhere}
h1,h2,h3,h4,p,dl,dd,ol,figure{margin:0;padding:0}
h1,h2,h3{font-family:var(--display);line-height:1.3;text-wrap:balance}
p{white-space:pre-wrap}
.cover{background:var(--blue);color:#fff;border-radius:12px;padding:28px 32px}
.brand{display:flex;align-items:center;justify-content:space-between;gap:16px;font-weight:600}
.brand img{width:116px;height:auto;display:block}
h1{font-size:34px;font-weight:700;margin:32px 0 20px}
.meta{display:flex;flex-wrap:wrap;gap:12px 40px}
.meta dt{font-size:13px;color:#d4e3ff}.meta dd{font-weight:600}
.result{padding:32px 0 8px}
.result h2{font-size:28px;font-weight:700}
.track{display:flex;gap:4px;height:28px;margin:16px 0 14px}
.track span{min-width:6px;border-radius:4px}
.track .passed{background:#4ea878}.track .failed{background:#ba1a1a}.track .blocked{background:#b86e01}
.track .untested{background:#ededf7;border:1px solid var(--line)}
.tallies{display:flex;flex-wrap:wrap;gap:8px 28px}
.tallies div{display:flex;align-items:center;gap:6px;font-weight:600}
.tallies dd{font-variant-numeric:tabular-nums}
svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.status{display:inline-flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap}
.passed{color:#1b6e46}.failed{color:#93000a}.blocked{color:#845000}.untested{color:var(--muted)}
.pill{padding:3px 12px 3px 8px;border-radius:99px;font-size:14px}
[dir=rtl] .pill{padding:3px 8px 3px 12px}
.pill.passed{background:#e6f5ec}.pill.failed{background:#ffdad6}.pill.blocked{background:#fff0d6}.pill.untested{background:#ededf7}
.id{font:500 13px/1.5 var(--mono);color:#00315d;white-space:nowrap}
.part{font-size:22px;font-weight:700;margin:36px 0 12px}
.issues{list-style:none;border:1px solid var(--line);border-radius:12px;background:#fff}
.issues li{display:grid;grid-template-columns:72px 1fr auto;gap:4px 16px;align-items:start;padding:14px 20px}
.issues .id{justify-self:start}
.issues li+li{border-top:1px solid var(--line)}
.issues a{color:var(--ink);font-weight:600;text-decoration:none}.issues a:hover{text-decoration:underline}
.issues p{color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:10px 12px;text-align:center;border-bottom:1px solid var(--line)}
th:first-child,td:first-child{text-align:start;padding-inline-start:0}
thead th{font-size:13px;color:var(--muted);font-weight:600}tbody th{font-weight:600}
.zero{color:#727781}
.case{display:flex;align-items:baseline;justify-content:space-between;gap:16px;margin:32px 0 12px}
.case h3{font-size:19px;font-weight:700}.case span{color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
article{border:1px solid var(--line);border-radius:12px;background:#fff;padding:20px 24px;margin-bottom:12px}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px}
article h4{font:600 17px/1.4 var(--body);margin-top:8px}
[dir=rtl] article h4{line-height:1.7}
.carried{font-size:13px;color:var(--muted)}
.label{font-size:13px;font-weight:600;color:var(--muted);margin-bottom:2px}
.block{margin-top:14px}
ol.steps{list-style-position:outside;padding-inline-start:22px}
.steps li{padding-inline-start:4px}.steps li::marker{color:var(--muted);font-variant-numeric:tabular-nums}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
.compare>div{border-radius:8px;padding:12px 16px;background:var(--low)}
.compare>.expected{background:#ebf1ff}.compare>.only{grid-column:1/-1}
.files{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start}
.files.one{grid-template-columns:1fr}
figure img{display:block;max-width:100%;max-height:480px;object-fit:contain;border:1px solid var(--line);border-radius:8px;margin-bottom:6px}
figcaption{font-size:13px;color:var(--muted)}figcaption a{color:var(--deep);text-underline-offset:3px}
footer{margin-top:32px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:14px}
@media screen and (max-width:640px){body{padding:16px}.cover{padding:20px}h1{font-size:26px}.result h2{font-size:24px}
.compare,.files{grid-template-columns:1fr}article{padding:16px}
.issues li{grid-template-columns:1fr auto;padding:14px 16px}.issues li>div{grid-column:1/-1;grid-row:2}th,td{padding:8px 4px}}
@page{size:A4;margin:14mm 14mm 16mm;@bottom-center{content:counter(page) " / " counter(pages);font:9pt Arial,sans-serif;color:#424750}}
@media print{html{background:#fff;font-size:10pt}body{max-width:none;padding:0}
.cover{padding:7mm 8mm}h1{font-size:23pt;margin:9mm 0 5mm}.result{padding-top:8mm}.result h2{font-size:18pt}
.part{font-size:15pt;margin-top:9mm}.case{margin-top:7mm}.case h3{font-size:13pt}
article{padding:4.5mm 5mm;margin-bottom:3.5mm}article h4{font-size:11.5pt}
.label,.carried,.id,.meta dt,figcaption,thead th{font-size:9pt}.pill{font-size:9.5pt}
figure img{max-height:95mm}.files.one img{max-height:100mm}
.cover,.result,.compare>div,.issues li,figure,tr,footer,.row{break-inside:avoid}
article.short{break-inside:avoid}
.part,.case,.row,article h4,.label{break-after:avoid}figcaption a{color:inherit;text-decoration:none}}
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
    await win.document.fonts.ready;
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
    t('Tested by Claude', 'اختبره Claude'),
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
      r.claude ? t('Yes, checked by the tester', 'نعم، وراجعه المختبِر') : '',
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
  const print = mode === 'print';
  const logo = await embed('/leapai-light.webp', 'image/webp');
  const counts = { passed: 0, failed: 0, blocked: 0, untested: 0 };
  const pill = (status: Status) =>
    `<span class="status pill ${status}">${icon(status)}${labels[status]}</span>`;
  const label = (text: string) => `<div class="label">${text}</div>`;
  const sections: string[] = [],
    issues: string[] = [],
    rows: string[] = [];
  let n = 0;
  for (const group of project.cases) {
    const own = { passed: 0, failed: 0, blocked: 0, untested: 0 };
    const articles: string[] = [];
    for (const scenario of group.scenarios) {
      const result = project.results[scenario.id] || emptyResult;
      const { status, note } = result;
      if (!statuses.includes(status)) throw new Error('Invalid scenario result');
      counts[status]++;
      own[status]++;
      const id = formattedId(n++);
      let files = '';
      for (const file of result.files) files += await attachment(file, print, ar);
      const steps = scenario.steps
        .split('\n')
        .map((step) => step.trim())
        .filter(Boolean);
      if (status === 'failed' || status === 'blocked')
        issues.push(`<li><span class="id" dir="ltr">${id}</span>
          <div><a href="#${id}" dir="auto">${esc(scenario.title)}</a>${note.trim() ? `<p dir="auto">${esc(note.trim())}</p>` : ''}</div>
          ${pill(status)}</li>`);
      // Long scenarios and pictures may continue on the next page. The others stay in one piece.
      const short = !files && scenario.steps.length + scenario.expected.length + note.length < 1200;
      articles.push(`<article id="${id}"${short ? ' class="short"' : ''}>
        <div class="row"><span class="id" dir="ltr">${id}</span>${pill(status)}</div>
        <h4 dir="auto">${esc(scenario.title)}</h4>
        ${result.carried ? `<div class="carried">${t('Kept from the previous test run', 'نتيجة محفوظة من الجولة السابقة')}</div>` : ''}
        ${result.claude ? `<div class="carried">${t('Tested by Claude, checked by the tester', 'اختبره Claude وراجعه المختبِر')}</div>` : ''}
        ${steps.length ? `<div class="block">${label(t('Test steps', 'خطوات الاختبار'))}<ol class="steps">${steps.map((step) => `<li><bdi>${esc(step)}</bdi></li>`).join('')}</ol></div>` : ''}
        <div class="compare">
          <div class="expected${note.trim() ? '' : ' only'}">${label(t('Expected result', 'النتيجة المتوقعة'))}<p dir="auto">${esc(scenario.expected)}</p></div>
          ${note.trim() ? `<div>${label(t('Tester notes', 'ملاحظات المختبِر'))}<p dir="auto">${esc(note)}</p></div>` : ''}
        </div>
        ${files ? `<div class="block">${label(t('Evidence', 'أدلة الاختبار'))}<div class="files${result.files.length === 1 ? ' one' : ''}">${files}</div></div>` : ''}
      </article>`);
    }
    const passed = `${t('Passed', 'ناجح')} ${own.passed} / ${group.scenarios.length}`;
    sections.push(
      `<div class="case"><h3><bdi>${esc(group.title)}</bdi></h3><span>${passed}</span></div>${articles.join('')}`,
    );
    rows.push(
      `<tr><th scope="row"><bdi>${esc(group.title)}</bdi></th>${statuses.map((s) => `<td class="${own[s] ? s : 'zero'}">${own[s]}</td>`).join('')}</tr>`,
    );
  }
  const meta = (k: string, v: string) => `<div><dt>${k}</dt><dd><bdi>${esc(v)}</bdi></dd></div>`;
  const body = `<header class="cover">
      <div class="brand"><img src="${logo}" alt="LeapAI"><span>${title}</span></div>
      <h1 dir="auto">${esc(project.name)}</h1>
      <dl class="meta">${meta(t('Project type', 'نوع المشروع'), kindText(ar)[project.type])}
        ${meta(t('Tested by', 'المختبِر'), project.tester)}${meta(t('Submitted', 'تاريخ التسليم'), date)}
        ${project.submittedBy ? meta(t('Signed-in account', 'الحساب المستخدم'), project.submittedBy) : ''}</dl>
    </header>
    <main><section class="result">
      <h2>${t(`${counts.passed} of ${n} scenarios passed`, `السيناريوهات الناجحة: ${counts.passed} من ${n}`)}</h2>
      <div class="track" aria-hidden="true">${statuses.map((s) => (counts[s] ? `<span class="${s}" style="flex:${counts[s]}"></span>` : '')).join('')}</div>
      <dl class="tallies">${statuses.map((s) => `<div class="${s}"><dt class="status">${icon(s)}${labels[s]}</dt><dd>${counts[s]}</dd></div>`).join('')}</dl>
    </section>
    ${issues.length ? `<h2 class="part">${t('Needs attention', 'يحتاج إلى متابعة')}</h2><ol class="issues">${issues.join('')}</ol>` : ''}
    ${
      rows.length > 1
        ? `<h2 class="part">${t('Results by use case', 'النتائج حسب حالة الاستخدام')}</h2>
      <table><thead><tr><th scope="col">${t('Use case', 'حالة الاستخدام')}</th>${statuses.map((s) => `<th scope="col">${labels[s]}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`
        : ''
    }
    <h2 class="part">${t('All scenarios', 'كل السيناريوهات')}</h2>
    ${sections.join('')}</main>
    <footer>${t('Submitted by', 'قدّم التقرير')} <strong><bdi>${esc(project.tester)}</bdi></strong> · <bdi>${esc(date)}</bdi></footer>`;
  const faces = await fontFaces(print, ar || /[\u0600-\u06ff]/.test(body));
  const html = `<!doctype html><html lang="${t('en', 'ar')}" dir="${t('ltr', 'rtl')}"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src ${print ? location.origin : 'data:'}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <title>${esc(project.name)} — ${title} — ${esc(project.tester)}</title><style>${faces}${style}</style></head><body>
    ${body}
    </body></html>`;
  if (print) return printDocument(html);
  save(project, html, 'text/html', '.html');
}
