import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMailer, smtpUrl } from '../mailer.mjs';

test('Mail settings can be one address or separate lines', () => {
  const lines = { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_SECURE: 'false', SMTP_USER: 'a@b.test', SMTP_PASS: ' p#A!@:/%1 ' };
  const url = new URL(smtpUrl(lines));
  assert.deepEqual([url.protocol, url.hostname, url.port], ['smtp:', 'smtp.example.test', '587']);
  assert.deepEqual([url.username, url.password].map(decodeURIComponent), ['a@b.test', 'p#A!@:/%1']);
  assert.match(smtpUrl({ ...lines, SMTP_SECURE: 'true', SMTP_PORT: '465' }), /^smtps:.*:465$/);
  assert.equal(smtpUrl({ SMTP_HOST: 'mail.test' }), 'smtp://mail.test');
  assert.equal(smtpUrl({ ...lines, SMTP_URL: 'smtp://mailpit:1025' }), 'smtp://mailpit:1025');
  assert.throws(() => createMailer(smtpUrl({}), 'qa@b.test'), /^Error: Set SMTP_URL/);
});
