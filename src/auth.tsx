import { useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CircleCheck, CodeXml, FlaskConical, Languages, LoaderCircle, Paperclip, Plus } from 'lucide-react';
import { Idle } from './idle';
import { explain, PasswordField, useTask } from './password';
import { dateLocale, Language, preference, useText } from './shared';
import {
  Brand,
  call,
  CurrentAccount,
  Failure,
  HeaderTools,
  HelpContent,
  HelpModal,
  roleText,
  Shell,
  useLanguage,
  type Account,
  type Role,
} from './shell';

const roles: Role[] = ['user', 'admin', 'superadmin'];

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
function GitHubIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

function Pitch() {
  const t = useText();
  return (
    <section className="pitch">
      <Brand />
      <div>
        <p className="pitch-title">
          {t(
            'Publish test scenarios, run them, and lock clear QA reports.',
            'انشر سيناريوهات الاختبار ونفّذها واعتمد تقارير جودة واضحة.',
          )}
        </p>
        <p>
          {t(
            'Built for developers, QA testers, and leads to track every scenario across Web, WhatsApp, and custom systems in English and Arabic.',
            'منصة للمطوّرين ومختبِري الجودة وقادة الفرق لمتابعة كل سيناريو على الويب وواتساب والأنظمة الخاصة، بالعربية والإنجليزية.',
          )}
        </p>
        <ul>
          <li>
            <CircleCheck size={20} />
            {t(
              'Structured use cases with step-by-step expected results',
              'حالات استخدام منظّمة بخطوات ونتائج متوقعة',
            )}
          </li>
          <li>
            <Paperclip size={20} />
            {t(
              'Inline tester notes and screenshot or video evidence',
              'ملاحظات المختبِر مع أدلة بالصور أو الفيديو',
            )}
          </li>
          <li>
            <Languages size={20} />
            {t(
              'Full English & Arabic RTL support with light and dark modes',
              'دعم كامل للعربية والإنجليزية بمظهر فاتح وداكن',
            )}
          </li>
        </ul>
      </div>
      <small>{t('LeapAI QA Orchestration Platform', 'منصة LeapAI لإدارة اختبارات الجودة')}</small>
    </section>
  );
}

