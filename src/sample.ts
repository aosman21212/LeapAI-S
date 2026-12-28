import type { Project, Result, Status } from './model';
export const sampleId = 'demo-whatsapp';
export function sample(ar = false): Project {
  const t = (en: string, a: string) => (ar ? a : en);
  const results: Record<string, Result> = {};
  let n = 0;
  const sc = (title: string, steps: string, expected: string, status: Status = 'untested', note = '') => {
    const id = 'demo-' + ++n;
    if (status !== 'untested') results[id] = { status, note, files: [] };
    return { id, title, steps, expected };
  };
  return {
    id: sampleId,
    revision: 0,
    name: t('WhatsApp Support Bot', 'مساعد الدعم عبر واتساب'),
    type: 'whatsapp',
    access: {
      endpoint: '+1 202 555 0146',
      user: '',
      password: '',
      notes: t(
        'Sample project for exploring the QA workspace. This number is fictional.',
        'مشروع تجريبي لاستكشاف مساحة الاختبار. هذا الرقم افتراضي.',
      ),
    },
    tester: '',
    submittedAt: '',
    results,
    cases: [
      {
        id: 'welcome',
        title: t('Greeting & language', 'الترحيب واللغة'),
        scenarios: [
          sc(
            t('Welcome message', 'رسالة الترحيب'),
            t(
              'Open a new WhatsApp chat with the bot.\nSend “Hello”.',
              'افتح محادثة جديدة مع المساعد عبر واتساب.\nأرسل «مرحبًا».',
            ),
            t(
              'The bot greets the customer and displays the language options.',
              'يرحّب المساعد بالعميل ويعرض خيارات اللغة.',
            ),
            'passed',
          ),
          sc(
            t('Select English', 'اختيار الإنجليزية'),
            t(
              'Start a new conversation.\nSelect English from the language options.',
              'ابدأ محادثة جديدة.\nاختر الإنجليزية من خيارات اللغة.',
            ),
            t('The main menu appears in English.', 'تظهر القائمة الرئيسية بالإنجليزية.'),
            'passed',
          ),
          sc(
            t('Switch language to Arabic', 'تغيير اللغة إلى العربية'),
            t(
              'Start a conversation with the bot in English.\nSelect “Change language” from the main menu.\nChoose “العربية” from the language options.',
              'ابدأ محادثة مع المساعد باللغة الإنجليزية.\nاختر «Change language» من القائمة الرئيسية.\nاختر «العربية» من خيارات اللغة.',
            ),
            t(
              'The bot switches to Arabic and displays the main menu in Arabic.',
              'يتحوّل المساعد إلى اللغة العربية ويعرض القائمة الرئيسية بالعربية.',
            ),
          ),
        ],
      },
      {
        id: 'account',
        title: t('Account verification', 'التحقق من الحساب'),
        scenarios: [
          sc(
            t('Request verification code', 'طلب رمز التحقق'),
            t(
              'Choose “My account”.\nEnter a registered test number.',
              'اختر «حسابي».\nأدخل رقم اختبار مسجّلًا.',
            ),
            t(
              'A one-time verification code arrives on the registered number.',
              'يصل رمز التحقق إلى الرقم المسجّل.',
            ),
            'passed',
          ),
          sc(
            t('Enter a valid code', 'إدخال رمز صحيح'),
            t(
              'Request a new code.\nSend the code before it expires.',
              'اطلب رمزًا جديدًا.\nأرسل الرمز قبل انتهاء صلاحيته.',
            ),
            t(
              'The bot confirms verification and opens the account menu.',
              'يؤكد المساعد نجاح التحقق ويفتح قائمة الحساب.',
            ),
            'passed',
          ),
          sc(
            t('Handle an expired code', 'معالجة رمز منتهي الصلاحية'),
            t(
              'Request a code and wait for it to expire.\nSend the expired code.',
              'اطلب رمزًا وانتظر انتهاء صلاحيته.\nأرسل الرمز المنتهي.',
            ),
            t(
              'The bot explains that the code expired and offers to resend it.',
              'يوضّح المساعد أن الرمز منتهي الصلاحية ويتيح إعادة إرساله.',
            ),
            'failed',
            t(
              'The code was rejected, but the option to resend it was missing.',
              'رُفض الرمز دون إتاحة خيار إعادة الإرسال.',
            ),
          ),
        ],
      },
      {
        id: 'orders',
        title: t('Order tracking', 'تتبّع الطلبات'),
        scenarios: [
          sc(
            t('Track an existing order', 'تتبّع طلب قائم'),
            t(
              'Open “Track order”.\nProvide a valid order number.',
              'اختر «تتبّع الطلب».\nأدخل رقم طلب صحيحًا.',
            ),
            t(
              'The bot returns the order status and expected delivery date.',
              'يعرض المساعد حالة الطلب وتاريخ التوصيل المتوقع.',
            ),
            'blocked',
            t('The test order service is unavailable.', 'خدمة الطلبات في بيئة الاختبار غير متاحة.'),
          ),
          sc(
            t('Handle an invalid order ID', 'معالجة رقم طلب غير صحيح'),
            t(
              'Choose “Track order”.\nEnter an unknown order number.',
              'اختر «تتبّع الطلب».\nأدخل رقم طلب غير موجود.',
            ),
            t(
              'A clear message prompts the customer to check the number.',
              'تظهر رسالة واضحة تطلب من العميل التحقق من الرقم.',
            ),
          ),
          sc(
            t('Return to the main menu', 'العودة إلى القائمة الرئيسية'),
            t('Start an order lookup.\nSelect “Main menu”.', 'ابدأ البحث عن طلب.\nاختر «القائمة الرئيسية».'),
            t(
              'The main menu is shown and the order lookup ends.',
              'تظهر القائمة الرئيسية وينتهي البحث عن الطلب.',
            ),
          ),
        ],
      },
      {
        id: 'handover',
        title: t('Live agent handoff', 'التحويل إلى موظف'),
        scenarios: [
          sc(
            t('Request a live agent', 'طلب محادثة موظف'),
            t('From the support menu, choose “Talk to an agent”.', 'اختر «التحدث إلى موظف» من قائمة الدعم.'),
            t(
              'The bot confirms the request and shows the queue position.',
              'يؤكد المساعد الطلب ويعرض ترتيب العميل في قائمة الانتظار.',
            ),
          ),
          sc(
            t('Transfer chat history', 'نقل سجل المحادثة'),
            t(
              'Send a support question.\nRequest an agent and accept the chat in the test console.',
              'أرسل سؤالًا للدعم.\nاطلب موظفًا واقبل المحادثة من لوحة الاختبار.',
            ),
            t('The agent can see the conversation history.', 'يمكن للموظف الاطّلاع على سجل المحادثة.'),
          ),
          sc(
            t('End the conversation', 'إنهاء المحادثة'),
            t(
              'Close the chat from the agent console.\nCheck the final WhatsApp message.',
              'أغلق المحادثة من لوحة الموظف.\nتحقق من آخر رسالة واتساب.',
            ),
            t(
              'The customer receives a closing message and a rating prompt.',
              'يتلقى العميل رسالة ختامية وطلبًا لتقييم الخدمة.',
            ),
          ),
        ],
      },
    ],
  };
}
export function localize(p: Project, ar: boolean) {
  if (p.id !== sampleId) return p;
  const base = sample(),
    localized = sample(ar);
  Object.entries(p.results).forEach(([id, v]) => {
    if (!base.results[id]?.note || v.note !== base.results[id]?.note) localized.results[id] = v;
    else localized.results[id] = { ...v, note: localized.results[id].note };
  });
  return { ...localized, revision: p.revision, submittedAt: p.submittedAt, tester: p.tester };
}
