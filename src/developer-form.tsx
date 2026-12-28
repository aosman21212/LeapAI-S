import { useContext, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Folder,
  EyeOff,
  KeyRound,
  Plus,
  Trash2,
  Layers3,
  Copy,
  Info,
  FileUp,
  Send,
  Pencil,
} from 'lucide-react';
import {
  blankCase,
  blankScenario,
  uid,
  projectTypes,
  validEndpoint,
  type Project,
  type Kind,
  type UseCase,
  type Scenario,
} from './model';
import { ImportCases } from './import-cases';
import { ScenarioForm } from './scenario-form';
import { useText, Language, KindIcon, kindText, endpoints } from './shared';

type Props = {
  p: Project;
  update: (p: Project) => void;
  send: () => void;
  busy: boolean;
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
export function Outline({ p }: { p: Project }) {
  const t = useText(),
    cases = listed(p);
  const jump = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  return (
    <div className="cases">
      <div className="case-search">
        <h2>
          {t('Use cases', 'حالات الاستخدام')}
          <span className="counter">{cases.length}</span>
        </h2>
      </div>
      {cases.map((c, i) => (
        <button key={c.id} className="case-heading" onClick={() => jump('case-' + c.id)}>
          <Folder size={18} />
          <span className="grow">
            <bdi>{c.title || t('Use case', 'حالة الاستخدام') + ' ' + (i + 1)}</bdi>
          </span>
          <small>{c.scenarios.length}</small>
        </button>
      ))}
    </div>
  );
}
export function Developer({ p, update, send, busy, notice }: Props) {
  const ar = useContext(Language),
    t = useText(),
    [show, setShow] = useState(false),
    [importing, setImporting] = useState(false);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [warning, warn] = useState('');
  const [popup, setPopup] = useState<Popup | null>(null);
  const cases = listed(p);
  const fields = p.access,
    types = kindText(ar);
  function edit(patch: Partial<Project>) {
    warn('');
    update({ ...p, ...patch });
  }
  function access(patch: Partial<Project['access']>) {
    edit({ access: { ...fields, ...patch } });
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
    const count = cases.reduce((sum, c) => sum + c.scenarios.length, 0);
    notice(
      t(
        `Imported scenarios: ${count}. Use cases: ${cases.length}.`,
        `السيناريوهات المستوردة: ${count}. حالات الاستخدام: ${cases.length}.`,
      ),
    );
  }
  return (
    <>
      {importing && <ImportCases add={addImported} close={() => setImporting(false)} />}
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
        <div className="dev-layout">
          <section className="card dev-info">
            <h2>
              <Layers3 />
              {t('Project details', 'تفاصيل المشروع')}
            </h2>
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
                <ChevronDown size={17} />
              </span>
            </label>
            <hr />
            <h2>
              <KeyRound />
              {t('Test access', 'بيانات الاختبار')}
            </h2>
            <label>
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
                      {show ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </span>
                </label>
              </>
            )}
            <label>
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
            <div className="tip">
              <Info size={16} />
              {t(
                'Use test accounts only. Anyone with workspace access can view these details.',
                'استخدم حسابات اختبار فقط. يمكن لجميع من لديهم وصول إلى مساحة العمل عرض هذه البيانات.',
              )}
            </div>
          </section>
          <section className="card dev-cases">
            <div className="flex between wrap">
              <h2>
                {t('Use cases', 'حالات الاستخدام')}
                <span className="counter">{cases.length}</span>
              </h2>
              <div className="flex wrap">
                <button type="button" className="link" onClick={() => setImporting(true)}>
                  <FileUp size={17} />
                  {t('Import', 'استيراد')}
                </button>
                <button type="button" className="link" onClick={() => openCase()}>
                  <Plus size={17} />
                  {t('Add use case', 'إضافة حالة استخدام')}
                </button>
              </div>
            </div>
            {!cases.length && (
              <p className="dev-empty">
                {t(
                  'No use cases yet. Add one, or import them from a file.',
                  'لا توجد حالات استخدام بعد. أضف حالة أو استوردها من ملف.',
                )}
              </p>
            )}
            {cases.map((c, i) => (
              <article className="dev-case" key={c.id} id={'case-' + c.id}>
                <div className="flex between dev-case-title">
                  <button
                    className="link"
                    type="button"
                    onClick={() => toggle(c.id)}
                    aria-expanded={!collapsed.includes(c.id)}
                  >
                    {collapsed.includes(c.id) ? <ChevronDown size={18} /> : <ChevronUp size={18} />}{' '}
                    {t('Use case', 'حالة الاستخدام')} {i + 1}
                    {c.title && ' · ' + c.title}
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
                </div>
                <div className="dev-case-content" hidden={collapsed.includes(c.id)}>
                  <ul className="dev-list">
                    {c.scenarios.map((s, j) => (
                      <li key={s.id} className="dev-sc">
                        <button type="button" className="dev-open" onClick={() => editScenario(c, s)}>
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
                  <button
                    type="button"
                    className="link"
                    onClick={() => openScenario(c, blankScenario(), t('Add scenario', 'إضافة سيناريو'))}
                  >
                    <Plus size={17} />
                    {t('Add scenario', 'إضافة سيناريو')}
                  </button>
                </div>
              </article>
            ))}
            <div className="flex between wrap">
              <button type="button" className="btn" onClick={() => openCase()}>
                <Plus size={17} />
                {t('Add use case', 'إضافة حالة استخدام')}
              </button>
              <button type="submit" className="btn primary" disabled={busy}>
                <Send size={17} />
                {t('Send to QA', 'إرسال للجودة')}
              </button>
            </div>
          </section>
        </div>
      </form>
    </>
  );
}