type Mode = 'signin' | 'signup' | 'reset';
function Login({ done, reason }: { done: (account: Account) => void; reason: string }) {
  const t = useText();
  const providers = (document.documentElement.dataset.providers || '').split(' ').filter(Boolean);
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState(''),
    [name, setName] = useState(''),
    [password, setPassword] = useState(''),
    [developer, setDeveloper] = useState(false),
    [code, setCode] = useState('');
  const [challenge, setChallenge] = useState(''),
    [wait, setWait] = useState(0);
  const { busy, error, setError, run } = useTask();
  useEffect(() => {
    if (reason) setError(reason);
    const failed = new URLSearchParams(location.search).get('signin');
    if (failed) {
      setError(failed);
      history.replaceState(null, '', location.pathname);
    }
  }, []);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  function go(next: Mode) {
    setMode(next);
    setChallenge('');
    setPassword('');
    setError('');
  }
  const send = () =>
    run(async () => {
      const res = await call<Account | { challenge: string }>('auth/' + mode, {
        email,
        password,
        name,
        developer,
      });
      // Without a challenge there is no code to enter, and the session is already open.
      if (!('challenge' in res)) return done(res);
      setChallenge(res.challenge);
      setCode('');
      setWait(60);
    });
  const verify = () =>
    run(async () =>
      done(await call<Account>('auth/verify', { challenge, code, ...(mode === 'reset' && { password }) })),
    );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void (challenge ? verify() : send());
  };
  const titles = {
    signin: t('Sign in to LeapAI', 'تسجيل الدخول إلى LeapAI'),
    signup: t('Create your LeapAI account', 'أنشئ حسابك في LeapAI'),
    reset: t('Reset your password', 'إعادة تعيين كلمة المرور'),
  };
  const subtitles = {
    signin: t(
      'Enter your work credentials to continue to your workspace.',
      'أدخل بيانات العمل للمتابعة إلى مساحة عملك.',
    ),
    signup: t(
      'Run test scenarios and export the report with your team',
      'نفّذ سيناريوهات الاختبار وصدّر التقرير مع فريقك',
    ),
    reset: t('We will email you a 6-digit code', 'سنرسل إليك رمزًا من 6 أرقام عبر البريد'),
  };
  const buttons = {
    signin: t('Sign in', 'تسجيل الدخول'),
    signup: t('Create account', 'إنشاء الحساب'),
    reset: t('Email me a code', 'أرسل الرمز'),
  };
  return (
    <form className="card login" onSubmit={submit}>
      <div>
        <h1>{challenge ? t('Check your email', 'تحقق من بريدك') : titles[mode]}</h1>
        <p className="subtitle">
          {challenge ? (
            <>
              {mode === 'reset'
                ? t(
                    'If this account exists, we sent a 6-digit code to ',
                    'إذا كان الحساب موجودًا، فقد أرسلنا رمزًا من 6 أرقام إلى ',
                  )
                : t('Enter the 6-digit code sent to ', 'أدخل الرمز المكوّن من 6 أرقام المرسل إلى ')}
              <bdi>{email.trim()}</bdi>
            </>
          ) : (
            subtitles[mode]
          )}
        </p>
      </div>
      {error && (
        <div className="warning" role="alert">
          {explain(error, t)}
        </div>
      )}
      {challenge ? (
        <>
          <label className="field">
            {t('Code', 'الرمز')}
            <input
              className="code-input"
              dir="ltr"
              autoFocus
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(e) =>
                // Arabic keyboards can type Arabic-Indic digits.
                setCode(
                  e.target.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, ''),
                )
              }
            />
          </label>
          {mode === 'reset' && <PasswordField fresh value={password} change={setPassword} />}
        </>
      ) : (
        <>
          {mode === 'signup' && (
            <label className="field">
              {t('Full name', 'الاسم الكامل')}
              <input
                dir="auto"
                required
                maxLength={150}
                autoComplete="off"
                placeholder={t('Your full name', 'اسمك الكامل')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <label className="field">
            {t('Work email', 'بريد العمل')}
            <input
              type="email"
              dir="ltr"
              required
              maxLength={254}
              autoComplete="off"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {mode === 'signup' && (
            <fieldset className="field">
              <legend>{t('Workspace role', 'الدور في مساحة العمل')}</legend>
              <div className="segmented">
                <label>
                  <input type="radio" name="role" checked={developer} onChange={() => setDeveloper(true)} />
                  <CodeXml size={16} />
                  {t('Developer', 'المطوّر')}
                </label>
                <label>
                  <input type="radio" name="role" checked={!developer} onChange={() => setDeveloper(false)} />
                  <FlaskConical size={16} />
                  {t('QA Tester', 'مختبِر الجودة')}
                </label>
              </div>
              {developer && (
                <small>
                  {t(
                    'A superadmin approves Developer access. Until then, you can work as a QA Tester.',
                    'يوافق المشرف العام على صلاحية المطوّر. حتى ذلك الحين يمكنك العمل كمختبِر جودة.',
                  )}
                </small>
              )}
            </fieldset>
          )}
          {mode !== 'reset' && (
            <PasswordField
              key={mode}
              fresh={mode === 'signup'}
              value={password}
              change={setPassword}
              forgot={mode === 'signin' ? () => go('reset') : undefined}
            />
          )}
        </>
      )}
      <button className="btn primary wide" type="submit" disabled={busy}>
        {busy && <LoaderCircle size={16} className="spin" />}
        {!challenge
          ? buttons[mode]
          : mode === 'reset'
            ? t('Save password and sign in', 'حفظ كلمة المرور والدخول')
            : t('Continue', 'متابعة')}
      </button>
      {!challenge && mode !== 'reset' && providers.length > 0 && (
        <>
          <div className="or">{t('or continue with', 'أو المتابعة عبر')}</div>
          <div className="providers">
            {providers.includes('google') && (
              <a className="btn" href="/api/auth/google">
                <GoogleIcon />
                Google
              </a>
            )}
            {providers.includes('github') && (
              <a className="btn" href="/api/auth/github">
                <GitHubIcon />
                GitHub
              </a>
            )}
          </div>
        </>
      )}
      <div className="login-foot">
        {challenge ? (
          <>
            <button type="button" className="link" onClick={() => go(mode)}>
              {t('Back', 'رجوع')}
            </button>
            <button type="button" className="link" disabled={busy || wait > 0} onClick={() => void send()}>
              {wait
                ? t(`Resend in ${wait}s`, `إعادة الإرسال بعد ${wait} ث`)
                : t('Send a new code', 'إرسال رمز جديد')}
            </button>
          </>
        ) : mode === 'signin' ? (
          <span>
            {t('New to LeapAI? ', 'جديد على LeapAI؟ ')}
            <button type="button" className="link" onClick={() => go('signup')}>
              {t('Create an account', 'أنشئ حسابًا')}
            </button>
          </span>
        ) : (
          <span>
            {mode === 'signup' && t('Already have an account? ', 'لديك حساب؟ ')}
            <button type="button" className="link" onClick={() => go('signin')}>
              {mode === 'signup' ? t('Sign in', 'سجّل الدخول') : t('Back to sign in', 'العودة لتسجيل الدخول')}
            </button>
          </span>
        )}
      </div>
    </form>
  );
}

