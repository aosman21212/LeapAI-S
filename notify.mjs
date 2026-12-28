// Emails people about project events. Sending never delays or fails the request that caused it.
export function createNotifier({ contacts, send, origin }) {
  const line = (text) => text.replace(/\s+/g, ' ').trim();
  function compose(event, project, { count, passed, failed, blocked }) {
    const name = line(project.name);
    const link = origin + '/qa?project=' + encodeURIComponent(project.id);
    const footer =
      '\n\nTo stop these emails, turn off Email notifications in your account menu.\n' +
      'لإيقاف هذه الرسائل، أوقف «إشعارات البريد» من قائمة حسابك.\n';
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
  return (event, project, summary, actor) =>
    void deliver(event, project, summary, actor).catch((error) =>
      console.error('Notifications failed:', error.code || error.name),
    );
}
