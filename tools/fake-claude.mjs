// A pretend Claude Managed Agents server for tests. It follows a script and never leaves this computer.
// Set ANTHROPIC_BASE_URL to its address to try the screens without a Claude account.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export function fakeClaude(script) {
  const fake = { sessions: new Map(), files: new Map(), requests: [], fail: null, script, url: '', cost: '37', github: {} };
  const id = (prefix) => prefix + '_' + randomUUID().slice(0, 8);
  const add = (session, event) =>
    session.events.push({ id: id('sevt'), processed_at: new Date(Date.now()).toISOString(), ...event });
  const idle = (session, stop_reason) => {
    session.status = 'idle';
    add(session, { type: 'session.status_idle', stop_reason, stop_details: null });
  };
  fake.idle = idle;
  fake.add = add;
  // Sends the next scripted call, or ends the turn.
  function advance(session) {
    const next = session.steps.shift();
    if (!next) return idle(session, { type: 'end_turn' });
    if (next.wait) return;
    if (next.stop) return idle(session, { type: next.stop });
    if (next.error) {
      add(session, { type: 'session.error', error: { type: next.error, message: '', retry_status: { type: 'retrying' } } });
      return;
    }
    if (next.ask) {
      const event = { id: id('sevt'), type: 'agent.tool_use', name: 'bash', input: {}, evaluated_permission: 'ask' };
      add(session, event);
      return idle(session, { type: 'requires_action', event_ids: [event.id] });
    }
    for (const [name, body] of Object.entries(next.files || {})) {
      const file = { id: id('file'), scope: session.id, filename: name, body: Buffer.from(body) };
      fake.files.set(file.id, file);
    }
    const event = { id: id('sevt'), type: 'agent.custom_tool_use', name: next.tool, input: next.input, evaluated_permission: 'allow' };
    add(session, event);
    idle(session, { type: 'requires_action', event_ids: [event.id] });
  }
  function receive(session, event) {
    add(session, event);
    if (event.type === 'user.message') {
      session.steps = fake.script(event.content[0].text, session);
      session.status = 'running';
      add(session, { type: 'session.status_running' });
      setTimeout(() => advance(session), fake.delay || 0);
    } else if (event.type === 'user.interrupt') idle(session, { type: 'end_turn' });
    else {
      session.answers.push(event);
      session.status = 'running';
      add(session, { type: 'session.status_running' });
      setTimeout(() => advance(session), fake.delay || 0);
    }
  }
  const page = (data) => ({ data, has_more: false, next_page: null, first_id: null, last_id: null });
  function route(method, path, query, body) {
    // GitHub's answers about the code. A test can replace the status of each one.
    if (path.startsWith('/repos/')) {
      const { repository = 200, branch = 200 } = fake.github;
      return path.includes('/branches/') ? [branch, {}] : [repository, { default_branch: 'main' }];
    }
    const [, , group, key, sub, action] = path.split('/');
    if (group === 'agents' || group === 'environments')
      return [200, { id: key || id(group === 'agents' ? 'agent' : 'env'), version: 1 }];
    if (group === 'files') {
      if (method === 'DELETE') return [fake.files.delete(key) ? 200 : 404, { id: key }];
      if (sub === 'content') return [200, fake.files.get(key).body];
      const list = [...fake.files.values()].filter((f) => f.scope === query.get('scope_id'));
      return [200, page(list.map((f) => ({ id: f.id, filename: f.filename, size_bytes: f.body.length, downloadable: true })))];
    }
    if (group === 'sessions' && !key) {
      const session = { id: id('sesn'), body, status: 'idle', events: [], answers: [], steps: [] };
      fake.sessions.set(session.id, session);
      return [200, { id: session.id, status: 'idle' }];
    }
    const session = fake.sessions.get(key);
    if (!session) return [404, { type: 'error', error: { type: 'not_found_error', message: 'Not found' } }];
    if (sub === 'events' && !action) {
      if (method === 'POST') {
        body.events.forEach((event) => receive(session, event));
        return [200, { data: [] }];
      }
      const types = [...query].filter(([name]) => name.startsWith('types')).map(([, value]) => value);
      return [200, page(session.events.filter((e) => !types.length || types.includes(e.type)))];
    }
    if (method === 'DELETE') {
      if (session.status === 'running') return [400, { type: 'error', error: { type: 'invalid_request_error', message: 'running' } }];
      fake.sessions.delete(key);
      return [200, { id: key }];
    }
    return [200, { id: key, status: session.status, usage: { list_cost: { amount: fake.cost, currency: 'USD' } } }];
  }
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const url = new URL(req.url, 'http://fake');
    fake.requests.push({ method: req.method, path: url.pathname, raw, key: req.headers['x-api-key'] });
    const [status, data] = fake.fail?.(req.method, url.pathname) || route(req.method, url.pathname, url.searchParams, raw && JSON.parse(raw));
    if (status === 0) return req.socket.destroy();
    const binary = Buffer.isBuffer(data);
    res.writeHead(status, { 'content-type': binary ? 'application/octet-stream' : 'application/json' });
    res.end(binary ? data : JSON.stringify(data));
  });
  fake.start = (port = 0) =>
    new Promise((resolve) =>
      server.listen(port, '127.0.0.1', () => {
        fake.url = 'http://127.0.0.1:' + server.address().port;
        resolve(fake.url);
      }),
    );
  fake.stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  return fake;
}
