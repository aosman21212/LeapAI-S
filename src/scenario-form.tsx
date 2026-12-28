import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Scenario } from './model';
import { Modal, useText } from './shared';

type Props = {
  heading: string;
  // Left out when the popup does not edit that part.
  title?: string;
  scenario?: Scenario;
  // Opened because this item stopped the project from being sent.
  incomplete?: boolean;
  save: (title?: string, scenario?: Scenario) => void;
  close: () => void;
};
export function ScenarioForm({ heading, title, scenario, incomplete = false, save, close }: Props) {
  const t = useText(),
    form = useRef<HTMLFormElement>(null),
    [name, setName] = useState(title),
    [draft, setDraft] = useState(scenario),
    [warning, warn] = useState(incomplete);
  const focusMissing = () => {
    const fields = [...form.current!.querySelectorAll<HTMLInputElement>('input, textarea')];
    const missing = fields.find((el) => el.required && !el.value.trim());
    (missing || fields[0]).focus();
    return !!missing;
  };
  useEffect(() => {
    focusMissing();
  }, []);
  function edit(patch: Partial<Scenario>) {
    warn(false);
    setDraft((old) => old && { ...old, ...patch });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (focusMissing()) return warn(true);
    save(name, draft);
  }
  const changed =
    name !== title ||
    draft?.title !== scenario?.title ||
    draft?.steps !== scenario?.steps ||
    draft?.expected !== scenario?.expected;
  useEffect(() => {
    if (!changed) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [changed]);
  function leave() {
    if (!changed || window.confirm(t('Close without saving?', 'هل تريد الإغلاق دون حفظ؟'))) close();
  }
  return (
    <Modal title={heading} close={leave}>
      <form ref={form} className="popup-form" onSubmit={submit} noValidate>
        {warning && (
          <div className="warning" role="alert">
            {t('Complete the required fields.', 'أكمل الحقول المطلوبة.')}
          </div>
        )}
        {name !== undefined && (
          <label>
            {t('Use case name', 'اسم حالة الاستخدام')}
            <input
              dir="auto"
              maxLength={200}
              value={name}
              onChange={(e) => {
                warn(false);
                setName(e.target.value);
              }}
              placeholder={t('e.g. Account verification', 'مثال، التحقق من الحساب')}
              required
            />
          </label>
        )}
        {draft && (
          <>
            <label>
              {t('Scenario name', 'اسم السيناريو')}
              <input
                dir="auto"
                maxLength={200}
                value={draft.title}
                onChange={(e) => edit({ title: e.target.value })}
                placeholder={t(
                  'e.g. Enter an expired verification code',
                  'مثال، إدخال رمز تحقق منتهي الصلاحية',
                )}
                required
              />
            </label>
            <label>
              {t('Test steps', 'خطوات الاختبار')}
              <textarea
                dir="auto"
                maxLength={8000}
                rows={4}
                value={draft.steps}
                onChange={(e) => edit({ steps: e.target.value })}
                placeholder={t(
                  'Write each step on a new line (optional)',
                  'اكتب كل خطوة في سطر مستقل (اختياري)',
                )}
              />
            </label>
            <label>
              {t('Expected result', 'النتيجة المتوقعة')}
              <textarea
                dir="auto"
                maxLength={8000}
                rows={3}
                value={draft.expected}
                onChange={(e) => edit({ expected: e.target.value })}
                placeholder={t('What should happen?', 'ما الذي يُفترض أن يحدث؟')}
                required
              />
            </label>
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={leave}>
            {t('Cancel', 'إلغاء')}
          </button>
          <button type="submit" className="btn primary">
            {t('Save', 'حفظ')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
