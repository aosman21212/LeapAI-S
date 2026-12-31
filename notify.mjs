// Emails people about project events. Sending never delays or fails the request that caused it.
export function createNotifier({ contacts, send, origin }) {
  const line = (text) => text.replace(/\s+/g, ' ').trim();
  const footer =
    '\n\nTo stop these emails, turn off Email notifications in your account menu.\n' +
    'لإيقاف هذه الرسائل، أوقف «إشعارات البريد» من قائمة حسابك.\n';
  function compose(event, project, { count, passed, failed, blocked }) {
    const name = line(project.name);
    const link = origin + '/qa?project=' + encodeURIComponent(project.id);
    if (event === 'ready')
      return {
        subject: 'LeapAI QA: ready to test - ' + name,
        text:
          name + ' is ready to test. It has ' + count + ' scenarios.\n' +
          'المشروع جاهز للاختبار، وعدد سيناريوهاته ' + count + '.\n\n' + link + footer,
      };
    const tester = line(project.tester);
    return {
      subject: 'LeapAI QA: results submitted - ' + name,
      text:
        tester + ' submitted results for ' + name + '.\n' +
        'Passed: ' + passed + ', failed: ' + failed + ', blocked: ' + blocked + '.\n\n' +
        'أرسل ' + tester + ' نتائج الاختبار.\n' +
        'ناجح: ' + passed + '، فاشل: ' + failed + '، متعذّر: ' + blocked + '.\n\n' + link + footer,
    };
  }
  async function recipients(event, project) {
    const people = (await contacts()).filter((person) => !person.disabled);
    if (event === 'ready') return people.filter((person) => person.role === 'user');
    const developers = people.filter((person) => person.role !== 'user');
    // Projects without a known publisher, or whose publisher left, go to every developer.
    const owner = developers.find((person) => person.email === project.owner);
    return owner ? [owner] : developers;
  }
  async function deliver(event, project, summary, actor) {
    const { subject, text } = compose(event, project, summary);
    let failures = 0;
    // One message each, so nobody sees the other addresses.
    for (const person of await recipients(event, project))
      if (person.notify && person.email !== actor)
        await send(person.email, subject, text).catch(() => failures++);
    if (failures) console.error('Notification emails failed: ' + failures);
  }
  // Why Claude ended early, for the person who started it.
  const reasons = {
    repository: ['Claude could not open the code.', 'تعذّر على Claude فتح الكود.'],
    budget: ['It reached the spending limit for one run.', 'بلغ حد الإنفاق للجولة الواحدة.'],
    time: ['It reached the two-hour limit.', 'بلغ حد الساعتين.'],
    closed: ['The project was submitted or archived.', 'أُرسل المشروع أو أُرشف.'],
  };
  async function deliverClaude({ kind, email, project, state, problem, done, total, count }) {
    const person = (await contacts()).find((p) => p.email === email);
    if (!person || person.disabled || !person.notify) return;
    const name = line(project.name) || 'project';
    const good = state === 'done';
    const [why, whyArabic] = good
      ? ['', '']
      : reasons[problem] || ['Open LeapAI QA to see the reason.', 'افتح LeapAI QA لمعرفة السبب.'];
    const subject = 'LeapAI QA: Claude ' + (good ? 'finished' : 'ended early') + ' - ' + name;
    const text =
      kind === 'test'
        ? 'Claude tested ' + done + ' of ' + total + ' scenarios in ' + name + '. ' + why + '\n' +
          (done ? 'The results are drafts. Check each one before you submit.\n' : '') +
          'اختبر Claude عدد ' + done + ' من ' + total + ' سيناريو. ' + whyArabic + '\n' +
          (done ? 'النتائج مسودات، فراجع كل نتيجة قبل الإرسال.\n' : '') +
          '\n' + origin + '/qa?project=' + encodeURIComponent(project.id)
        : 'Claude wrote ' + count + ' scenarios for ' + name + '. ' + why + '\n' +
          'Go back to the project page and choose Write scenarios with Claude to see them.\n' +
          'كتب Claude عدد ' + count + ' سيناريو. ' + whyArabic + '\n' +
          'ارجع إلى صفحة المشروع واختر «كتابة السيناريوهات بواسطة Claude» لرؤيتها.\n\n' + origin + '/developer';
    await send(email, subject, text + footer);
  }
  const quietly = (sending) =>
    void sending.catch((error) => console.error('Notifications failed:', error.code || error.name));
  return {
    project: (event, project, summary, actor) => quietly(deliver(event, project, summary, actor)),
    claude: (run) => quietly(deliverClaude(run)),
  };
}
