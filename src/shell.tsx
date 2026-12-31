import { createContext, useContext, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import {
  Bell,
  CircleHelp,
  ClipboardCheck,
  CodeXml,
  FlaskConical,
  Globe,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  MonitorX,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { ChangePassword, SignOutEverywhere } from './account';
import { Language, Modal, preference, remember, useText } from './shared';

export type Role = 'user' | 'admin' | 'superadmin';
export type Account = {
  email: string;
  name: string;
  role: Role;
  disabled: boolean;
  fixed: boolean;
  // Missing when the server does not send notifications.
  notify?: boolean;
  requested: boolean;
  requests?: number;
  lastLoginAt: string;
  // Minutes without activity before sign-out.
  sessionMinutes?: number;
};
// Null means sign-in is off, as in the single-person laptop mode.
export const CurrentAccount = createContext<Account | null>(null);

export function roleText(t: ReturnType<typeof useText>): Record<Role, string> {
  return {
    user: t('User (QA Tester)', 'مستخدم (مختبِر جودة)'),
    admin: t('Admin (Developer)', 'مشرف (مطوّر)'),
    superadmin: t('Superadmin', 'مشرف عام'),
  };
}
export async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/' + path, {
    cache: 'no-store',
    ...(body !== undefined && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Leap-QA': '1' },
      body: JSON.stringify(body),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Failure(String(data.error || res.status));
  return data as T;
}
export class Failure extends Error {}

export function useLanguage() {
  const [ar, setAr] = useState(() => preference('language') === 'ar');
  useEffect(() => {
    document.documentElement.lang = ar ? 'ar' : 'en';
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
  }, [ar]);
  return [
    ar,
    () => {
      setAr(!ar);
      remember('language', ar ? 'en' : 'ar');
    },
  ] as const;
}
export function applyTheme(dark = preference('theme') === 'dark') {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

// The logo with white lines, because it always sits on the brand blue.
export function Brand() {
  return (
    <a className="brand" href="/">
      <img src="/leapai-light.webp" alt="LeapAI" width="241" height="114" />
    </a>
  );
}
export function HeaderTools({ switchLanguage, help }: { switchLanguage: () => void; help: () => void }) {
  const ar = useContext(Language),
    t = useText();
  return (
    <div className="header-tools">
      <button className="language" onClick={switchLanguage} lang={ar ? 'en' : 'ar'}>
        <Globe size={18} />
        <span>{ar ? 'English' : 'العربية'}</span>
      </button>
      <button className="icon" onClick={help} aria-label={t('Help', 'المساعدة')}>
        <CircleHelp size={18} />
      </button>
    </div>
  );
}

function AccountMenu() {
  const account = useContext(CurrentAccount),
    t = useText();
  const [open, setOpen] = useState(false),
    [dialog, setDialog] = useState<'password' | 'everywhere' | null>(null),
    [notify, setNotify] = useState(account?.notify),
    [dark, setDark] = useState(() => preference('theme') === 'dark');
  const show = (next: 'password' | 'everywhere') => {
    setOpen(false);
    setDialog(next);
  };
  const label = account?.name || t('Settings', 'الإعدادات');
  return (
    <div className="account">
      <button
        className="account-button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      >
        <span className="avatar" aria-hidden>
          {Array.from(label)[0].toUpperCase()}
        </span>
        <span className="grow">
          <bdi>{label}</bdi>
          {account && <small>{roleText(t)[account.role]}</small>}
        </span>
      </button>
      {open && (
        <>
          <button className="veil" aria-label={t('Close', 'إغلاق')} onClick={() => setOpen(false)} />
          <div className="menu">
            {account && (
              <p>
                <bdi>{account.email}</bdi>
                <small>{roleText(t)[account.role]}</small>
              </p>
            )}
            <button
              onClick={() => {
                remember('theme', dark ? 'light' : 'dark');
                applyTheme(!dark);
                setDark(!dark);
              }}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
              {dark ? t('Light theme', 'المظهر الفاتح') : t('Dark theme', 'المظهر الداكن')}
            </button>
            {notify !== undefined && (
              <button
                aria-pressed={notify}
                onClick={() => {
                  void call('auth/notifications', { enabled: !notify }).then(
                    () => setNotify(!notify),
                    () => alert(t('Could not save. Try again.', 'تعذّر الحفظ. حاول مرة أخرى.')),
                  );
                }}
              >
                <Bell size={16} />
                <span className="grow">{t('Email notifications', 'إشعارات البريد')}</span>
                <small>{notify ? t('On', 'مفعّلة') : t('Off', 'متوقفة')}</small>
              </button>
            )}
            {account && (
              <>
                <button onClick={() => show('password')}>
                  <KeyRound size={16} />
                  {t('Change password', 'تغيير كلمة المرور')}
                </button>
                <button onClick={() => show('everywhere')}>
                  <MonitorX size={16} />
                  {t('Sign out of all devices', 'تسجيل الخروج من جميع الأجهزة')}
                </button>
              </>
            )}
            {account && (
              <button
                onClick={() => {
                  void call('auth/logout', {}).then(
                    () => location.assign('/qa'),
                    () => alert(t('Could not sign out. Try again.', 'تعذّر تسجيل الخروج. حاول مرة أخرى.')),
                  );
                }}
              >
                <LogOut size={16} className="flip" />
                {t('Sign out', 'تسجيل الخروج')}
              </button>
            )}
          </div>
        </>
      )}
      {dialog === 'password' && <ChangePassword close={() => setDialog(null)} />}
      {dialog === 'everywhere' && <SignOutEverywhere close={() => setDialog(null)} />}
    </div>
  );
}

type Page = 'developer' | 'qa' | 'users' | 'dashboard';
type ShellProps = {
  page: Page;
  title: string;
  badge?: string;
  subtitle?: string;
  // Buttons beside the title. Actions go on the other side.
  lead?: ReactNode;
  actions?: ReactNode;
  switchLanguage: () => void;
  help: () => void;
  navigate?: (e: MouseEvent, href: string) => void;
  children: ReactNode;
};
export function Shell(props: ShellProps) {
  const { page, title, badge, subtitle, lead, actions, navigate, children } = props;
  const account = useContext(CurrentAccount),
    t = useText();
  const [drawer, setDrawer] = useState(false);
  const link = (target: Page, content: ReactNode, className?: string) => (
    <a
      href={'/' + target}
      className={className}
      aria-current={page === target ? 'page' : undefined}
      onClick={(e) => navigate?.(e, '/' + target)}
    >
      {content}
    </a>
  );
  return (
    <div className="shell">
      {drawer && (
        <button
          className="drawer-veil"
          aria-label={t('Close menu', 'إغلاق القائمة')}
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className={'sidebar' + (drawer ? ' open' : '')}>
        <div className="sidebar-top">
          <Brand />
          <button
            className="icon drawer-close"
            aria-label={t('Close menu', 'إغلاق القائمة')}
            onClick={() => setDrawer(false)}
          >
            <X size={20} />
          </button>
        </div>
        <nav className="side-nav" aria-label={t('Pages', 'الصفحات')}>
          {link(
            'dashboard',
            <>
              <LayoutDashboard size={20} />
              <span className="grow">{t('Dashboard', 'لوحة النتائج')}</span>
            </>,
            'side-link',
          )}
          {account?.role !== 'user' &&
            link(
              'developer',
              <>
                <CodeXml size={20} />
                <span className="grow">{t('Developer', 'المطوّر')}</span>
              </>,
              'side-link',
            )}
          {link(
            'qa',
            <>
              <FlaskConical size={20} />
              <span className="grow">{t('QA Tester', 'مختبِر الجودة')}</span>
            </>,
            'side-link',
          )}
          {account?.role === 'superadmin' &&
            link(
              'users',
              <>
                <Users size={20} />
                <span className="grow">{t('Users', 'المستخدمون')}</span>
                {!!account.requests && (
                  <span className="counter alert" title={t('Developer requests', 'طلبات المطوّرين')}>
                    {account.requests}
                  </span>
                )}
              </>,
              'side-link',
            )}
        </nav>
        <div className="sidebar-foot">
          <HeaderTools {...props} />
          <AccountMenu />
        </div>
      </aside>
      <div className="workspace">
        <div className="mobile-bar">
          <button
            className="icon"
            aria-label={t('Open menu', 'فتح القائمة')}
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
          >
            <Menu size={20} />
          </button>
          <Brand />
        </div>
        <main>
          <header className="page-head">
            <div className="page-title">
              <div className="page-line">
                <h1>
                  <bdi>{title}</bdi>
                </h1>
                {badge && <span className="pill tint">{badge}</span>}
                {lead}
              </div>
              {subtitle && <p>{subtitle}</p>}
            </div>
            {actions && <div className="actions">{actions}</div>}
          </header>
          {children}
        </main>
      </div>
    </div>
  );
}

export function HelpContent() {
  const t = useText();
  return (
    <div className="help">
      <h3>
        <CodeXml size={18} />
        {t('Developer', 'المطوّر')}
      </h3>
      <p>
        {t(
          'Create a project with test access, then add use cases and scenarios, or import them from Excel or CSV. Send it to QA. If your team uses Claude, link the GitHub repository and Claude can write scenarios from the code. To update a project that already has results, open Projects and make a copy.',
          'أنشئ مشروعًا وأضف بيانات الاختبار وحالات الاستخدام والسيناريوهات، أو استوردها من ملف Excel أو CSV، ثم أرسله للجودة. إذا كان فريقك يستخدم Claude، فاربط مستودع GitHub ليكتب السيناريوهات من الكود. لتحديث مشروع له نتائج سابقة يمكنك نسخه من قائمة المشاريع.',
        )}
      </p>
      <h3>
        <FlaskConical size={18} />
        {t('QA Tester', 'مختبِر الجودة')}
      </h3>
      <p>
        {t(
          'Choose a project to start testing. Use Switch project to return to the list. Open Test access for account details. Record a result for each scenario. Failed or blocked tests require a note or file. Changes save automatically. Test with Claude fills in draft results; confirm each one before you submit. After a fix, Test again repeats them.',
          'اختر مشروعًا لبدء الاختبار. اضغط على «تغيير المشروع» للعودة إلى القائمة. افتح بيانات الاختبار لعرض تفاصيل الحساب. سجّل نتيجة لكل سيناريو، وأرفق دليلًا أو ملاحظة عند الفشل أو التعذّر. تُحفظ التغييرات تلقائيًا. يسجّل «الاختبار بواسطة Claude» نتائج أولية، فأكّد كل نتيجة قبل الإرسال. وبعد الإصلاح يعيد زر «إعادة الاختبار» اختبارها.',
        )}
      </p>
      <h3>
        <ClipboardCheck size={18} />
        {t('Reports', 'التقارير')}
      </h3>
      <p>
        {t(
          'Enter your name and submit to lock the test run. Download the report with attachments or print it to PDF. Test access details are excluded.',
          'أدخل اسمك وأرسل النتائج لتثبيت سجل الاختبار. نزّل التقرير بالمرفقات أو اطبعه بصيغة PDF. لا يتضمن التقرير بيانات الدخول.',
        )}
      </p>
    </div>
  );
}
export function HelpModal({ close, children }: { close: () => void; children: ReactNode }) {
  const t = useText();
  return (
    <Modal title={t('Using LeapAI QA', 'استخدام منصة LeapAI للجودة')} close={close}>
      {children}
    </Modal>
  );
}
