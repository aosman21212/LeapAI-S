import { useEffect, useRef, useState } from 'react';
import { Language, Modal, preference, remember, useText } from './shared';
import { call } from './shell';

const minute = 60000;
const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

function Warning({ stay }: { stay: () => void }) {
  const t = useText();
  return (
    <Modal title={t('Are you still there?', 'هل ما زلت هنا؟')} close={stay}>
      <p>
        {t(
          'You will be signed out in 1 minute. Changes that are not saved will be lost.',
          'سيُسجَّل خروجك خلال دقيقة واحدة، وستُفقد التغييرات غير المحفوظة.',
        )}
      </p>
      <div className="modal-actions">
        <button className="btn primary" autoFocus onClick={stay}>
          {t('Stay signed in', 'البقاء متصلًا')}
        </button>
      </div>
    </Modal>
  );
}

// Signs out after some minutes without activity in any tab. The server also ends the session by itself.
export function Idle({ minutes, end }: { minutes: number; end: () => void }) {
  const [warning, warn] = useState(false);
  const last = useRef(0),
    finish = useRef(end);
  finish.current = end;
  function touch() {
    const now = Date.now();
    // Pointer events arrive many times a second.
    if (now - last.current < 1000) return;
    // After sleep, activity can arrive before the timer. It must not revive an expired session.
    if (now - latest() >= minutes * minute) return;
    last.current = now;
    remember('active', String(now));
    warn(false);
  }
  // Other tabs share their last activity through local storage.
  const latest = () => Math.max(last.current, Number(preference('active')) || 0);
  useEffect(() => {
    last.current = Date.now();
    remember('active', String(last.current));
    let pinged = last.current,
      ended = false;
    function check() {
      if (ended) return;
      const now = Date.now(),
        active = latest(),
        idle = now - active;
      if (idle >= minutes * minute) {
        ended = true;
        void call('auth/logout', {}).catch(() => {});
        return finish.current();
      }
      warn(idle >= (minutes - 1) * minute);
      // Typing a long form sends no requests, so tell the server that the person is still here.
      if (active > pinged && now - pinged >= minute) {
        pinged = now;
        void call('auth/me').catch(() => {});
      }
    }
    const timer = setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);
    for (const name of events) window.addEventListener(name, touch, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      for (const name of events) window.removeEventListener(name, touch, { capture: true });
    };
  }, []);
  return warning ? (
    <Language.Provider value={preference('language') === 'ar'}>
      <Warning stay={touch} />
    </Language.Provider>
  ) : null;
}
