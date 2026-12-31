import { useContext, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Folder,
  FolderOpen,
  EyeOff,
  KeyRound,
  Plus,
  Trash2,
  Copy,
  Info,
  FileUp,
  Sparkles,
  Pencil,
} from 'lucide-react';
import {
  blankCase,
  blankScenario,
  uid,
  formattedId,
  projectTypes,
  validCode,
  validEndpoint,
  type Project,
  type Kind,
  type UseCase,
  type Scenario,
} from './model';
import { ImportCases } from './import-cases';
import { ClaudeDraft, claudeOn, CodeCheck } from './claude';
import { ScenarioForm } from './scenario-form';
import { useText, Language, KindIcon, kindText, endpoints } from './shared';

type Props = {
  p: Project;
  update: (p: Project) => void;
  send: () => void;
  notice: (text: string) => void;
};
type Popup = {
  key: string;
  heading: string;
  caseId?: string;
  title?: string;
  scenario?: Scenario;
  incomplete?: boolean;
};
const blankSc = (s: Scenario) => !s.title && !s.steps && !s.expected;
const blank = (c: UseCase) => !c.title && c.scenarios.every(blankSc);
// Every new project starts with one empty use case. Show it as an empty list.
const listed = (p: Project) => (p.cases.every(blank) ? [] : p.cases);
export const countCases = (p: Project) => listed(p).length;
export function Developer({ p, update, send, notice }: Props) {
  const ar = useContext(Language),
    t = useText(),
    [show, setShow] = useState(false),
    [importing, setImporting] = useState(false),
    [writing, setWriting] = useState(false);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [warning, warn] = useState('');
  const [popup, setPopup] = useState<Popup | null>(null);
  const cases = listed(p),
    all = cases.flatMap((c) => c.scenarios),
    goodCode = !p.code || validCode(p.code),
    ready = !!p.name.trim() && validEndpoint(p) && goodCode;
  // A project that is already with QA opens on its scenarios.
  const [details, showDetails] = useState(!(p.revision && ready));
  const fields = p.access,
    types = kindText(ar);
  function edit(patch: Partial<Project>) {
    warn('');
    update({ ...p, ...patch });
  }
  function access(patch: Partial<Project['access']>) {
    edit({ access: { ...fields, ...patch } });
  }
  function editCode(patch: { repository?: string; branch?: string }) {
    const code = { repository: '', branch: '', ...p.code, ...patch };
    code.repository = code.repository.trim();
    code.branch = code.branch.trim();
    edit({ code: code.repository || code.branch ? code : undefined });
  }
  function writeWithClaude() {
    if (p.code?.repository && goodCode) return setWriting(true);
    showDetails(true);
    warn(
      t(
        'Add the GitHub address of the code first, such as https://github.com/company/project.',
        'أضف أولًا رابط الكود على GitHub، مثل https://github.com/company/project.',
      ),
    );
    jump('repository');
  }
  function changeCase(c: UseCase, patch: Partial<UseCase>) {
    edit({ cases: p.cases.map((x) => (x.id === c.id ? { ...x, ...patch } : x)) });
  }
  function open(next: Omit<Popup, 'key'>) {
    setPopup({ key: uid(), ...next });
  }
  const openCase = (incomplete = false) =>
    open({
      heading: t('Add use case', 'إضافة حالة استخدام'),
      title: '',
      scenario: blankScenario(),
      incomplete,
    });
  // Also asks for the use case name while it is missing.
  const openScenario = (c: UseCase, scenario: Scenario, heading: string, incomplete = false) =>
    open({ heading, caseId: c.id, title: c.title.trim() ? undefined : '', scenario, incomplete });
  const editScenario = (c: UseCase, s: Scenario, incomplete = false) =>
    openScenario(c, s, t('Edit scenario', 'تعديل السيناريو'), incomplete);
  const rename = (c: UseCase, incomplete = false) =>
    open({
      heading: t('Rename use case', 'إعادة تسمية حالة الاستخدام'),
      caseId: c.id,
      title: c.title,
      incomplete,
    });
  function savePopup(title?: string, s?: Scenario) {
    const c = p.cases.find((x) => x.id === popup?.caseId);
    if (!c) {
      const added = { ...blankCase(), title: title!, scenarios: [s!] };
      edit({ cases: [...cases, added] });
      jump('case-' + added.id);
    } else {
      const patch: Partial<UseCase> = title === undefined ? {} : { title };
      if (s)
        patch.scenarios = c.scenarios.some((x) => x.id === s.id)
          ? c.scenarios.map((x) => (x.id === s.id ? s : x))
          : [...c.scenarios.filter((x) => !blankSc(x)), s];
      changeCase(c, patch);
    }
    setPopup(null);
  }
  function toggle(id: string) {
    setCollapsed((old) => (old.includes(id) ? old.filter((k) => k !== id) : [...old, id]));
  }
  function jump(id: string) {
    setTimeout(() => {
      const el = document.getElementById(id);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
  }
  function validate() {
    const missing = (key: string) => {
      warn(
        t(
          'Complete the highlighted field before sending to QA.',
          'أكمل الحقل المحدد قبل الإرسال لفريق الجودة.',
        ),
      );
      jump(key);
    };
    if (!ready) showDetails(true);
    if (!p.name.trim()) return missing('name');
    if (!validEndpoint(p)) {
      jump('endpoint');
      return warn(
        p.type === 'whatsapp'
          ? t('Enter a valid number with the country code.', 'أدخل رقمًا صحيحًا مع مفتاح الدولة.')
          : p.type === 'website' || p.type === 'api'
            ? t(
                'Enter a valid URL starting with https:// or http://.',
                'أدخل رابطًا يبدأ بـ https:// أو http://.',
              )
            : t('Add the test access details.', 'أضف تفاصيل الوصول للاختبار.'),
      );
    }
    if (!goodCode) {
      jump('repository');
      return warn(
        t(
          'Enter a GitHub address such as https://github.com/company/project, and a valid branch name.',
          'أدخل رابط GitHub مثل https://github.com/company/project واسم فرع صحيحًا.',
        ),
      );
    }
    if (!cases.length) return openCase(true);
    for (const c of cases) {
      const s = c.scenarios.find((x) => !x.title.trim() || !x.expected.trim());
      if (s) return editScenario(c, s, true);
      if (!c.title.trim()) return rename(c, true);
    }
    send();
  }
  function remove(content: boolean) {
    return (
      !content || window.confirm(t('Remove this item and its contents?', 'هل تريد حذف هذا العنصر ومحتوياته؟'))
    );
  }
  function addImported(cases: UseCase[]) {
    // Replace the empty use case that every new project starts with.
    const kept = p.cases.filter((c) => !blank(c));
    if (kept.length + cases.length > 150) {
      window.alert(t('A project can have up to 150 use cases.', 'الحد الأقصى للمشروع 150 حالة استخدام.'));
      return;
    }
    edit({ cases: [...kept, ...cases] });
    setImporting(false);
    setWriting(false);
    const count = cases.reduce((sum, c) => sum + c.scenarios.length, 0);
    notice(
      t(
        `Added scenarios: ${count}. Use cases: ${cases.length}.`,
        `السيناريوهات المضافة: ${count}. حالات الاستخدام: ${cases.length}.`,
      ),
    );
  }
  return (
    <>
      {importing && <ImportCases add={addImported} close={() => setImporting(false)} />}
      {writing && <ClaudeDraft p={p} add={addImported} close={() => setWriting(false)} />}
      {popup && <ScenarioForm {...popup} key={popup.key} save={savePopup} close={() => setPopup(null)} />}
      <form
        id="project-form"
        onSubmit={(e) => {
          e.preventDefault();
          validate();
        }}
        noValidate
      >
        {warning && (
          <div className="warning sticky" role="alert">
            {warning}
          </div>
        )}
        <div className="split">
          <aside className="card outline">
            <div className="flex between">
              <h2 className="label">{t('Use cases', 'حالات الاستخدام')}</h2>
              <small className="mono">
                {t(
                  all.length + (all.length === 1 ? ' scenario' : ' scenarios'),
                  'السيناريوهات: ' + all.length,
                )}
              </small>
            </div>
            {cases.length > 0 && (
              <nav aria-label={t('Use cases', 'حالات الاستخدام')}>
                {cases.map((c, i) => (
                  <button
                    type="button"
                    key={c.id}
                    className="case-heading"
                    onClick={() =>
                      document
                        .getElementById('case-' + c.id)
                        ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                    }
                  >
                    {collapsed.includes(c.id) ? <Folder size={18} /> : <FolderOpen size={18} />}
                    <span className="grow">
                      {i + 1}. <bdi>{c.title || t('Use case', 'حالة الاستخدام')}</bdi>
                    </span>
                    <small className="mono">{c.scenarios.length}</small>
                  </button>
                ))}
              </nav>
            )}
            <button type="button" className="btn dashed" onClick={() => openCase()}>
              <Plus size={18} />
              {t('Add use case', 'إضافة حالة استخدام')}
            </button>
            <button type="button" className="link" onClick={() => setImporting(true)}>
              <FileUp size={16} />
              {t('Import from Excel or CSV', 'استيراد من Excel أو CSV')}
            </button>
            {claudeOn && (
              <button type="button" className="link" onClick={writeWithClaude}>
                <Sparkles size={16} />
                {t('Write scenarios with Claude', 'كتابة السيناريوهات بواسطة Claude')}
              </button>
            )}
          </aside>
          <div className="stack">
            <section className="card">
              <header className="card-head">
                <button
                  type="button"
                  className="card-toggle"
                  aria-expanded={details}
                  onClick={() => showDetails(!details)}
                >
                  {details ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  <h2>{t('Project details', 'تفاصيل المشروع')}</h2>
                </button>
                {!details && <small>{types[p.type]}</small>}
              </header>
              <div className="dev-info" hidden={!details}>
                <label>
                  {t('Project name', 'اسم المشروع')}
                  <input
                    id="name"
                    dir="auto"
                    placeholder={t('Enter project name', 'أدخل اسم المشروع')}
                    value={p.name}
                    maxLength={200}
                    onChange={(e) => edit({ name: e.target.value })}
                    required
                  />
                </label>
                <label>
                  {t('Project type', 'نوع المشروع')}
                  <span className="type-field">
                    <KindIcon type={p.type} />
                    <select
                      value={p.type}
                      onChange={(e) => {
                        const type = e.target.value as Kind;
                        edit({ type, access: { ...p.access, endpoint: '', user: '', password: '' } });
                      }}
                    >
                      {projectTypes.map((k) => (
                        <option key={k} value={k}>
                          {types[k]}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} />
                  </span>
                </label>
                <h3>
                  <KeyRound size={18} />
                  {t('Test access', 'بيانات الاختبار')}
                </h3>
                <label className="full">
                  {endpoints(ar)[p.type]}
                  <input
                    id="endpoint"
                    dir="ltr"
                    type={p.type === 'whatsapp' ? 'tel' : 'text'}
                    value={fields.endpoint}
                    maxLength={2048}
                    onChange={(e) => access({ endpoint: e.target.value })}
                    placeholder={
                      p.type === 'whatsapp'
                        ? '+966 5X XXX XXXX'
                        : p.type === 'website' || p.type === 'api'
                          ? 'https://test.example.com'
                          : t('Enter access details', 'أدخل بيانات الوصول')
                    }
                    required
                  />
                </label>
                {p.type !== 'whatsapp' && (
                  <>
                    <label>
                      {p.type === 'api'
                        ? t('Client ID', 'معرّف العميل')
                        : t('Test username or email', 'اسم مستخدم الاختبار أو بريده')}
                      <input
                        autoComplete="off"
                        dir="auto"
                        maxLength={500}
                        placeholder={t('Optional', 'اختياري')}
                        value={fields.user}
                        onChange={(e) => access({ user: e.target.value })}
                      />
                    </label>
                    <label>
                      {p.type === 'api'
                        ? t('Test token', 'رمز وصول الاختبار')
                        : t('Test password', 'كلمة مرور الاختبار')}
                      <span className="pass-field">
                        <input
                          dir="ltr"
                          type={show ? 'text' : 'password'}
                          placeholder={t('Optional', 'اختياري')}
                          autoComplete="new-password"
                          maxLength={500}
                          value={fields.password}
                          onChange={(e) => access({ password: e.target.value })}
                        />
                        <button
                          className="icon quiet"
                          type="button"
                          onClick={() => setShow(!show)}
                          aria-label={t('Show or hide password', 'إظهار كلمة المرور أو إخفاؤها')}
                        >
                          {show ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </span>
                    </label>
                  </>
                )}
                <label className="full">
                  {t('Access notes', 'ملاحظات الوصول')}
                  <textarea
                    maxLength={8000}
                    rows={3}
                    value={fields.notes}
                    dir="auto"
                    onChange={(e) => access({ notes: e.target.value })}
                    placeholder={t('Optional setup instructions', 'تعليمات إضافية (اختياري)')}
                  />
                </label>
                {(claudeOn || p.code) && (
                  <>
                    <h3>
                      <Sparkles size={18} />
                      {t('Code for Claude', 'الكود لـ Claude')}
                    </h3>
                    <label>
                      {t('GitHub repository', 'مستودع GitHub')}
                      <input
                        id="repository"
                        dir="ltr"
                        maxLength={300}
                        placeholder="https://github.com/company/project"
                        value={p.code?.repository || ''}
                        onChange={(e) => editCode({ repository: e.target.value })}
                        onBlur={() => {
                          // GitHub's copy button adds .git to the address.
                          const repository = p.code?.repository.replace(/\/$/, '').replace(/\.git$/, '');
                          if (repository !== p.code?.repository) editCode({ repository });
                        }}
                      />
                    </label>
                    <label>
                      {t('Branch', 'الفرع')}
                      <input
                        dir="ltr"
                        maxLength={200}
                        placeholder={t('Optional: the default branch', 'اختياري: الفرع الافتراضي')}
                        value={p.code?.branch || ''}
                        onChange={(e) => editCode({ branch: e.target.value })}
                      />
                    </label>
                    {/* A changed address starts without an answer. */}
                    {claudeOn && <CodeCheck key={p.code?.repository + ' ' + p.code?.branch} code={p.code} />}
                  </>
                )}
                <div className="tip">
                  <Info size={16} />
                  {t(
                    'Use test accounts only. Anyone with workspace access can view these details.',
                    'استخدم حسابات اختبار فقط. يمكن لجميع من لديهم وصول إلى مساحة العمل عرض هذه البيانات.',
                  )}
                </div>
              </div>
            </section>
            {!cases.length && (
              <p className="card dev-empty">
                {t(
                  'No use cases yet. Add one, or import them from a file.',
                  'لا توجد حالات استخدام بعد. أضف حالة أو استوردها من ملف.',
                )}
              </p>
            )}
            {cases.map((c, i) => (
              <article className="card dev-case" key={c.id} id={'case-' + c.id}>
                <header className="card-head">
                  <button
                    className="card-toggle"
                    type="button"
                    onClick={() => toggle(c.id)}
                    aria-expanded={!collapsed.includes(c.id)}
                  >
                    {collapsed.includes(c.id) ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
                    <h2>
                      <span>
                        {t('Use case', 'حالة الاستخدام')} {i + 1}
                        {c.title && (
                          <>
                            {' · '}
                            <bdi>{c.title}</bdi>
                          </>
                        )}
                      </span>
                    </h2>
                  </button>
                  <div className="flex">
                    <button
                      type="button"
                      className="quiet icon"
                      aria-label={t('Rename use case', 'إعادة تسمية حالة الاستخدام')}
                      title={t('Rename use case', 'إعادة تسمية حالة الاستخدام')}
                      onClick={() => rename(c)}
                    >
                      <Pencil size={16} />
                    </button>
                    {p.cases.length > 1 && (
                      <button
                        type="button"
                        className="quiet icon danger"
                        aria-label={t('Remove use case', 'حذف حالة الاستخدام')}
                        onClick={() => {
                          if (
                            remove(
                              Boolean(c.title || c.scenarios.some((s) => s.title || s.expected || s.steps)),
                            )
                          )
                            edit({ cases: p.cases.filter((x) => x.id !== c.id) });
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </header>
                <div hidden={collapsed.includes(c.id)}>
                  <ul className="dev-list">
                    {c.scenarios.map((s, j) => (
                      <li key={s.id} className="dev-sc">
                        <button type="button" className="dev-open" onClick={() => editScenario(c, s)}>
                          <span className="scid" dir="ltr">
                            {formattedId(all.indexOf(s))}
                          </span>
                          <strong>
                            <bdi>{s.title || t('Scenario', 'السيناريو') + ' ' + (j + 1)}</bdi>
                          </strong>
                          {s.title.trim() && s.expected.trim() ? (
                            <small>
                              <bdi>{s.expected}</bdi>
                            </small>
                          ) : (
                            <small className="danger">{t('Incomplete', 'غير مكتمل')}</small>
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={t('Duplicate scenario', 'تكرار السيناريو')}
                          className="icon quiet"
                          title={t('Duplicate scenario', 'تكرار السيناريو')}
                          onClick={() =>
                            openScenario(
                              c,
                              { ...s, id: blankScenario().id },
                              t('Duplicate scenario', 'تكرار السيناريو'),
                            )
                          }
                        >
                          <Copy size={16} />
                        </button>
                        {c.scenarios.length > 1 && (
                          <button
                            type="button"
                            aria-label={t('Remove scenario', 'حذف السيناريو')}
                            className="icon quiet danger"
                            onClick={() => {
                              if (remove(!blankSc(s)))
                                changeCase(c, { scenarios: c.scenarios.filter((x) => x.id !== s.id) });
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <footer className="card-foot">
                    <button
                      type="button"
                      className="link"
                      onClick={() => openScenario(c, blankScenario(), t('Add scenario', 'إضافة سيناريو'))}
                    >
                      <Plus size={18} />
                      {t('Add scenario', 'إضافة سيناريو')}
                    </button>
                  </footer>
                </div>
              </article>
            ))}
          </div>
        </div>
      </form>
    </>
  );
}
