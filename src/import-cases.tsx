import { useState } from 'react';
import { Download, FileSpreadsheet, LoaderCircle } from 'lucide-react';
import { uid, type UseCase } from './model';
import { Modal, useText } from './shared';
import { ImportError, readCases } from './spreadsheet';

export function ImportCases({ add, close }: { add: (cases: UseCase[]) => void; close: () => void }) {
  const t = useText();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<ImportError | null>(null);
  function explain({ problem, row }: ImportError) {
    return {
      type: t('Choose an .xlsx or .csv file.', 'اختر ملفًا بصيغة ‎.xlsx أو ‎.csv.'),
      size: t('This file is too large. The limit is 5 MB.', 'الملف كبير جدًا. الحد الأقصى 5 ميجابايت.'),
      read: t(
        'The file could not be read. Save it again as .xlsx or .csv, without a password.',
        'تعذّرت قراءة الملف. احفظه مجددًا بصيغة ‎.xlsx أو ‎.csv دون كلمة مرور.',
      ),
      columns: t(
        'The first sheet needs columns named Use case, Scenario and Expected result.',
        'يجب أن تحتوي الورقة الأولى على أعمدة: حالة الاستخدام، السيناريو، النتيجة المتوقعة.',
      ),
      empty: t('No scenarios were found below the headings.', 'لا توجد سيناريوهات أسفل العناوين.'),
      missing: t(
        `Row ${row} needs a use case, a scenario and an expected result.`,
        `الصف ${row} يحتاج إلى حالة استخدام وسيناريو ونتيجة متوقعة.`,
      ),
      long: t(
        `Row ${row} is too long. Names can have 200 characters, other text 8,000.`,
        `الصف ${row} طويل جدًا. الحد 200 حرف للأسماء و8000 للنصوص الأخرى.`,
      ),
      many: t(
        'A project can have up to 150 use cases, with 300 scenarios in each.',
        'الحد الأقصى للمشروع 150 حالة استخدام، وفي كل منها 300 سيناريو.',
      ),
    }[problem];
  }
  async function choose(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const cases = await readCases(file);
      add(
        cases.map((c) => ({
          id: uid(),
          title: c.title,
          scenarios: c.scenarios.map((s) => ({ id: uid(), ...s })),
        })),
      );
    } catch (e) {
      setError(e instanceof ImportError ? e : new ImportError('read'));
    } finally {
      setBusy(false);
    }
  }
  function template() {
    const rows = [
      [
        t('Use case', 'حالة الاستخدام'),
        t('Scenario', 'السيناريو'),
        t('Steps', 'الخطوات'),
        t('Expected result', 'النتيجة المتوقعة'),
      ],
      [
        t('Sign in', 'تسجيل الدخول'),
        t('Wrong password', 'كلمة مرور خاطئة'),
        t('Enter a wrong password', 'أدخل كلمة مرور خاطئة'),
        t('An error message appears', 'تظهر رسالة خطأ'),
      ],
    ];
    const link = document.createElement('a');
    // The mark at the start tells Excel to read Arabic correctly.
    const text = '\uFEFF' + rows.map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\r\n') + '\r\n';
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    link.download = 'leapai-scenarios.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  return (
    <Modal title={t('Import scenarios', 'استيراد السيناريوهات')} close={close}>
      {error && (
        <div className="warning" role="alert">
          {explain(error)}
        </div>
      )}
      <p>
        {t(
          'Use one row per scenario, with these columns: Use case, Scenario, Steps (optional) and Expected result. Imported use cases are added to this project.',
          'خصّص صفًا لكل سيناريو بهذه الأعمدة: حالة الاستخدام، السيناريو، الخطوات (اختياري)، النتيجة المتوقعة. تُضاف الحالات المستوردة إلى هذا المشروع.',
        )}
      </p>
      <button type="button" className="link" onClick={template}>
        <Download size={16} />
        {t('Download a template', 'تنزيل قالب')}
      </button>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={close}>
          {t('Cancel', 'إلغاء')}
        </button>
        <label className="btn primary file-button">
          {busy ? <LoaderCircle size={16} className="spin" /> : <FileSpreadsheet size={16} />}
          {t('Choose file', 'اختيار ملف')}
          <input
            type="file"
            accept=".xlsx,.csv,.txt"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Allow the same file to be chosen again after it is corrected.
              void choose(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>
    </Modal>
  );
}
