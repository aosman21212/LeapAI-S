import { useContext, useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, RotateCcw, Search, Sparkles, Square } from 'lucide-react';
import { openScenarios, uid, validCode, type Code, type Project, type UseCase } from './model';
import { Language, Modal, useText } from './shared';

// The server adds this mark when the Claude key and the GitHub token are set.
export const claudeOn = document.documentElement.dataset.claude === 'true';
// One run covers at most this many scenarios. The server uses the same number.
const maxScenarios = 50;

type Kind = 'test' | 'draft';
type Run = {
  running: boolean;
  stopping: boolean;
  state: 'running' | 'done' | 'stopped' | 'failed';
  problem: string;
  evidenceFailed: boolean;
  done: number;
  total: number;
  cost: number | null;
  cases?: { title: string; scenarios: { title: string; steps: string; expected: string }[] }[];
};
async function send(path: string, body?: object) {
  const res = await fetch('/api/claude' + path, {
    cache: 'no-store',
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Leap-QA': '1' },
      body: JSON.stringify(body),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Error(data?.problem || (res.status === 401 ? 'session' : 'connection'));
  return data;
}
// Loads the latest run and follows it while it works.
function useRun(id: string, kind: Kind) {
  const [run, setRun] = useState<Run | null>(null),
    [limit, setLimit] = useState(0),
    [loaded, setLoaded] = useState(false),
    [problem, setProblem] = useState('');
  const running = !!run?.running;
  useEffect(() => {
    let valid = true;
    async function load() {
      try {
        const data = await send(`?kind=${kind}&id=${id}`);
        if (!valid) return;
        setRun(data.run);
        setLimit(data.limit);
        setLoaded(true);
        setProblem('');
      } catch (e) {
        if (valid) setProblem((e as Error).message);
      }
    }
    if (!loaded) void load();
    const timer = running || !loaded ? setInterval(load, 3000) : undefined;
    return () => {
      valid = false;
      clearInterval(timer);
    };
  }, [id, kind, running, loaded]);
  async function act(action: 'start' | 'stop', more?: object) {
    setProblem('');
    try {
      setRun(await send('/' + action, { id, kind, ...more }));
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      return false;
    }
  }
  return { run, running, limit, loaded, problem, act };
}
function useProblem() {
  const t = useText();
  return (code: string) =>
    ({
      session: t('Your session ended. Sign in again.', 'انتهت جلستك. سجّل الدخول مرة أخرى.'),
      connection: t('Could not reach Claude. Try again later.', 'تعذّر الوصول إلى Claude. حاول لاحقًا.'),
      running: t('Claude is already working on this project. Reload the page.', 'يعمل Claude على هذا المشروع الآن. حدّث الصفحة.'),
      month: t(
        'The monthly spending limit for Claude is reached. Ask your superadmin.',
        'بلغ الإنفاق على Claude الحد الشهري. تواصل مع المشرف العام.',
      ),
      repository: t(
        'Claude could not open the code. Check the GitHub address, the branch and the access token.',
        'تعذّر على Claude فتح الكود. تحقق من رابط GitHub والفرع ورمز الوصول.',
      ),
      missing: t(
        'The GitHub repository was not found, or the access token cannot read it. Check the address, or ask your superadmin to give the token access.',
        'لم يُعثر على مستودع GitHub أو لا يستطيع رمز الوصول قراءته. تحقق من الرابط، أو اطلب من المشرف العام منح الرمز صلاحية الوصول.',
      ),
      branch: t('The repository was found, but this branch was not.', 'عُثر على المستودع، لكن هذا الفرع غير موجود.'),
      empty: t('The repository has no code yet.', 'لا يحتوي المستودع على كود بعد.'),
      token: t(
        'GitHub refused the access token. It may have expired. Ask your superadmin.',
        'رفض GitHub رمز الوصول، وربما انتهت صلاحيته. تواصل مع المشرف العام.',
      ),
      github: t('Could not reach GitHub. Try again later.', 'تعذّر الوصول إلى GitHub. حاول لاحقًا.'),
      key: t('Claude refused the API key. Ask your superadmin.', 'رفض Claude مفتاح الواجهة. تواصل مع المشرف العام.'),
      billing: t('The Claude account has a billing problem. Ask your superadmin.', 'توجد مشكلة دفع في حساب Claude. تواصل مع المشرف العام.'),
      start: t(
        'Claude could not start. Check the GitHub address, the branch and the access token.',
        'تعذّر بدء Claude. تحقق من رابط GitHub والفرع ورمز الوصول.',
      ),
      claude: t('Claude ended with an error.', 'توقف Claude بسبب خطأ.'),
      budget: t('Claude reached the spending limit for one run.', 'بلغ Claude حد الإنفاق للجولة الواحدة.'),
      time: t('Claude reached the two-hour limit.', 'بلغ Claude حد الساعتين.'),
      closed: t('The project was submitted or archived.', 'أُرسل المشروع أو أُرشف.'),
      submitted: t('The project was submitted. Reload the page.', 'أُرسل المشروع. حدّث الصفحة.'),
      nothing: t('Every scenario already has a result or a note.', 'لكل سيناريو نتيجة أو ملاحظة مسجلة.'),
    })[code] || t('Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.');
}
// The mark keeps the dollar sign on the left in Arabic text.
const dollars = (cents: number) => '\u200e$' + (cents / 100).toFixed(2).replace(/\.00$/, '');

type TestProps = {
  p: Project;
  // Saves pending changes first. Returns false when that fails.
  flush: () => Promise<boolean>;
  // Loads the results that Claude saved.
  refresh: () => Promise<void>;
  pause: (v: boolean) => void;
};
export function ClaudeTest({ p, flush, refresh, pause }: TestProps) {
  const t = useText(),
    explain = useProblem();
  const { run, running, limit, loaded, problem, act } = useRun(p.id, 'test');
  // What the open dialog will test: scenarios without a result, or Claude's own results again.
  const [asking, ask] = useState<'' | 'open' | 'bad' | 'all'>(''),
    [busy, setBusy] = useState(false),
    [watched, watch] = useState(false);
  const progress = run ? run.done + ':' + run.running : '',
    seen = useRef('');
  const open = Math.min(openScenarios(p).length, maxScenarios),
    own = p.cases.flatMap((c) => c.scenarios).flatMap((s) => (p.results[s.id]?.claude ? [p.results[s.id]] : [])),
    drafts = own.filter((r) => r.claude === 'draft').length,
    bad = own.filter((r) => r.status === 'failed' || r.status === 'blocked').length;
  const count = asking === 'open' ? open : Math.min(asking === 'bad' ? bad : own.length, maxScenarios);
  useEffect(() => {
    if (running) {
      watch(true);
      pause(true);
    }
    if (!progress || progress === seen.current) return;
    const first = !seen.current;
    seen.current = progress;
    // The page has just loaded the results when it opens on a finished run.
    if (first && !running) return;
    void refresh().finally(() => {
      if (!running) pause(false);
    });
  }, [progress]);
  useEffect(() => () => pause(false), []);
  async function start() {
    setBusy(true);
    pause(true);
    const started = (await flush()) && (await act('start', asking === 'open' ? undefined : { again: asking }));
    if (!started) pause(false);
    setBusy(false);
    ask('');
  }
  if (!loaded) return null;
  const ended = run && !running && (watched || own.length > 0);
  if (!running && !ended && !open && !problem) return null;
  return (
    <div className="claude-bar">
      {running ? <LoaderCircle className="spin" size={20} /> : <Sparkles size={20} />}
      <div className="grow" aria-live="polite">
        {running ? (
          <>
            <strong>
              {run!.stopping
                ? t('Claude is stopping…', 'يتوقف Claude…')
                : t(`Claude is testing: ${run!.done} of ${run!.total}`, `يختبر Claude الآن: ${run!.done} من ${run!.total}`)}
            </strong>
            <small>
              {t(
                'Results appear here as drafts. Editing is paused until Claude ends. You can close this page.',
                'تظهر النتائج هنا كمسودات. التعديل متوقف حتى ينتهي Claude، ويمكنك إغلاق الصفحة.',
              )}
            </small>
          </>
        ) : ended ? (
          <>
            <strong>
              {t(`Claude tested ${run.done} of ${run.total} scenarios`, `اختبر Claude ‏${run.done} من ${run.total} سيناريو`)}
              {run.cost !== null && (
                <>
                  {' · '}
                  <bdi>{dollars(run.cost)}</bdi>
                </>
              )}
            </strong>
            <small>
              {run.problem
                ? explain(run.problem) + ' '
                : run.state === 'stopped' && t('The test was stopped. ', 'أُوقف الاختبار. ')}
              {run.evidenceFailed && t('Some evidence could not be attached. ', 'تعذّر إرفاق بعض الأدلة. ')}
              {drafts > 0
                ? t(`Results to check: ${drafts}.`, `نتائج بانتظار مراجعتك: ${drafts}.`)
                : run.done > 0 && t('All drafts are checked.', 'روجعت كل المسودات.')}
            </small>
          </>
        ) : (
          <>
            <strong>{t('Claude can test this project from its code', 'يمكن لـ Claude اختبار هذا المشروع من الكود')}</strong>
            <small>{t(`Scenarios without a result: ${open}`, `سيناريوهات دون نتيجة: ${open}`)}</small>
          </>
        )}
        {problem && (
          <small className="blocked" role="alert">
            {explain(problem)}
          </small>
        )}
      </div>
      {running ? (
        <button className="btn" disabled={run!.stopping} onClick={() => void act('stop')}>
          <Square size={16} />
          {t('Stop', 'إيقاف')}
        </button>
      ) : (
        <>
          {own.length > 0 && (
            <button className="btn" onClick={() => ask(bad ? 'bad' : 'all')}>
              <RotateCcw size={16} />
              {t('Test again', 'إعادة الاختبار')}
            </button>
          )}
          {open > 0 && (
            <button className="btn primary" onClick={() => ask('open')}>
              <Sparkles size={16} />
              {t('Test with Claude', 'الاختبار بواسطة Claude')}
            </button>
          )}
        </>
      )}
      {asking && (
        <Modal
          title={
            asking === 'open'
              ? t('Test with Claude?', 'الاختبار بواسطة Claude؟')
              : t('Test again with Claude?', 'إعادة الاختبار بواسطة Claude؟')
          }
          close={() => !busy && ask('')}
        >
          {asking !== 'open' && (
            <fieldset className="field claude-again" disabled={busy}>
              <legend>{t('Which scenarios?', 'أي السيناريوهات؟')}</legend>
              <label>
                <input type="radio" name="again" disabled={!bad} checked={asking === 'bad'} onChange={() => ask('bad')} />
                {t(`Failed and blocked only (${bad})`, `الفاشلة والمتعذّرة فقط (${bad})`)}
              </label>
              <label>
                <input type="radio" name="again" checked={asking === 'all'} onChange={() => ask('all')} />
                {t(`All of Claude's results (${own.length})`, `كل نتائج Claude ‏(${own.length})`)}
              </label>
            </fieldset>
          )}
          <p>
            {asking === 'open'
              ? t(
                  `Claude starts a copy of the project from its GitHub code and tests the scenarios that have no result: ${count}.`,
                  `يشغّل Claude نسخة من المشروع من الكود على GitHub، ويختبر السيناريوهات التي ليست لها نتيجة: ${count}.`,
                )
              : t(
                  `Claude tests the latest code again. Scenarios in this run: ${count}.`,
                  `يختبر Claude أحدث نسخة من الكود مرة أخرى. سيناريوهات هذه الجولة: ${count}.`,
                )}
          </p>
          <ul className="claude-list">
            {asking !== 'open' && (
              <li>
                {t(
                  "Each new result replaces Claude's old note and files, even if you confirmed or edited them. Results that you set yourself stay.",
                  'تحل كل نتيجة جديدة محل ملاحظة Claude وملفاته السابقة، حتى إن أكدتها أو عدّلتها. النتائج التي سجّلتها بنفسك تبقى.',
                )}
              </li>
            )}
            <li>
              {t(
                'The code and scenarios are sent to Anthropic. The test address and login are not.',
                'يُرسل الكود والسيناريوهات إلى Anthropic، ولا يُرسل رابط الاختبار ولا بيانات الدخول.',
              )}
            </li>
            <li>{t(`The spending limit for this run is ${dollars(limit)}.`, `حد الإنفاق لهذه الجولة ${dollars(limit)}.`)}</li>
            <li>
              {t(
                'Results are drafts. You check each one, then you submit.',
                'النتائج مسودات. تراجع كل نتيجة ثم ترسلها بنفسك.',
              )}
            </li>
          </ul>
          <div className="modal-actions">
            <button className="btn" disabled={busy} onClick={() => ask('')}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button className="btn primary" disabled={busy} onClick={() => void start()}>
              {busy ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
              {t('Start', 'ابدأ')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Asks the server whether Claude can read the code. Free, and nothing is sent to Claude.
export function CodeCheck({ code }: { code?: Code }) {
  const t = useText(),
    explain = useProblem();
  const [busy, setBusy] = useState(false),
    [answer, setAnswer] = useState<{ branch?: string; problem?: string } | null>(null);
  async function check() {
    setBusy(true);
    setAnswer(null);
    try {
      setAnswer(await send('/check', code));
    } catch (e) {
      const problem = (e as Error).message;
      setAnswer({ problem: problem === 'connection' ? 'other' : problem });
    }
    setBusy(false);
  }
  return (
    <div className="full code-check">
      <button type="button" className="btn compact" disabled={busy || !code || !validCode(code)} onClick={() => void check()}>
        {busy ? <LoaderCircle size={16} className="spin" /> : <Search size={16} />}
        {t('Check access', 'التحقق من الوصول')}
      </button>
      <small role="status" className={answer ? (answer.problem ? 'failed' : 'passed') : ''}>
        {answer &&
          (answer.problem ? (
            explain(answer.problem)
          ) : (
            <>
              {t('Claude can read this code. Branch:', 'يستطيع Claude قراءة هذا الكود. الفرع:')} <bdi>{answer.branch}</bdi>
            </>
          ))}
      </small>
    </div>
  );
}

export function ClaudeDraft({ p, add, close }: { p: Project; add: (cases: UseCase[]) => void; close: () => void }) {
  const t = useText(),
    ar = useContext(Language),
    explain = useProblem();
  const { run, running, limit, loaded, problem, act } = useRun(p.id, 'draft');
  const [focus, setFocus] = useState(''),
    [busy, setBusy] = useState(false),
    [again, setAgain] = useState(false);
  const cases = (!again && run?.cases) || [],
    count = cases.reduce((sum, c) => sum + c.scenarios.length, 0);
  async function start() {
    setBusy(true);
    if (await act('start', { ...p.code, type: p.type, name: p.name, focus, arabic: ar })) setAgain(false);
    setBusy(false);
  }
  const failure = problem || (!again && !running && !count && run && (run.problem || (run.state === 'stopped' ? '' : 'claude')));
  return (
    <Modal title={t('Write scenarios with Claude', 'كتابة السيناريوهات بواسطة Claude')} close={close}>
      {failure && (
        <div className="warning" role="alert">
          {explain(failure)}
        </div>
      )}
      {!loaded ? (
        !problem && (
          <div className="loading">
            <LoaderCircle className="spin" />
          </div>
        )
      ) : running ? (
        <>
          <p className="flex" aria-live="polite">
            <LoaderCircle size={18} className="spin" />
            {run!.stopping
              ? t('Claude is stopping…', 'يتوقف Claude…')
              : t('Claude is reading the code and writing scenarios…', 'يقرأ Claude الكود ويكتب السيناريوهات…')}
          </p>
          <p>
            {t(
              'You can close this window and continue working. Do not leave the page. Open this window again to see the result.',
              'يمكنك إغلاق هذه النافذة ومتابعة العمل دون مغادرة الصفحة. افتحها مجددًا لرؤية النتيجة.',
            )}
          </p>
          <div className="modal-actions">
            <button type="button" className="btn" disabled={run!.stopping} onClick={() => void act('stop')}>
              <Square size={16} />
              {t('Stop', 'إيقاف')}
            </button>
          </div>
        </>
      ) : count ? (
        <>
          <p>
            {t(`Claude wrote ${count} scenarios in ${cases.length} use cases:`, `كتب Claude ‏${count} سيناريو في ${cases.length} حالة استخدام:`)}
          </p>
          <ul className="claude-list">
            {cases.map((c, i) => (
              <li key={i}>
                <bdi>{c.title}</bdi> ({c.scenarios.length})
              </li>
            ))}
          </ul>
          <p>
            {t(
              'Add them to the project, then check and correct them before you send it to QA.',
              'أضفها إلى المشروع، ثم راجعها وصحّحها قبل إرساله للجودة.',
            )}
          </p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setAgain(true)}>
              {t('Write again', 'كتابة من جديد')}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                add(
                  cases.map((c) => ({
                    id: uid(),
                    title: c.title,
                    scenarios: c.scenarios.map((s) => ({ id: uid(), ...s })),
                  })),
                )
              }
            >
              <Check size={16} />
              {t('Add to project', 'إضافة إلى المشروع')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {t(
              `Claude reads the code in ${p.code!.repository.replace('https://github.com/', '')} and drafts use cases and scenarios. The code is sent to Anthropic. The spending limit is ${dollars(limit)}.`,
              `يقرأ Claude الكود في ${p.code!.repository.replace('https://github.com/', '')} ويكتب مسودة لحالات الاستخدام والسيناريوهات. يُرسل الكود إلى Anthropic. حد الإنفاق ${dollars(limit)}.`,
            )}
          </p>
          <label>
            {t('What should Claude focus on? (optional)', 'على ماذا يركّز Claude؟ (اختياري)')}
            <textarea
              dir="auto"
              rows={3}
              maxLength={1000}
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder={t('For example: sign-in and payments', 'مثال: تسجيل الدخول والمدفوعات')}
            />
          </label>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={close}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void start()}>
              {busy ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
              {t('Start', 'ابدأ')}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