function Accounts({ settled }: { settled: () => void }) {
  const me = useContext(CurrentAccount)!,
    ar = useContext(Language),
    t = useText(),
    names = roleText(t);
  const [list, setList] = useState<Account[] | null>(null);
  const [email, setEmail] = useState(''),
    [name, setName] = useState(''),
    [role, setRole] = useState<Role>('user');
  const { busy, error, run } = useTask();
  useEffect(() => {
    void run(async () => setList(await call<Account[]>('users')));
  }, []);
  const change = (user: Account, next: { role?: Role; disabled?: boolean; decline?: boolean }) =>
    run(async () => {
      const { email, role, disabled } = user;
      const saved = await call<Account>('users/update', { email, role, disabled, ...next });
      setList((prev) => prev!.map((x) => (x.email === saved.email ? saved : x)));
      if (user.requested && !saved.requested) settled();
    });
  const options = roles.map((r) => (
    <option key={r} value={r}>
      {names[r]}
    </option>
  ));
  return (
    <>
      {error && (
        <div className="warning" role="alert">
          {explain(error, t)}
        </div>
      )}
      <div className="split">
        <form
          className="card user-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const saved = await call<Account>('users', { email, name, role });
              setList((prev) => [...(prev || []), saved].sort((a, b) => a.email.localeCompare(b.email)));
              setEmail('');
              setName('');
              setRole('user');
            });
          }}
        >
          <h2>{t('Add team member', 'إضافة عضو للفريق')}</h2>
          <label className="field">
            {t('Work email', 'بريد العمل')}
            <input
              type="email"
              dir="ltr"
              required
              maxLength={254}
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="field">
            {t('Name', 'الاسم')}
            <input
              dir="auto"
              maxLength={150}
              placeholder={t('Full name', 'الاسم الكامل')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field">
            {t('Role', 'الدور')}
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {options}
            </select>
          </label>
          <button className="btn primary wide" type="submit" disabled={busy || !list}>
            <Plus size={18} />
            {t('Add user', 'إضافة مستخدم')}
          </button>
        </form>
        {!list ? (
          busy && (
            <div className="loading">
              <LoaderCircle className="spin" />
            </div>
          )
        ) : (
          <section className="card" aria-labelledby="members">
            <header className="card-head">
              <h2 id="members">{t('Team members', 'أعضاء الفريق')}</h2>
              <small>
                {t(
                  list.length + (list.length === 1 ? ' account' : ' accounts'),
                  'عدد الحسابات: ' + list.length,
                )}
              </small>
            </header>
            <ul className="user-list">
              {[...list]
                .sort((a, b) => Number(b.requested) - Number(a.requested))
                .map((user) => {
                  const locked = user.fixed || user.email === me.email;
                  return (
                    <li key={user.email} className={user.disabled ? 'off' : undefined}>
                      <span className="avatar" aria-hidden>
                        {Array.from(user.name)[0]?.toUpperCase()}
                      </span>
                      <span className="grow">
                        <strong>
                          <bdi>{user.name}</bdi>
                        </strong>
                        {user.email === me.email && <span className="pill tint">{t('You', 'أنت')}</span>}
                        <small>
                          <bdi>{user.email}</bdi>
                          {' · '}
                          {user.disabled
                            ? t('Disabled', 'معطّل')
                            : user.lastLoginAt
                              ? t('Last sign-in ', 'آخر دخول ') +
                                new Date(user.lastLoginAt).toLocaleString(dateLocale(ar), {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : t('Never signed in', 'لم يسجّل الدخول بعد')}
                        </small>
                      </span>
                      {user.requested && !user.disabled ? (
                        <span className="request">
                          <span className="status blocked">
                            {t('Wants Developer access', 'يطلب صلاحية المطوّر')}
                          </span>
                          <button
                            className="btn primary"
                            disabled={busy}
                            onClick={() => void change(user, { role: 'admin' })}
                          >
                            {t('Approve', 'موافقة')}
                          </button>
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() => void change(user, { decline: true })}
                          >
                            {t('Decline', 'رفض')}
                          </button>
                        </span>
                      ) : (
                        <>
                          <select
                            aria-label={t('Role for ', 'دور ') + user.email}
                            value={user.role}
                            disabled={locked || busy}
                            onChange={(e) => void change(user, { role: e.target.value as Role })}
                          >
                            {options}
                          </select>
                          <button
                            className="btn"
                            disabled={locked || busy}
                            onClick={() => void change(user, { disabled: !user.disabled })}
                          >
                            {user.disabled ? t('Enable', 'تفعيل') : t('Disable', 'تعطيل')}
                          </button>
                        </>
                      )}
                    </li>
                  );
                })}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

function Message({ title, children, action }: { title: string; children?: ReactNode; action: ReactNode }) {
  return (
    <div className="card login">
      <div>
        <h1>{title}</h1>
        <p className="subtitle">{children}</p>
      </div>
      {action}
    </div>
  );
}

// The server enforces every rule again. This only chooses the right page.
export function Gate({ children }: { children: ReactNode }) {
  const enabled = document.documentElement.dataset.auth === 'true';
  const [account, setAccount] = useState<Account | null>(null);
  const [state, setState] = useState<'loading' | 'login' | 'offline'>('loading');
  const [ar, switchLanguage] = useLanguage();
  const [help, setHelp] = useState(false);
  const [reason, setReason] = useState('');
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  useEffect(() => {
    if (enabled)
      call<Account>('auth/me').then(setAccount, (e) =>
        setState(e instanceof Failure && e.message === 'session' ? 'login' : 'offline'),
      );
  }, []);
  if (!enabled) return children;
  const idle = account?.sessionMinutes && (
    <Idle
      minutes={account.sessionMinutes}
      end={() => {
        // Each page keeps its own language state, so read the current choice again.
        if ((preference('language') === 'ar') !== ar) switchLanguage();
        setHelp(false);
        setReason('idle:' + account.sessionMinutes);
        setState('login');
        setAccount(null);
      }}
    />
  );
  const path = location.pathname,
    managing = path.startsWith('/users') && account?.role === 'superadmin',
    denied =
      !!account &&
      !managing &&
      (path.startsWith('/users') || (path.startsWith('/developer') && account.role === 'user'));
  if (account && !managing && !denied)
    return (
      <CurrentAccount.Provider value={account}>
        {children}
        {idle}
      </CurrentAccount.Provider>
    );
  const tools = { switchLanguage, help: () => setHelp(true) };
  return (
    <Language.Provider value={ar}>
      <CurrentAccount.Provider value={account}>
        <div className="app" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'}>
          {managing ? (
            <Shell
              page="users"
              title={t('Users & access', 'المستخدمون والصلاحيات')}
              subtitle={t(
                'Users test projects. Admins also publish them. Superadmins also manage accounts.',
                'يختبر المستخدم المشاريع، وينشرها المشرف أيضًا، ويدير المشرف العام الحسابات كذلك.',
              )}
              {...tools}
            >
              <Accounts
                settled={() => setAccount((a) => a && { ...a, requests: Math.max(0, (a.requests || 0) - 1) })}
              />
            </Shell>
          ) : !account && state === 'login' ? (
            <div className="welcome">
              <Pitch />
              <main>
                <HeaderTools {...tools} />
                <Login done={setAccount} reason={reason} />
                <small>
                  {t(
                    'Protected workspace · Role-based access for QA, Developer, and Superadmin',
                    'مساحة عمل محمية · صلاحيات حسب الدور للمختبِر والمطوّر والمشرف العام',
                  )}
                </small>
              </main>
            </div>
          ) : (
            <div className="entry">
              <header>
                <Brand />
                <HeaderTools {...tools} />
              </header>
              <main>
                {denied ? (
                  <Message
                    title={t('You do not have access', 'ليس لديك صلاحية')}
                    action={
                      <a className="btn primary wide" href="/qa">
                        {t('Go to QA Tester', 'الانتقال إلى مختبِر الجودة')}
                      </a>
                    }
                  >
                    {account.requested
                      ? t(
                          'Your Developer request is waiting for a superadmin.',
                          'طلب صلاحية المطوّر بانتظار المشرف العام.',
                        )
                      : t('Ask a superadmin to change your role.', 'اطلب من المشرف العام تغيير دورك.')}
                  </Message>
                ) : state === 'offline' ? (
                  <Message
                    title={t('Could not reach the server', 'تعذّر الاتصال بالخادم')}
                    action={
                      <button className="btn primary wide" onClick={() => location.reload()}>
                        {t('Retry', 'إعادة المحاولة')}
                      </button>
                    }
                  >
                    {t('Check your connection.', 'تحقق من الاتصال.')}
                  </Message>
                ) : (
                  <div className="loading">
                    <LoaderCircle className="spin" />
                  </div>
                )}
              </main>
            </div>
          )}
          {idle}
          {help && (
            <HelpModal close={() => setHelp(false)}>
              {account ? (
                <HelpContent />
              ) : (
                <p>
                  {t(
                    'Sign in with your work email and password. We may email you a 6-digit code when you sign in, create an account or reset your password. If a superadmin added you, create an account with the same email to set your password.',
                    'سجّل الدخول ببريد العمل وكلمة المرور. قد نرسل رمزًا من 6 أرقام إلى بريدك عند تسجيل الدخول أو إنشاء حساب أو إعادة تعيين كلمة المرور. إذا أضافك المشرف العام، فأنشئ حسابًا بالبريد نفسه لتعيين كلمة المرور.',
                  )}
                </p>
              )}
            </HelpModal>
          )}
        </div>
      </CurrentAccount.Provider>
    </Language.Provider>
  );
}
