import { useContext, useRef, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import {
  FlaskConical,
  KeyRound,
  Send,
  FileText,
  FileSpreadsheet,
  ArrowLeftRight,
  Check,
  Plus,
  Download,
  Printer,
  FolderOpen,
  AlertCircle,
  ChevronRight,
  Copy,
  RefreshCw,
  RotateCcw,
  LoaderCircle,
  X,
  Pencil,
  CloudCheck,
} from 'lucide-react';
import { dateLocale, Language, Modal, AccessItem, KindIcon, endpoints, kindText } from './shared';
import { CurrentAccount, HelpContent, Shell, useLanguage } from './shell';
import { sample, sampleId, localize } from './sample';
import {
  blankProject,
  scenarios,
  summarize,
  emptyResult,
  incomplete,
  passedResults,
  formattedId,
  uid,
  type Project,
  type Result,
  type Summary,
} from './model';
import { countCases, Developer } from './developer-form';
import { ProjectPicker, projectUrl } from './project-picker';
import { ClaudeTest, claudeOn } from './claude';
import { TestDesk } from './testing';
import { exportCsv, exportReport } from './report';

type Dialog = 'projects' | 'access' | 'help' | 'submit' | 'reports' | 'export' | 'sent' | 'newrun';
type Feedback = { en: string; ar: string; conflict?: boolean };
async function read<T>(path: string): Promise<T> {
  const res = await fetch('/api/projects' + path, { cache: 'no-store' });
  if (!res.ok) throw Error();
  return res.json();
}
async function persist(project: Project, submit = false, from?: string) {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Leap-QA': '1' },
    body: JSON.stringify({ project, submit, from }),
    keepalive: !submit && JSON.stringify(project).length < 18000,
  });
  if (!res.ok) throw Error(String(res.status));
  return (await res.json()) as Pick<Project, 'revision' | 'tester' | 'submittedAt' | 'submittedBy'>;
}
const loadError = {
  en: 'Could not load the project list. Check the connection and retry.',
  ar: 'تعذّر تحميل المشاريع. تحقق من الاتصال وأعد المحاولة.',
};
function saveError(e: unknown): Feedback {
  const code = e instanceof Error ? e.message : '';
  if (code === '409')
    return {
      en: 'Another session saved changes. Reload to see the latest version. Your current edits have not been saved.',
      ar: 'حُفظت تعديلات من جلسة أخرى. حدّث الصفحة لرؤية أحدث نسخة. لم تُحفظ تغييراتك الحالية.',
      conflict: true,
    };
  if (code === '401')
    return {
      en: 'Your session ended and your latest changes are not saved. Sign in again in a new tab, then select Retry here.',
      ar: 'انتهت جلستك ولم تُحفظ آخر تغييراتك. سجّل الدخول في تبويب جديد ثم اضغط «إعادة المحاولة» هنا.',
    };
  if (code === '403')
    return {
      en: 'Your role does not allow this change, or the project was updated. Reload and try again.',
      ar: 'دورك لا يسمح بهذا التغيير، أو تم تحديث المشروع. حدّث الصفحة وحاول مرة أخرى.',
      conflict: true,
    };
  if (code === '413')
    return {
      en: 'This project is too large. Shorten the text or split the scenarios into smaller projects.',
      ar: 'حجم المشروع كبير. اختصر النصوص أو وزّع السيناريوهات على مشاريع أصغر.',
    };
  if (code === '424')
    return {
      en: 'An evidence file is missing or has changed. Remove and reattach it before saving.',
      ar: 'مرفق الاختبار مفقود أو تغيّر. احذفه وأعد إرفاقه قبل الحفظ.',
    };
  if (code === '400')
    return {
      en: 'Check the project fields and test access details.',
      ar: 'تحقق من حقول المشروع وبيانات الاختبار.',
    };
  return {
    en: 'Could not save. Check your connection and retry.',
    ar: 'تعذّر الحفظ. تحقق من الاتصال وأعد المحاولة.',
  };
}
function pickScenario(p: Project) {
  return (incomplete(p)[0] || scenarios(p)[0]).id;
}
function projectList(list: Summary[], company: boolean, ar: boolean) {
  if (company) return list.filter((x) => x.id !== sampleId);
  const demo = summarize(sample(ar));
  return list.some((x) => x.id === sampleId)
    ? list.map((x) => (x.id === sampleId ? { ...x, name: demo.name } : x))
    : [...list, demo];
}
export default function Workspace({ dev = false }: { dev?: boolean }) {
  const account = useContext(CurrentAccount);
  const [ar, switchLanguage] = useLanguage(),
    t = (en: string, a: string) => (ar ? a : en);
  const [project, setProject] = useState(() => sample()),
    live = useRef(project);
  const [selected, setSelected] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [active, setActive] = useState(() => pickScenario(project)),
    [list, setList] = useState<Summary[]>([]);
  const [draft, setDraft] = useState<Project | null>(null),
    liveDraft = useRef(draft);
  liveDraft.current = draft;
  const [dialog, popup] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false),
    [loading, load] = useState(true),
    [uploading, upload] = useState(false),
    [paused, pause] = useState(false);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState<Feedback | null>(null),
    [modalError, modalFail] = useState<Feedback | null>(null);
  const [tester, name] = useState(account?.name || ''),
    [search, query] = useState('');
  const dirty = useRef(false),
    writing = useRef<Promise<boolean> | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const draftDirty = useRef(false),
    [message, notice] = useState('');
  const p = localize(project, ar),
    locked = Boolean(p.submittedAt);
  const company = document.documentElement.dataset.company === 'true';
  const summaries = projectList(list, company, ar);
  const unfinished = incomplete(p);
  const total = summarize(p),
    canRetest = total.passed > 0 && total.passed < total.count;
  const submitter = p.submittedBy && (
    <>
      {' '}
      (<bdi>{p.submittedBy}</bdi>)
    </>
  );
  const update = (x: Project) => {
    live.current = x;
    setProject(x);
  };
  function updateList(x: Project) {
    setList((prev) => [summarize(x), ...prev.filter((item) => item.id !== x.id)]);
  }
  function choose(x: Project) {
    update(x);
    setActive(pickScenario(x));
    setSelected(true);
    history.replaceState(null, '', projectUrl(x.id));
    setError(null);
  }
  async function retrieve(k: Summary) {
    return k.revision ? await read<Project>('?id=' + k.id) : sample();
  }
  useEffect(() => {
    let valid = true;
    if (dev) setDraft(blankProject());
    async function init() {
      try {
        const ls = await read<Summary[]>('');
        if (!valid) return;
        setList(ls);
        if (!dev) {
          const requested = new URLSearchParams(location.search).get('project');
          if (requested) {
            const match = projectList(ls, company, false).find((x) => x.id === requested);
            // Archived projects without results are read-only, so there is nothing to test.
            if (!match || (match.archivedAt && !match.submittedAt)) {
              setUnavailable(true);
              history.replaceState(null, '', '/qa');
              return;
            }
            const x = await retrieve(match);
            if (valid) choose(x);
          }
        }
      } catch {
        if (valid) setError(loadError);
      } finally {
        if (valid) load(false);
      }
    }
    void init();
    return () => {
      valid = false;
    };
  }, [dev]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty.current || writing.current || draftDirty.current || uploading) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [uploading]);
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => notice(''), 3700);
      return () => clearTimeout(timer);
    }
  }, [message]);
  const show = (d: Dialog | null) => {
    modalFail(null);
    query('');
    popup(d);
  };
  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    if (writing.current) return writing.current;
    if (!dirty.current) return Promise.resolve(true);
    const task = async () => {
      setSaving(true);
      try {
        while (dirty.current) {
          const snap = live.current;
          dirty.current = false;
          const meta = await persist(snap);
          const next = { ...live.current, ...meta };
          update(next);
          updateList(next);
        }
        setError(null);
        return true;
      } catch (e) {
        dirty.current = true;
        setError(saveError(e));
        return false;
      } finally {
        writing.current = null;
        setSaving(false);
      }
    };
    writing.current = task();
    return writing.current;
  }
  function patch(id: string, r: Partial<Result>) {
    const x = live.current;
    if (x.submittedAt || busy || loading || paused) return;
    update({
      ...x,
      results: { ...x.results, [id]: { ...(x.results[id] || emptyResult), ...r, carried: undefined } },
    });
    dirty.current = true;
    setSaving(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), r.note !== undefined ? 420 : 30);
  }
  async function refresh() {
    try {
      const x = await read<Project>('?id=' + live.current.id);
      // Keep the page as it is if another project was opened meanwhile.
      if (x.id !== live.current.id || dirty.current) return;
      update(x);
      updateList(x);
    } catch {
      setError(loadError);
    }
  }
  async function switchProject() {
    if (!uploading && !busy && (await flush())) location.assign('/qa');
  }
  async function browse(d: Dialog) {
    if (uploading || busy) return;
    if (!(await flush())) return;
    show(d);
    setBusy(true);
    try {
      setList(await read<Summary[]>(''));
    } catch {
      modalFail(loadError);
    } finally {
      setBusy(false);
    }
  }
  function navigate(e: MouseEvent, href: string) {
    if (dev && href === '/developer') return e.preventDefault();
    if (dev || (!selected && !saving)) return;
    // Save pending results before leaving the test run.
    e.preventDefault();
    if (uploading || busy) return;
    void flush().then((ok) => {
      if (ok) location.assign(href);
    });
  }
  const canDiscard = () =>
    !draftDirty.current ||
    window.confirm(
      t('Discard the unsaved project and continue?', 'هل تريد تجاهل تغييرات المشروع غير المحفوظة والمتابعة؟'),
    );
  async function open(k: Summary) {
    if (busy || (dev && !canDiscard())) return;
    setBusy(true);
    try {
      const x = await retrieve(k);
      if (dev) {
        const copy = !!x.submittedAt || x.id === sampleId || Object.keys(x.results).length > 0;
        setDraft({
          ...localize(x, ar),
          id: copy ? uid() : x.id,
          revision: copy ? 0 : x.revision,
          results: {},
          tester: '',
          submittedAt: '',
          submittedBy: undefined,
          archivedAt: undefined,
        });
        draftDirty.current = copy;
        if (copy)
          notice(
            t(
              'Created a fresh copy. Previous test results are preserved.',
              'تم إنشاء نسخة جديدة، مع الاحتفاظ بالنتائج السابقة.',
            ),
          );
      } else {
        choose(x);
      }
      show(!dev && x.submittedAt ? 'export' : null);
      setError(null);
    } catch {
      modalFail(loadError);
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = {
        ...draft,
        name: draft.name.trim(),
        access: { ...draft.access, endpoint: draft.access.endpoint.trim() },
      };
      const meta = await persist(next);
      // Keep anything typed while the request was running. It still has to be sent.
      const changed = liveDraft.current !== draft;
      setDraft({ ...(changed ? liveDraft.current! : next), ...meta });
      updateList({ ...next, ...meta });
      draftDirty.current = changed;
      show('sent');
    } catch (e) {
      setError(saveError(e));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!tester.trim() || busy || uploading || unfinished.length) return;
    setBusy(true);
    try {
      if (!(await flush())) {
        show(null);
        return;
      }
      const x = live.current,
        meta = await persist({ ...x, tester: tester.trim() }, true);
      const next = { ...x, ...meta };
      update(next);
      updateList(next);
      show('export');
      name(account?.name || '');
    } catch (e) {
      modalFail(saveError(e));
    } finally {
      setBusy(false);
    }
  }
  async function startRun(keepPassed = false) {
    setBusy(true);
    try {
      const fresh: Project = {
        ...p,
        id: uid(),
        revision: 0,
        results: keepPassed ? passedResults(p) : {},
        submittedAt: '',
        tester: '',
      };
      delete fresh.archivedAt;
      delete fresh.submittedBy;
      const saved = { ...fresh, ...(await persist(fresh, false, p.id)) };
      choose(saved);
      updateList(saved);
      show(null);
    } catch (e) {
      modalFail(saveError(e));
    } finally {
      setBusy(false);
    }
  }
  async function download(mode: 'print' | 'html' | 'csv') {
    setBusy(true);
    modalFail(null);
    try {
      if (mode === 'csv') exportCsv(p, ar);
      else await exportReport(p, ar, mode);
    } catch {
      modalFail({
        en: 'Could not export the report. Check the connection and try again.',
        ar: 'تعذّر تصدير التقرير. تحقق من الاتصال وحاول مرة أخرى.',
      });
    } finally {
      setBusy(false);
    }
  }
  function select(id: string) {
    setActive(id);
    const card = document.querySelector('.detail');
    if (card && card.getBoundingClientRect().top < 0)
      card.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function openSubmit() {
    show(locked ? 'export' : 'submit');
  }
  const close = () => {
    if (!busy) show(null);
  };
  const when = (s: string) =>
    new Date(s).toLocaleString(dateLocale(ar), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const reportList = dialog === 'reports',
    matches = summaries.filter(
      (k) =>
        !k.archivedAt &&
        (!reportList || k.submittedAt) &&
        [k.name, k.tester, kindText(ar)[k.type]].some((v) =>
          v.toLowerCase().includes(search.trim().toLowerCase()),
        ),
    );
  const title: Record<Dialog, string> = {
    projects: t('Choose a project', 'اختر مشروعًا'),
    help: t('Using LeapAI QA', 'استخدام منصة LeapAI للجودة'),
    access: t('Test access', 'بيانات الاختبار'),
    reports: t('Reports', 'التقارير'),
    submit: unfinished.length
      ? t('Complete testing first', 'أكمل الاختبارات أولًا')
      : t('Submit results', 'إرسال النتائج'),
    export: t('QA report', 'تقرير الجودة'),
    sent: t('Project ready for QA', 'المشروع جاهز للاختبار'),
    newrun: t('Start a new test run?', 'بدء جولة اختبار جديدة؟'),
  };
  const action = (text: string, fn: () => void, icon?: ReactNode) => (
    <button disabled={busy} className="btn primary" onClick={fn}>
      {busy ? <LoaderCircle size={18} className="spin" /> : icon}
      {text}
    </button>
  );
  return (
    <Language.Provider value={ar}>
      <div className="app" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'}>
        <Shell
          page={dev ? 'developer' : 'qa'}
          title={
            dev
              ? draft?.name.trim() || t('New project', 'مشروع جديد')
              : selected
                ? t('Test execution', 'تنفيذ الاختبارات')
                : t('Choose a project', 'اختر مشروعًا')
          }
          badge={
            dev && draft
              ? (draft.revision ? t('Sent to QA', 'أُرسل للجودة') : t('Draft', 'مسودة')) +
                ' · ' +
                t(
                  countCases(draft) + (countCases(draft) === 1 ? ' use case' : ' use cases'),
                  'حالات الاستخدام: ' + countCases(draft),
                )
              : undefined
          }
          subtitle={
            dev
              ? t(
                  'Author use cases and test scenarios, then publish them to QA.',
                  'اكتب حالات الاستخدام وسيناريوهات الاختبار ثم انشرها لفريق الجودة.',
                )
              : selected
                ? undefined
                : t(
                    'Select a published test suite to execute scenarios or review submitted reports.',
                    'اختر مجموعة اختبارات منشورة لتنفيذ السيناريوهات أو مراجعة التقارير المُرسلة.',
                  )
          }
          switchLanguage={switchLanguage}
          help={() => show('help')}
          navigate={navigate}
          lead={
            !dev &&
            selected && (
              <>
                <button
                  className="btn compact"
                  disabled={uploading || busy}
                  onClick={() => void switchProject()}
                >
                  <ArrowLeftRight size={16} />
                  {t('Switch project', 'تغيير المشروع')}
                </button>
                <button className="link" onClick={() => show('access')}>
                  <KeyRound size={16} />
                  {t('Test access', 'بيانات الاختبار')}
                </button>
              </>
            )
          }
          actions={
            dev ? (
              <>
                <button className="btn" onClick={() => void browse('projects')}>
                  <FolderOpen size={16} />
                  {t('Projects', 'المشاريع')}
                </button>
                <button type="submit" form="project-form" disabled={busy || !draft} className="btn primary">
                  <Send size={16} />
                  {busy ? t('Saving…', 'جارٍ الحفظ…') : t('Send to QA', 'إرسال للجودة')}
                </button>
              </>
            ) : (
              <>
                {!selected && (
                  <button className="btn" onClick={() => location.reload()} disabled={busy}>
                    <RefreshCw size={16} />
                    {t('Refresh', 'تحديث')}
                  </button>
                )}
                <button
                  className="btn"
                  disabled={uploading || loading || busy}
                  onClick={() => void browse('reports')}
                >
                  <FileText size={16} />
                  {t('Reports', 'التقارير')}
                </button>
                {selected && (
                  <button
                    className="btn primary"
                    onClick={openSubmit}
                    disabled={uploading || loading || busy}
                  >
                    {locked ? <Download size={16} /> : <Send size={16} />}
                    {locked ? t('Export report', 'تصدير التقرير') : t('Submit results', 'إرسال النتائج')}
                  </button>
                )}
              </>
            )
          }
        >
          {error && (
            <div className="warning flex" role="alert">
              <AlertCircle size={18} />
              <span className="grow">{t(error.en, error.ar)}</span>
              <button
                className="link"
                onClick={() => {
                  if (error.conflict || error === loadError) location.reload();
                  else if (dev) void publish();
                  else void flush();
                }}
              >
                {error.conflict ? t('Reload', 'تحديث الصفحة') : t('Retry', 'إعادة المحاولة')}
              </button>
            </div>
          )}
          {dev ? (
            draft && (
              <Developer
                key={draft.id}
                p={draft}
                notice={notice}
                update={(v) => {
                  draftDirty.current = true;
                  setDraft(v);
                }}
                send={() => void publish()}
              />
            )
          ) : loading ? (
            <div className="loading">
              <LoaderCircle className="spin" />
            </div>
          ) : !selected ? (
            error !== loadError && (
              <ProjectPicker
                projects={summaries}
                unavailable={unavailable}
                changed={(id, archivedAt) => {
                  setList((prev) =>
                    archivedAt === null
                      ? prev.filter((x) => x.id !== id)
                      : prev.map((x) => (x.id === id ? { ...x, archivedAt } : x)),
                  );
                  notice(
                    archivedAt === null
                      ? t('Project deleted', 'حُذف المشروع')
                      : archivedAt
                        ? t(
                            'Project archived. Testers no longer see it.',
                            'أُرشف المشروع، ولم يعد ظاهرًا للمختبِرين.',
                          )
                        : t('Project restored', 'استُعيد المشروع'),
                  );
                }}
              />
            )
          ) : (
            <>
              {locked && (
                <div className="done-bar">
                  <Check size={18} />
                  <span className="grow">
                    {t('Submitted by ', 'أرسلها ')}
                    <bdi>{p.tester}</bdi>
                    {submitter} · {when(p.submittedAt)}
                  </span>
                  <button className="link" onClick={() => show('newrun')}>
                    <RefreshCw size={16} />
                    {t('New test run', 'جولة اختبار جديدة')}
                  </button>
                </div>
              )}
              {claudeOn && !locked && project.code?.repository && (
                <ClaudeTest key={'claude-' + p.id} p={project} flush={flush} refresh={refresh} pause={pause} />
              )}
              <TestDesk
                key={p.id}
                paused={paused}
                p={p}
                active={active}
                select={select}
                patch={patch}
                uploading={uploading}
                upload={upload}
                saving={saving}
                failed={!!error}
                submit={openSubmit}
              />
            </>
          )}
        </Shell>
        {message && (
          <div className="toast flex" role="status">
            <CloudCheck size={20} />
            {message}
            <button aria-label={t('Dismiss', 'إغلاق')} onClick={() => notice('')}>
              <X size={16} />
            </button>
          </div>
        )}
        {dialog && (
          <Modal key={dialog} title={title[dialog]} close={close}>
            {modalError && (
              <div className="warning" role="alert">
                {t(modalError.en, modalError.ar)}
              </div>
            )}
            {(dialog === 'projects' || dialog === 'reports') && (
              <>
                <input
                  className="project-search"
                  placeholder={
                    reportList
                      ? t('Search reports', 'البحث في التقارير')
                      : t('Search projects', 'البحث في المشاريع')
                  }
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
                <div className="project-options">
                  {busy ? (
                    <div className="loading">
                      <LoaderCircle className="spin" />
                    </div>
                  ) : (
                    matches.map((k) => {
                      const copy = k.submittedAt || k.id === sampleId || k.done > 0;
                      return (
                        <button key={k.id} onClick={() => void open(k)}>
                          <KindIcon type={k.type} size={23} />
                          <div className="grow">
                            <strong>
                              <bdi>{k.name}</bdi>
                            </strong>
                            <small>
                              {k.id === sampleId ? t('Sample · ', 'تجريبي · ') : ''}
                              <bdi>{k.submittedAt ? k.tester : kindText(ar)[k.type]}</bdi>
                              {' · '}
                              <bdi>
                                {k.submittedAt
                                  ? when(k.submittedAt)
                                  : t(
                                      k.done + ' of ' + k.count + ' tested',
                                      'تم اختبار ' + k.done + ' من ' + k.count,
                                    )}
                              </bdi>
                            </small>
                          </div>
                          {dev ? (
                            <span className="option-end">
                              {copy ? <Copy size={16} /> : <Pencil size={16} />}
                              {copy ? t('Copy', 'نسخ') : t('Edit', 'تعديل')}
                            </span>
                          ) : (
                            <Download size={18} />
                          )}
                        </button>
                      );
                    })
                  )}
                  {!busy && !matches.length && (
                    <div className="no-data">
                      <FileText />
                      {reportList && !search
                        ? t(
                            'Reports appear here after you submit a test run.',
                            'ستظهر التقارير هنا بعد إرسال نتائج الاختبار.',
                          )
                        : t('No matches found', 'لا توجد نتائج مطابقة')}
                    </div>
                  )}
                </div>
                {!reportList && (
                  <div className="modal-actions">
                    <button
                      className="btn primary"
                      onClick={() => {
                        if (canDiscard()) {
                          setDraft(blankProject());
                          draftDirty.current = false;
                          show(null);
                        }
                      }}
                    >
                      <Plus size={16} />
                      {t('New project', 'مشروع جديد')}
                    </button>
                  </div>
                )}
              </>
            )}
            {dialog === 'access' && (
              <>
                <div className="modal-project flex">
                  <KindIcon type={p.type} size={22} />
                  <bdi>{p.name}</bdi>
                </div>
                <AccessItem label={endpoints(ar)[p.type]} value={p.access.endpoint} />
                {p.access.user && (
                  <AccessItem
                    label={
                      p.type === 'api'
                        ? t('Client ID', 'معرّف العميل')
                        : t('Test username or email', 'اسم مستخدم الاختبار أو بريده')
                    }
                    value={p.access.user}
                  />
                )}
                {p.access.password && (
                  <AccessItem
                    label={
                      p.type === 'api'
                        ? t('Test token', 'رمز الاختبار')
                        : t('Test password', 'كلمة مرور الاختبار')
                    }
                    value={p.access.password}
                    secret
                  />
                )}
                {p.access.notes && (
                  <p className="lines" dir="auto">
                    {p.access.notes}
                  </p>
                )}
              </>
            )}
            {dialog === 'help' && <HelpContent />}
            {dialog === 'sent' && draft && (
              <>
                <p>
                  <bdi>{draft.name}</bdi>
                  {t(' is available in the QA project list.', ' متاح الآن في قائمة مشاريع الجودة.')}
                </p>
                <div className="modal-actions">
                  <button
                    className="btn"
                    onClick={() => {
                      setDraft(blankProject());
                      show(null);
                    }}
                  >
                    <Plus size={16} />
                    {t('New project', 'مشروع جديد')}
                  </button>
                  <a className="btn primary" href={projectUrl(draft.id)}>
                    <FlaskConical size={16} />
                    {t('Open in QA', 'فتح في الجودة')}
                  </a>
                </div>
              </>
            )}
            {dialog === 'submit' &&
              (unfinished.length ? (
                <>
                  <p>
                    {t(
                      'Record a result for every scenario and confirm the results from Claude. Add a note or file for failed and blocked tests.',
                      'سجّل نتيجة لكل سيناريو وأكّد نتائج Claude، وأضف ملاحظة أو ملفًا لكل اختبار فاشل أو متعذّر.',
                    )}
                  </p>
                  <div className="project-options">
                    {unfinished.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => {
                          show(null);
                          select(s.id);
                        }}
                      >
                        <span className="scid" dir="ltr">
                          {formattedId(scenarios(p).findIndex((x) => x.id === s.id))}
                        </span>
                        <span className="grow">
                          <bdi>{s.title}</bdi>
                          <small>
                            {(p.results[s.id] || emptyResult).status === 'untested'
                              ? t('Untested', 'لم يُختبر')
                              : p.results[s.id].claude === 'draft'
                                ? t('Check the result from Claude', 'راجع نتيجة Claude')
                                : t('Missing evidence', 'الدليل مطلوب')}
                          </small>
                        </span>
                        <ChevronRight className="flip" size={16} />
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                  }}
                >
                  <p>
                    {t(
                      'Submitting locks these results. You can export the report or start a new test run afterward.',
                      'سيتم تثبيت النتائج بعد الإرسال، ويمكنك تصدير التقرير أو بدء جولة جديدة.',
                    )}
                  </p>
                  <div className="modal-project flex">
                    <KindIcon type={p.type} />
                    <bdi>{p.name}</bdi>
                  </div>
                  <label>
                    {t('QA tester name', 'اسم مختبِر الجودة')}
                    <input
                      dir="auto"
                      value={tester}
                      onChange={(e) => name(e.target.value)}
                      maxLength={150}
                      required
                      placeholder={t('Enter your full name', 'أدخل اسمك الكامل')}
                    />
                  </label>
                  <div className="modal-actions">
                    <button type="button" onClick={close} className="btn">
                      {t('Cancel', 'إلغاء')}
                    </button>
                    <button disabled={!tester.trim() || busy} className="btn primary">
                      <Send size={16} />
                      {t('Submit results', 'إرسال النتائج')}
                    </button>
                  </div>
                </form>
              ))}
            {dialog === 'export' && (
              <>
                <div className="report-meta">
                  <div className="flex">
                    <Check size={16} />
                    {t('Submitted', 'تم الإرسال')}
                  </div>
                  <h3 dir="auto">{p.name}</h3>
                  <span>
                    {t('Tested by ', 'اختبره ')}
                    <bdi>{p.tester}</bdi>
                    {submitter}
                  </span>
                  <small>{when(p.submittedAt)}</small>
                </div>
                <p>
                  {t(
                    'The HTML report includes attachments. The print version includes screenshots and lists other files by name.',
                    'يشمل تقرير HTML المرفقات. تعرض الطباعة الصور وأسماء الملفات الأخرى.',
                  )}
                </p>
                <div className="modal-actions">
                  <button className="btn" disabled={busy} onClick={() => void download('print')}>
                    <Printer size={16} />
                    {t('Print / Save PDF', 'طباعة أو حفظ PDF')}
                  </button>
                  <button className="btn" disabled={busy} onClick={() => void download('csv')}>
                    <FileSpreadsheet size={16} />
                    {t('Excel (CSV)', 'Excel (CSV)')}
                  </button>
                  {action(
                    t('Download HTML', 'تنزيل HTML'),
                    () => void download('html'),
                    <Download size={16} />,
                  )}
                </div>
              </>
            )}
            {dialog === 'newrun' && (
              <>
                <p>
                  {t(
                    'Start with all scenarios untested. The previous report and its evidence will remain available in Reports.',
                    'ستبدأ جولة جديدة دون نتائج مسبقة، وسيظل التقرير السابق وأدلته متاحين في التقارير.',
                  )}
                </p>
                {canRetest && (
                  <p>
                    {t(
                      'To repeat only the scenarios that did not pass, choose “Retest failed and blocked only”. Passed results and their evidence are kept and marked.',
                      'لإعادة السيناريوهات التي لم تنجح فقط، اختر «إعادة الفاشلة والمتعذّرة فقط». تبقى النتائج الناجحة وأدلتها مع تمييزها.',
                    )}
                  </p>
                )}
                <div className="modal-actions">
                  {canRetest && (
                    <button className="btn" disabled={busy} onClick={() => void startRun(true)}>
                      <RotateCcw size={16} />
                      {t('Retest failed and blocked only', 'إعادة الفاشلة والمتعذّرة فقط')}
                    </button>
                  )}
                  {action(
                    t('Start test run', 'بدء الاختبار'),
                    () => void startRun(),
                    <RefreshCw size={16} />,
                  )}
                </div>
              </>
            )}
          </Modal>
        )}
      </div>
    </Language.Provider>
  );
}
