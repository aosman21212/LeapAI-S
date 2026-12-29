import { useState, type ClipboardEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useText } from './shared';
import { Failure } from './shell';

type Text = ReturnType<typeof useText>;
// Browsers offer to save every real password field. A text field with hidden letters avoids that.
const canMask = CSS.supports('-webkit-text-security', 'disc');

export function explain(code: string, t: Text) {
  const [, idle] = /^idle:(\d+)$/.exec(code) || [];
  if (idle)
    return t(
      `You were signed out after ${idle} minutes without activity.`,
      `سُجّل خروجك بعد ${idle} ${Number(idle) > 10 ? 'دقيقة' : 'دقائق'} دون نشاط.`,
    );
  const messages: Record<string, string> = {
    email: t('Enter a valid email address.', 'أدخل بريدًا إلكترونيًا صحيحًا.'),
    password: t('Use a password of at least 8 characters.', 'استخدم كلمة مرور من 8 أحرف على الأقل.'),
    credentials: t(
      'The email or password is wrong. If you have not set a password yet, create an account first.',
      'البريد أو كلمة المرور غير صحيحة. إذا لم تعيّن كلمة مرور بعد، أنشئ حسابًا أولًا.',
    ),
    current: t('The current password is wrong.', 'كلمة المرور الحالية غير صحيحة.'),
    nopassword: t(
      'This account has no password yet. Sign out and use Forgot password to set one.',
      'لا توجد كلمة مرور لهذا الحساب بعد. سجّل الخروج واستخدم «نسيت كلمة المرور؟» لتعيينها.',
    ),
    attempts: t(
      'Too many attempts. Wait 15 minutes or reset your password.',
      'محاولات كثيرة. انتظر 15 دقيقة أو أعد تعيين كلمة المرور.',
    ),
    domain: t(
      'This email cannot sign up. Use your work email or ask a superadmin to add you.',
      'لا يمكن التسجيل بهذا البريد. استخدم بريد العمل أو اطلب من المشرف العام إضافتك.',
    ),
    registered: t(
      'You already have an account. Sign in, or reset your password.',
      'لديك حساب بالفعل. سجّل الدخول أو أعد تعيين كلمة المرور.',
    ),
    wait: t(
      'A code was just sent. Wait a minute before asking for another.',
      'أُرسل رمز للتو. انتظر دقيقة قبل طلب رمز آخر.',
    ),
    limit: t('Too many codes requested. Try again in an hour.', 'طلبت رموزًا كثيرة. حاول مرة أخرى بعد ساعة.'),
    mail: t(
      'The email could not be sent. Try again in a minute, or contact your administrator.',
      'تعذّر إرسال البريد. حاول بعد دقيقة أو تواصل مع المسؤول.',
    ),
    code: t(
      'The code is wrong or has expired. Check it or request a new one.',
      'الرمز غير صحيح أو انتهت صلاحيته. تحقق منه أو اطلب رمزًا جديدًا.',
    ),
    disabled: t('This account is disabled. Contact a superadmin.', 'هذا الحساب معطّل. تواصل مع المشرف العام.'),
    provider: t(
      'Sign-in was cancelled or failed. Try again.',
      'أُلغي تسجيل الدخول أو تعذّر إكماله. حاول مرة أخرى.',
    ),
    exists: t('This account already exists.', 'هذا الحساب موجود بالفعل.'),
    session: t(
      'Your session ended. Reload the page to sign in again.',
      'انتهت جلستك. حدّث الصفحة لتسجيل الدخول.',
    ),
  };
  return (
    messages[code] ||
    t('Something went wrong. Check the connection and try again.', 'حدث خطأ. تحقق من الاتصال وحاول مرة أخرى.')
  );
}

export function useTask() {
  const [busy, setBusy] = useState(false),
    // Store the code, not the text, so the message follows the language.
    [error, setError] = useState('');
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Failure ? e.message : 'other');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

export function PasswordField(props: {
  value: string;
  change: (v: string) => void;
  fresh: boolean;
  forgot?: () => void;
  // Needed when one form has two password fields.
  id?: string;
  label?: string;
}) {
  const { value, change, fresh, forgot, id = 'password' } = props;
  const t = useText(),
    [visible, show] = useState(false);
  const guard = (e: ClipboardEvent) => {
    if (!visible) e.preventDefault();
  };
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{props.label || t('Password', 'كلمة المرور')}</label>
        {forgot && (
          <button type="button" className="link small" onClick={forgot}>
            {t('Forgot password?', 'نسيت كلمة المرور؟')}
          </button>
        )}
      </div>
      <span className="pass-field">
        <input
          id={id}
          dir="ltr"
          className={visible ? undefined : 'masked'}
          type={visible || canMask ? 'text' : 'password'}
          required
          minLength={fresh ? 8 : undefined}
          maxLength={200}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onCopy={guard}
          onCut={guard}
          aria-describedby={fresh ? id + '-hint' : undefined}
          placeholder={
            fresh ? t('Create a password', 'أنشئ كلمة مرور') : t('Enter your password', 'أدخل كلمة المرور')
          }
          value={value}
          onChange={(e) => change(e.target.value)}
        />
        <button
          className="icon quiet"
          type="button"
          onClick={() => show(!visible)}
          aria-label={
            visible ? t('Hide password', 'إخفاء كلمة المرور') : t('Show password', 'إظهار كلمة المرور')
          }
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </span>
      {fresh && <small id={id + '-hint'}>{t('At least 8 characters', '8 أحرف على الأقل')}</small>}
    </div>
  );
}
