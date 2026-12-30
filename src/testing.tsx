import { useContext, useState, useRef, useEffect, type DragEvent, type KeyboardEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Search,
  SlidersHorizontal,
  ListChecks,
  Check,
  CloudUpload,
  FileText,
  X,
  CircleDot,
  RotateCcw,
  Paperclip,
  Sparkles,
  CheckCheck,
  LoaderCircle,
} from 'lucide-react';
import { Language, useText, statusText, StatusIcon, Tallies } from './shared';
import {
  scenarios,
  emptyResult,
  statuses,
  needsEvidence,
  fileLimit,
  mimetypes,
  maxAttachments,
  formattedId,
  type Project,
  type Result,
  type Status,
  type Evidence,
} from './model';

function Progress({ p, active, select, uploading }: ListProps & { uploading: boolean }) {
  const all = scenarios(p),
    n = all.length,
    ar = useContext(Language),
    t = useText(),
    labels = statusText(ar);
  const statusOf = (id: string) => (p.results[id] || emptyResult).status;
  const counts = Object.fromEntries(
    statuses.map((s) => [s, all.filter((x) => statusOf(x.id) === s).length]),
  ) as Record<Status, number>;
  const done = n - counts.untested;
  const track = useRef<HTMLDivElement>(null);
  // Long tracks scroll. Keep the open scenario visible without moving the page.
  useEffect(() => {
    const box = track.current!,
      cell = box.querySelector<HTMLElement>('[aria-current]');
    if (cell && box.scrollHeight > box.clientHeight)
      box.scrollTop = cell.offsetTop - (box.clientHeight - cell.offsetHeight) / 2;
  }, [active]);
  // The track is one tab stop. Arrow keys move between scenarios.
  function move(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: ar ? -1 : 1, ArrowLeft: ar ? 1 : -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = all.findIndex((s) => s.id === active) + step;
    if (uploading || !all[next]) return;
    (e.currentTarget.children[next] as HTMLElement).focus();
    select(all[next].id);
  }
  return (
    <section className="card run-card" aria-label={t('Test progress', 'تقدّم الاختبار')}>
      <div className="run-head">
        <p>
          <strong>{t(done + ' of ' + n, done + ' من ' + n)}</strong>{' '}
          {t(n === 1 ? 'scenario tested' : 'scenarios tested', 'سيناريو تم اختباره')}
        </p>
        <Tallies counts={counts} />
      </div>
      <div
        ref={track}
        className={'track large run' + (n > 48 ? ' many' : '')}
        role="group"
        aria-label={t('Scenarios', 'السيناريوهات')}
        onKeyDown={move}
      >
        {all.map((s, i) => {
          const status = statusOf(s.id),
            label = formattedId(i) + ' · ' + s.title + ' · ' + labels[status];
          return (
            <button
              key={s.id}
              className={'cell ' + status + (s.group !== all[i - 1]?.group ? ' first' : '')}
              aria-label={label}
              title={label}
              aria-current={s.id === active ? 'step' : undefined}
              tabIndex={s.id === active ? 0 : -1}
              disabled={uploading}
              onClick={() => select(s.id)}
            />
          );
        })}
      </div>
    </section>
  );
}

