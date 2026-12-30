import { useEffect, useRef, useState, createContext, useContext, type ReactNode } from 'react';
import {
  CircleCheck,
  CircleX,
  Circle,
  CircleMinus,
  Globe,
  Smartphone,
  Braces,
  Layers3,
  X,
  Check,
  Copy,
  Eye,
  EyeOff,
} from 'lucide-react';
import { statuses, type Kind, type Status, type Summary } from './model';
export function remember(key: string, v: string) {
  try {
    localStorage.setItem('leapqa-' + key, v);
  } catch {}
}
export function preference(key: string) {
  try {
    return localStorage.getItem('leapqa-' + key);
  } catch {
    return null;
  }
}
export const Language = createContext(false);
export function useText() {
  const ar = useContext(Language);
  return (en: string, arabic: string) => (ar ? arabic : en);
}
// Arabic dates use the Gregorian calendar and Latin digits.
export const dateLocale = (ar: boolean) => (ar ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB');
export function statusText(ar: boolean) {
  return ar
    ? { passed: 'ناجح', failed: 'فاشل', blocked: 'متعذّر', untested: 'لم يُختبر' }
    : { passed: 'Passed', failed: 'Failed', blocked: 'Blocked', untested: 'Untested' };
}
export function kindText(ar: boolean) {
  return ar
    ? { whatsapp: 'واتساب', website: 'موقع إلكتروني', mobile: 'تطبيق جوال', api: 'واجهة API', other: 'أخرى' }
    : { whatsapp: 'WhatsApp', website: 'Website', mobile: 'Mobile app', api: 'API', other: 'Other' };
}
export function ProjectState({ p }: { p: Summary }) {
  const t = useText();
  return (
    <span className={'pill ' + (p.submittedAt ? 'submitted' : p.done ? 'started' : '')}>
      {p.submittedAt
        ? t('Submitted', 'مُرسل')
        : p.done
          ? t('In progress', 'قيد الاختبار')
          : t('Ready', 'جاهز')}
    </span>
  );
}
export function endpoints(ar: boolean) {
  return ar
    ? {
        whatsapp: 'رقم واتساب مع مفتاح الدولة',
        website: 'رابط موقع الاختبار',
        mobile: 'رابط التطبيق أو رقم الإصدار',
        api: 'الرابط الأساسي لواجهة API',
        other: 'طريقة الوصول للاختبار',
      }
    : {
        whatsapp: 'WhatsApp number with country code',
        website: 'Test website URL',
        mobile: 'App link or build number',
        api: 'API base URL',
        other: 'Test access details',
      };
}
export function StatusIcon({
  status,
  size = 18,
  solid = false,
}: {
  status: Status;
  size?: number;
  solid?: boolean;
}) {
  const Icon = { passed: CircleCheck, failed: CircleX, blocked: CircleMinus, untested: Circle }[status];
  return (
    <Icon
      className={'status-icon ' + status + (solid && status !== 'untested' ? ' solid' : '')}
      size={size}
      strokeWidth={status === 'untested' ? 2 : 2.2}
      aria-hidden
    />
  );
}
type Counts = Record<Status, number>;
// One cell per scenario, grouped by result. Large totals become proportional segments.
export function ResultTrack({ counts, large = false }: { counts: Counts; large?: boolean }) {
  const labels = statusText(useContext(Language)),
    total = statuses.reduce((sum, s) => sum + counts[s], 0),
    share = total > (large ? 100 : 40);
  return (
    <div
      className={'track' + (large ? ' large' : '') + (share ? ' share' : total > 48 ? ' many' : '')}
      aria-hidden
    >
      {statuses.flatMap((s) =>
        Array.from({ length: share ? Math.min(1, counts[s]) : counts[s] }, (_, i) => (
          <span
            key={s + i}
            className={'cell ' + s}
            style={share ? { flexGrow: counts[s] } : undefined}
            title={labels[s] + ': ' + counts[s] + ' / ' + total}
          />
        )),
      )}
    </div>
  );
}
export function Tallies({ counts }: { counts: Counts }) {
  const labels = statusText(useContext(Language));
  return (
    <dl className="tallies">
      {statuses.map((s) => (
        <div key={s} className={s + (counts[s] ? '' : ' none')}>
          <dt>
            <StatusIcon status={s} size={16} />
            {labels[s]}
          </dt>
          <dd>{counts[s]}</dd>
        </div>
      ))}
    </dl>
  );
}
export function KindIcon({ type, size = 20 }: { type: Kind; size?: number }) {
  if (type === 'whatsapp')
    return (
      <svg className="wa" aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
        <path d="M12.04 1a10.94 10.94 0 0 0-9.5 16.4L1 23l5.74-1.5A10.96 10.96 0 1 0 12.04 1Zm0 1.88a9.08 9.08 0 1 1-4.63 16.89l-.33-.2-3.4.9.92-3.33-.22-.35a9.08 9.08 0 0 1 7.66-13.91Z" />
        <path d="M8.27 6.9c.22-.04.49-.04.72-.03.26 0 .4.14.52.44l1.04 2.38c.12.28.05.49-.1.71l-.86 1.04c-.15.16-.18.33-.04.56.49.88 1.87 2.54 3.83 3.3.27.1.45.11.64-.11l1.13-1.38c.18-.24.36-.25.66-.14l2.43 1.17c.29.14.37.22.39.42.09 1.22-.47 2.04-1.41 2.47-.85.38-1.76.47-3.42-.13-3.39-1.15-5.3-3.59-6.24-4.95-.92-1.32-1.28-2.45-1.08-3.56.14-.89 1.03-2.04 1.79-2.19Z" />
      </svg>
    );
  const Icon = { website: Globe, mobile: Smartphone, api: Braces, other: Layers3 }[type];
  return <Icon size={size} className="blue" />;
}
export function KindTile({ type }: { type: Kind }) {
  return (
    <span className={'tile ' + type}>
      <KindIcon type={type} />
    </span>
  );
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null),
    outside = useRef(false),
    t = useText();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-heading"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClose={() => {
        // Chrome closes the dialog by itself when Escape is pressed repeatedly. Keep it until React removes it.
        if (ref.current && !ref.current.open) ref.current.showModal();
      }}
      onMouseDown={(e) => {
        outside.current = e.target === ref.current;
      }}
      onClick={(e) => {
        // Selecting text and releasing the mouse outside is not a click outside.
        if (e.target === ref.current && outside.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="flex between">
          <h2 id="modal-heading">{title}</h2>
          <button className="icon quiet" aria-label={t('Close', 'إغلاق')} onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function AccessItem({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const t = useText(),
    [visible, show] = useState(false),
    [copied, copy] = useState(false);
  async function copyText() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement('textarea');
      el.value = value;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.querySelector('dialog')?.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      el.remove();
      if (!ok) {
        show(true);
        return;
      }
    }
    copy(true);
    setTimeout(() => copy(false), 1600);
  }
  return (
    <div className="access">
      <div className="grow">
        <small>{label}</small>
        <div className="lines" dir="auto">
          {secret && !visible ? '••••••••' : value}
        </div>
      </div>
      {secret && (
        <button
          className="quiet icon"
          aria-label={t('Show or hide password', 'إظهار كلمة المرور أو إخفاؤها')}
          onClick={() => show(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
      <button className="quiet icon" onClick={copyText} aria-label={t('Copy', 'نسخ')}>
        {copied ? <Check className="passed" size={18} /> : <Copy size={16} />}
      </button>
    </div>
  );
}
