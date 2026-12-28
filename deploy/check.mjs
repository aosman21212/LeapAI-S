// Check HTTP availability on the server itself without reading project records.
const port = Number(process.env.LEAP_QA_PROXY_PORT || process.env.LEAP_QA_PORT || 8787);
const origin = process.env.LEAP_QA_ORIGIN || 'http://127.0.0.1:' + port;
import { request } from 'node:http';
import { strict as assert } from 'node:assert';
function probe(path) {
  return new Promise((res, rej) => {
    const req = request(
      { hostname: '127.0.0.1', port, path, headers: { host: new URL(origin).host, origin } },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (s) => (body += s));
        response.on('end', () => res({ status: response.statusCode, body }));
      },
    );
    req.setTimeout(5000, () => req.destroy(new Error('Timed out')));
    req.on('error', rej);
    req.end();
  });
}
for (const path of ['/healthz', '/developer', '/qa', '/app.js', '/app.css']) {
  const { status, body } = await probe(path);
  assert.equal(status, 200, 'Check the server address, port and origin for ' + path);
  assert.ok(body.length);
  if (path === '/healthz') assert.equal(JSON.parse(body).status, 'ok');
  if (['/developer', '/qa'].includes(path)) {
    assert.match(body, /<title>LeapAI QA<\/title>/);
    if (origin.startsWith('https://')) assert.match(body, /data-company="true"/);
  }
  console.log('OK ' + path);
}
