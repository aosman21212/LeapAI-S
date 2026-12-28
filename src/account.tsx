import { useState, type FormEvent } from 'react';
import { CircleCheck, LoaderCircle } from 'lucide-react';
import { explain, PasswordField, useTask } from './password';
import { Modal, useText } from './shared';
import { call } from './shell';

export function ChangePassword({ close }: { close: () => void }) {
  const t = useText();
  const [current, setCurrent] = useState(''),
    [password, setPassword] = useState(''),
    [saved, setSaved] = useState(false);
  const { busy, error, run } = useTask();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await call('auth/password', { current, password });
      setSaved(true);
    });
  };
  return (
    <Modal title={t('Change password', 'تغيير كلمة المرور')} close={close}>
      {saved ? (
        <>
          <div className="done-bar" role="status">
            <CircleCheck size={18} />
            {t(
              'Password changed. Your other devices were signed out.',
              'تم تغيير كلمة المرور، وسُجّل خروجك من الأجهزة الأخرى.',
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn primary" autoFocus onClick={close}>
              {t('Done', 'تم')}
            </button>
          </div>
        </>
      ) : (
        <form className="password-form" onSubmit={submit}>
          {error && (
            <div className="warning" role="alert">
              {explain(error, t)}
            </div>
          )}
          <PasswordField
            id="current-password"
            label={t('Current password', 'كلمة المرور الحالية')}
            fresh={false}
            value={current}
            change={setCurrent}
          />
          <PasswordField
            id="new-password"
            label={t('New password', 'كلمة المرور الجديدة')}
            fresh
            value={password}
            change={setPassword}
          />
          <div className="modal-actions">
            <button type="button" className="btn" onClick={close}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy && <LoaderCircle size={17} className="spin" />}
              {t('Change password', 'تغيير كلمة المرور')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function SignOutEverywhere({ close }: { close: () => void }) {
  const t = useText();
  const { busy, error, run } = useTask();
  return (
    <Modal title={t('Sign out of all devices?', 'تسجيل الخروج من جميع الأجهزة؟')} close={close}>
      {error && (
        <div className="warning" role="alert">
          {explain(error, t)}
        </div>
      )}
      <p>
        {t(
          'This signs you out here and everywhere else you are signed in.',
          'سيُسجَّل خروجك من هنا ومن كل مكان آخر سجّلت الدخول منه.',
        )}
      </p>
      <div className="modal-actions">
        <button className="btn" onClick={close}>
          {t('Cancel', 'إلغاء')}
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await call('auth/logout-all', {});
              location.assign('/qa');
            })
          }
        >
          {busy && <LoaderCircle size={17} className="spin" />}
          {t('Sign out everywhere', 'تسجيل الخروج من الكل')}
        </button>
      </div>
    </Modal>
  );
}
