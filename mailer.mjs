import nodemailer from './mail-driver.cjs';

// The mail server can be one SMTP_URL, or separate SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER and SMTP_PASS.
export function smtpUrl(env) {
  const host = env.SMTP_HOST?.trim();
  if (env.SMTP_URL?.trim() || !host) return env.SMTP_URL;
  const user = env.SMTP_USER?.trim();
  const login = user ? encodeURIComponent(user) + ':' + encodeURIComponent(env.SMTP_PASS?.trim() || '') + '@' : '';
  const port = env.SMTP_PORT?.trim();
  return (env.SMTP_SECURE?.trim() === 'true' ? 'smtps://' : 'smtp://') + login + host + (port ? ':' + port : '');
}

// SMTP_URL examples: smtp://mailpit:1025, smtps://user:password@smtp.example.test
export function createMailer(url, from) {
  let transport;
  try {
    const { protocol, hostname, port, username, password } = new URL(url);
    if (!['smtp:', 'smtps:'].includes(protocol) || !hostname || !from?.trim()) throw Error();
    const secure = protocol === 'smtps:';
    transport = nodemailer.createTransport({
      host: hostname,
      port: Number(port) || (secure ? 465 : 587),
      secure,
      // Never send a mailbox password over an unencrypted connection.
      requireTLS: !secure && !!username,
      auth: username
        ? { user: decodeURIComponent(username), pass: decodeURIComponent(password) }
        : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  } catch {
    // The URL can contain a mailbox password, so do not repeat it.
    throw Error('Set SMTP_URL (smtp:// or smtps://) and MAIL_FROM to send sign-in codes.');
  }
  const send = (address, subject, text) =>
    transport.sendMail({ from, to: { name: '', address }, subject, text });
  const sendCode = (address, code, minutes) =>
    send(
      address,
      'LeapAI QA sign-in code: ' + code,
      'Your LeapAI QA sign-in code is ' + code + '. It expires in ' + minutes + ' minutes.\n' +
      'If you did not request it, ignore this email. Never share this code.\n\n' +
        'رمز الدخول إلى LeapAI QA هو ' + code + '. تنتهي صلاحيته خلال ' + minutes + ' دقائق.\n' +
        'إذا لم تطلب الرمز، تجاهل هذه الرسالة. لا تشارك الرمز مع أحد.\n',
    );
  return { send, sendCode };
}