type ListProps = { p: Project; active: string; select: (id: string) => void };
function CaseList({ p, active, select }: ListProps) {
  const t = useText(),
    ar = useContext(Language),
    all = scenarios(p),
    current = all.find((s) => s.id === active)!;
  const [open, setOpen] = useState(
    () => new Set([...p.cases.slice(0, 2).map((c) => c.id), current.group.id]),
  );
  const [q, query] = useState(''),
    [filter, setFilter] = useState<Status | 'all'>('all'),
    [filters, showFilters] = useState(false),
    [shown, show] = useState(false);
  const search = q.toLowerCase().trim();
  const groups = p.cases
    .map((c) => ({
      ...c,
      scenarios: c.scenarios.filter((s) => {
        const id = formattedId(all.findIndex((x) => x.id === s.id));
        return (
          (filter === 'all' || (p.results[s.id] || emptyResult).status === filter) &&
          [s.title, c.title, id].some((v) => v.toLowerCase().includes(search))
        );
      }),
    }))
    .filter((c) => c.scenarios.length);
  useEffect(() => {
    setOpen((o) => new Set([...o, current.group.id]));
    show(false);
  }, [current.group.id, active]);
  return (
    <aside className={'card cases' + (shown ? ' shown' : '')}>
      {/* Small screens only. The list opens over the space above the scenario. */}
      <button className="cases-toggle" aria-expanded={shown} onClick={() => show(!shown)}>
        <ListChecks size={18} />
        <span className="grow">{t('Scenario list', 'قائمة السيناريوهات')}</span>
        <ChevronDown size={18} className={shown ? 'open' : ''} />
      </button>
      <div className="case-search">
        <h2>
          <bdi>{p.name}</bdi>
        </h2>
        <small>{t('Use cases · ' + p.cases.length, 'حالات الاستخدام · ' + p.cases.length)}</small>
        <div className="flex search-bar">
          <label className="searchbox">
            <Search size={16} />
            <input
              value={q}
              onChange={(e) => query(e.target.value)}
              placeholder={t('Search scenarios…', 'البحث في السيناريوهات…')}
              aria-label={t('Search scenarios', 'البحث في السيناريوهات')}
            />
            {q && (
              <button aria-label={t('Clear', 'مسح')} className="quiet icon" onClick={() => query('')}>
                <X size={16} />
              </button>
            )}
          </label>
          <div className="filters">
            <button
              className={'icon btn ' + (filter !== 'all' ? 'on' : '')}
              aria-label={t('Filter by status', 'تصفية حسب الحالة')}
              aria-expanded={filters}
              onClick={() => showFilters(!filters)}
            >
              <SlidersHorizontal size={16} />
            </button>
            {filters && (
              <>
                <button
                  aria-label={t('Close', 'إغلاق')}
                  className="veil"
                  onClick={() => showFilters(false)}
                />
                <div className="menu">
                  {(['all', ...statuses] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        setFilter(s);
                        showFilters(false);
                      }}
                    >
                      {s !== 'all' && <StatusIcon status={s} size={16} />}
                      <span className="grow">
                        {s === 'all' ? t('All statuses', 'كل الحالات') : statusText(ar)[s]}
                      </span>
                      {s === filter && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        {filter !== 'all' && (
          <button className="filter" onClick={() => setFilter('all')}>
            {statusText(ar)[filter]}
            <X size={16} />
          </button>
        )}
      </div>
      {groups.map((g) => {
        const c = p.cases.find((c) => c.id === g.id)!,
          n = c.scenarios.filter((s) => (p.results[s.id] || emptyResult).status !== 'untested').length;
        const showing = !!search || filter !== 'all' || open.has(c.id);
        return (
          <div className="group" key={c.id}>
            <button
              className="case-heading"
              aria-expanded={showing}
              onClick={() => {
                if (search || filter !== 'all') {
                  setFilter('all');
                  query('');
                }
                const next = new Set(open);
                if (showing) next.delete(c.id);
                else next.add(c.id);
                setOpen(next);
              }}
            >
              <span className="grow">
                <bdi>{g.title}</bdi>
              </span>
              <small className="mono" dir="ltr">
                {n}/{c.scenarios.length}
              </small>
              <ChevronDown size={16} className={showing ? 'open' : ''} />
            </button>
            {showing && (
              <div className="scenario-list">
                {g.scenarios.map((s) => {
                  const r = p.results[s.id] || emptyResult;
                  return (
                    <button
                      key={s.id}
                      className={'scenario-item ' + (active === s.id ? 'active' : '')}
                      aria-current={active === s.id ? 'step' : undefined}
                      onClick={() => {
                        select(s.id);
                      }}
                    >
                      <StatusIcon status={r.status} size={18} />
                      <span className="sr">{statusText(ar)[r.status]}</span>
                      <bdi>{s.title}</bdi>
                      {needsEvidence(r) && <Paperclip className="blocked" size={16} />}
                      {r.claude === 'draft' && (
                        <>
                          <Sparkles className="blocked" size={16} />
                          <span className="sr">{t('Check this result', 'راجع هذه النتيجة')}</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {!groups.length && (
        <div className="no-cases">
          {t('No matching scenarios', 'لا توجد سيناريوهات مطابقة')}
          <button
            className="link"
            onClick={() => {
              query('');
              setFilter('all');
            }}
          >
            {t('Clear filters', 'مسح عوامل التصفية')}
          </button>
        </div>
      )}
    </aside>
  );
}

type TestProps = ListProps & {
  patch: (id: string, v: Partial<Result>) => void;
  uploading: boolean;
  upload: (v: boolean) => void;
  saving: boolean;
  failed: boolean;
  submit: () => void;
  // True while Claude is testing. Nobody edits results in this window meanwhile.
  paused: boolean;
};
export function TestDesk(props: TestProps) {
  const { p, active, select, patch, uploading, upload, saving, failed, submit, paused } = props;
  const t = useText(),
    ar = useContext(Language),
    all = scenarios(p),
    i = all.findIndex((s) => s.id === active),
    s = all[i];
  const r = p.results[active] || emptyResult,
    locked = !!p.submittedAt || paused;
  const [err, setError] = useState(''),
    [drag, dragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setError('');
  }, [active]);
  const steps = s.steps
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  async function attach(files: FileList | null) {
    setError('');
    if (!files?.length || uploading || locked) return;
    const list = Array.from(files);
    if (fileInput.current) fileInput.current.value = '';
    if (list.length + r.files.length > maxAttachments)
      return setError(t('Attach up to six files per scenario.', 'يمكن إرفاق ستة ملفات لكل سيناريو.'));
    if (list.some((f) => !mimetypes.includes(f.type) || f.size > fileLimit || !f.size || f.name.length > 255))
      return setError(
        t(
          'Use a non-empty image, PDF, MP4, WebM or TXT file up to 10 MB.',
          'اختر صورة أو ملف PDF أو MP4 أو WebM أو TXT صالحًا لا يتجاوز 10 ميجابايت.',
        ),
      );
    upload(true);
    const added: Evidence[] = [];
    try {
      for (const f of list) {
        const res = await fetch('/api/files', {
          method: 'POST',
          headers: { 'content-type': f.type, 'x-leap-qa': '1' },
          body: f,
        });
        if (!res.ok) throw new Error();
        added.push({ ...(await res.json()), type: f.type, size: f.size, name: f.name });
      }
    } catch {
      setError(
        t('Upload interrupted. Retry any missing files.', 'تعذّر رفع بعض الملفات. أعد رفع الملفات الناقصة.'),
      );
    } finally {
      if (added.length) patch(active, { files: [...r.files, ...added] });
      upload(false);
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    dragging(false);
    void attach(e.dataTransfer.files);
  }
  const change = (v: Partial<Result>) => patch(active, v);
  const note = t('Tester notes', 'ملاحظات المختبِر');
  return (
    <>
      <Progress p={p} active={active} select={select} uploading={uploading} />
      <div className="split">
        <CaseList
          p={p}
          active={active}
          select={(id) => {
            if (!uploading) select(id);
          }}
        />
        <section className="card detail">
          <div className="detail-title">
            <div className="flex between">
              <div className="flex badges">
                <span className="scid" dir="ltr">
                  {formattedId(i)}
                </span>
                <span className={'status ' + r.status}>
                  <StatusIcon status={r.status} size={16} />
                  {statusText(ar)[r.status]}
                </span>
                {r.claude === 'confirmed' && (
                  <small>{t('Tested by Claude, checked by a tester', 'اختبره Claude وراجعه مختبِر')}</small>
                )}
                {r.carried && <small>{t('Kept from the previous test run', 'من الجولة السابقة')}</small>}
              </div>
              <div className="flex pager">
                <span>{t(i + 1 + ' of ' + all.length, i + 1 + ' من ' + all.length)}</span>
                <button
                  className="btn icon"
                  onClick={() => select(all[i - 1].id)}
                  disabled={i === 0 || uploading}
                  aria-label={t('Previous scenario', 'السيناريو السابق')}
                >
                  <ChevronLeft className="flip" size={18} />
                </button>
                <button
                  className="btn icon"
                  onClick={() => select(all[i + 1].id)}
                  disabled={i === all.length - 1 || uploading}
                  aria-label={t('Next scenario', 'السيناريو التالي')}
                >
                  <ChevronRight className="flip" size={18} />
                </button>
              </div>
            </div>
            <h2 dir="auto">{s.title}</h2>
          </div>
          <div className="instruction">
            {steps.length > 0 && (
              <>
                <h3>{t('Test steps', 'خطوات الاختبار')}</h3>
                <ol>
                  {steps.map((step, j) => (
                    <li key={j}>
                      <span>{j + 1}</span>
                      <bdi>{step}</bdi>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <div className="expected">
              <h3>
                <CircleDot size={18} />
                {t('Expected result', 'النتيجة المتوقعة')}
              </h3>
              <p dir="auto" className="lines">
                {s.expected}
              </p>
            </div>
          </div>
          {(!locked || r.note || r.files.length > 0) && (
            <div className="record">
              {!locked && (
                <>
                  <div className="flex between">
                    <h3>{t('Test result', 'نتيجة الاختبار')}</h3>
                    {r.status !== 'untested' && (
                      <button className="link reset" onClick={() => change({ status: 'untested', claude: undefined })}>
                        <RotateCcw size={16} />
                        {t('Reset status', 'إعادة تعيين الحالة')}
                      </button>
                    )}
                  </div>
                  {r.claude === 'draft' && (
                    <div className="claude-check">
                      <Sparkles size={18} />
                      <span className="grow">
                        {t(
                          'Tested by Claude. Check the note and evidence, then confirm or choose another result.',
                          'اختبره Claude. راجع الملاحظة والأدلة، ثم أكّد النتيجة أو اختر نتيجة أخرى.',
                        )}
                      </span>
                      <button className="btn primary compact" onClick={() => change({ claude: 'confirmed' })}>
                        <Check size={16} />
                        {t('Confirm', 'تأكيد')}
                      </button>
                    </div>
                  )}
                  <div className="results">
                    {statuses.slice(0, 3).map((k) => (
                      <button
                        key={k}
                        aria-pressed={r.status === k}
                        className={'btn choice ' + k}
                        onClick={() =>
                          // Choosing the same result confirms it. Another one is the tester's own.
                          change({ status: k, claude: r.claude && r.status === k ? 'confirmed' : undefined })
                        }
                      >
                        <StatusIcon status={k} size={18} />
                        {statusText(ar)[k]}
                      </button>
                    ))}
                  </div>
                  {needsEvidence(r) && (
                    <div className="required-note">
                      {t(
                        'Add a note or attach evidence for this result.',
                        'أضف ملاحظة أو أرفق دليلًا لهذه النتيجة.',
                      )}
                    </div>
                  )}
                </>
              )}
              <div className="proof">
                <div>
                  <h3>
                    <label htmlFor="note">{note}</label>
                  </h3>
                  {locked ? (
                    <p dir="auto" className="lines">
                      {r.note || t('No notes', 'لا توجد ملاحظات')}
                    </p>
                  ) : (
                    <textarea
                      id="note"
                      maxLength={8000}
                      rows={r.claude ? 8 : 3}
                      value={r.note}
                      onChange={(e) => change({ note: e.target.value })}
                      placeholder={t('Describe what happened…', 'اكتب ما حدث أثناء الاختبار…')}
                      dir="auto"
                    />
                  )}
                </div>
                <div>
                  <h3>{t('Evidence', 'أدلة الاختبار')}</h3>
                  {!locked && (
                    <>
                      <input
                        aria-label={t('Upload evidence', 'رفع دليل')}
                        hidden
                        type="file"
                        ref={fileInput}
                        multiple
                        accept={mimetypes.join(',')}
                        onChange={(e) => void attach(e.target.files)}
                      />
                      <button
                        className={'drop ' + (drag ? 'over' : '')}
                        disabled={uploading}
                        onClick={() => fileInput.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          dragging(true);
                        }}
                        onDragLeave={() => dragging(false)}
                        onDrop={drop}
                      >
                        {uploading ? <LoaderCircle className="spin" size={21} /> : <CloudUpload size={22} />}
                        <span>
                          {uploading ? (
                            t('Uploading…', 'جارٍ الرفع…')
                          ) : (
                            <>
                              <b>{t('Upload files', 'ارفع الملفات')}</b>
                              {t(' or drag and drop', ' أو اسحبها وأفلتها هنا')}
                            </>
                          )}
                        </span>
                        <small>
                          {t(
                            'Images, PDF, video or TXT · 10 MB each',
                            'صور، PDF، فيديو أو TXT · 10 ميجابايت للملف',
                          )}
                        </small>
                      </button>
                    </>
                  )}
                  {locked && !r.files.length && <p>{t('No attachments', 'لا توجد مرفقات')}</p>}
                  {r.files.map((f) => (
                    <div className="attachment" key={f.id}>
                      {f.type.startsWith('image/') ? <img src={f.url} alt="" /> : <FileText size={18} />}
                      <a href={f.url} download={f.name}>
                        {f.name}
                      </a>
                      {!locked && (
                        <button
                          className="quiet icon"
                          disabled={uploading}
                          onClick={() => change({ files: r.files.filter((x) => x.id !== f.id) })}
                          aria-label={t('Remove attachment', 'حذف المرفق')}
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                  {err && (
                    <div className="required-note" role="alert">
                      {err}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {!locked && (
            <div className="detail-foot flex between">
              <small className="flex" aria-live="polite">
                {saving ? <LoaderCircle className="spin" size={16} /> : !failed && <CheckCheck size={16} />}
                {failed
                  ? t('Changes not saved', 'لم تُحفظ التغييرات')
                  : saving
                    ? t('Saving…', 'جارٍ الحفظ…')
                    : p.revision
                      ? t('All changes saved', 'حُفظت التغييرات')
                      : t('Changes save automatically', 'تُحفظ التغييرات تلقائيًا')}
              </small>
              <button
                className="btn"
                disabled={uploading}
                onClick={() => (i < all.length - 1 ? select(all[i + 1].id) : submit())}
              >
                {i < all.length - 1
                  ? t('Next scenario', 'السيناريو التالي')
                  : t('Submit results', 'إرسال النتائج')}
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
