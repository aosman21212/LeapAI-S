import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mongoLogins } from './login-store.mjs';
import { clearOauth, finishOauth, startOauth } from './oauth.mjs';

export const roles = ['user', 'admin', 'superadmin'];
const codeMinutes = 10;
const passwordAttempts = 10;
const passwordMinutes = 15;
// People who keep working still have to sign in again after this time.
const sessionHours = 12;
const pattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const domainPattern = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const hash = (text) => createHash('sha256').update(text).digest('hex');
const token = () => randomBytes(32).toString('hex');
const reply = (data, status = 200, headers = {}) => Response.json(data, { status, headers });
const problem = (status, error) => reply({ error }, status);
const words = (text) => (text || '').split(/[\s,]+/).filter(Boolean).map((s) => s.toLowerCase());

const derive = promisify(scrypt);
const cost = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
async function protect(password) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await derive(password.normalize('NFKC'), salt, 32, cost)).toString('hex');
}
async function matches(password, stored) {
  // Do the same work for an unknown account, so timing does not reveal which emails exist.
  const [salt, key] = (stored || '00'.repeat(16) + ':' + '00'.repeat(32)).split(':').map((s) => Buffer.from(s, 'hex'));
  const same = timingSafeEqual(await derive(password.normalize('NFKC'), salt, 32, cost), key);
  return same && !!stored;
}
const validPassword = (value) => typeof value === 'string' && value.length >= 8 && value.length <= 200;

function email(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return text.length <= 254 && pattern.test(text) ? text : null;
}
function name(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 150) : '';
}

export function authSettings(env) {
  const superadmins = words(env.LEAP_QA_SUPERADMINS);
  const domains = words(env.LEAP_QA_EMAIL_DOMAINS).map((s) => s.replace(/^@/, ''));
  if (!superadmins.length || !superadmins.every((s) => email(s)))
    throw Error('Set LEAP_QA_SUPERADMINS to at least one valid email address.');
  if (!domains.every((s) => domainPattern.test(s)))
    throw Error('LEAP_QA_EMAIL_DOMAINS must list domains such as example.com.');
  const signupCode = env.LEAP_QA_SIGNUP_CODE || 'on';
  if (!['on', 'off'].includes(signupCode)) throw Error('LEAP_QA_SIGNUP_CODE must be on or off.');
  const signinCode = env.LEAP_QA_SIGNIN_CODE || 'off';
  if (!['on', 'off'].includes(signinCode)) throw Error('LEAP_QA_SIGNIN_CODE must be on or off.');
  const notifications = env.LEAP_QA_NOTIFICATIONS || 'on';
  if (!['on', 'off'].includes(notifications)) throw Error('LEAP_QA_NOTIFICATIONS must be on or off.');
  const sessionMinutes = Number(env.LEAP_QA_SESSION_MINUTES || 15);
  if (!Number.isInteger(sessionMinutes) || sessionMinutes < 5 || sessionMinutes > sessionHours * 60)
    throw Error('LEAP_QA_SESSION_MINUTES must be a whole number from 5 to ' + sessionHours * 60 + '.');
  return {
    sessionMinutes,
    superadmins: new Set(superadmins),
    domains: new Set(domains),
    signupCode: signupCode === 'on',
    signinCode: signinCode === 'on',
    notifications: notifications === 'on',
  };
}

export async function createAuth(db, settings, sendCode, providers = {}, logins) {
  const { superadmins, domains, signupCode, signinCode, notifications, sessionMinutes } = settings;
  const users = db.collection('users');
  logins ??= await mongoLogins(db);

  // Superadmins from the server settings always keep access, so nobody can lock everyone out.
  function view(user) {
    const fixed = superadmins.has(user._id);
    const role = fixed ? 'superadmin' : user.role;
    return {
      email: user._id,
      name: user.name,
      role,
      disabled: !fixed && user.disabled,
      fixed,
      requested: role === 'user' && user.requested === true,
      ...(notifications && { notify: user.notify !== false }),
      lastLoginAt: user.lastLoginAt?.toISOString() || '',
    };
  }
  // Without Max-Age the browser drops the cookie when it closes. The server decides when a session ends.
  const cookie = (value) => '__Host-leapqa=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict';
  const noCookie = cookie('') + '; Max-Age=0';
  const sessionId = (header) => {
    const value = /(?:^|;\s*)__Host-leapqa=([a-f0-9]{64})(?:;|$)/.exec(header || '')?.[1];
    return value ? hash(value) : null;
  };
  const allowed = (address) => superadmins.has(address) || domains.has(address.split('@')[1]);

  async function session(header) {
    const id = sessionId(header);
    if (!id) return null;
    // Each request also extends the session.
    const address = await logins.sessionEmail(id, sessionMinutes * 60);
    // Read the account on every request so role changes apply immediately.
    const user = address && (await users.findOne({ _id: address }));
    if (!user) return null;
    const account = view(user);
    return account.disabled ? null : account;
  }
  async function open(address) {
    const value = token();
    await users.updateOne({ _id: address }, { $set: { lastLoginAt: new Date() } });
    await logins.openSession(hash(value), address, sessionMinutes * 60, sessionHours * 3600);
    return cookie(value);
  }
  // Only call this after the address has been verified, unless sign-up codes are turned off.
  function ensure(address, given) {
    return users.findOneAndUpdate(
      { _id: address },
      {
        $setOnInsert: {
          name: name(given) || address.split('@')[0],
          role: 'user',
          disabled: false,
          createdAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  async function register(address, given) {
    if (view(await ensure(address, given.name)).disabled) return problem(403, 'disabled');
    // Accounts added by a superadmin have no password yet. Never replace an existing one here.
    const user = await users.findOneAndUpdate(
      { _id: address, password: { $exists: false } },
      { $set: { password: given.password, ...(given.requested && { requested: true }) } },
      { returnDocument: 'after' },
    );
    if (!user) return problem(409, 'registered');
    return reply(await profile(view(user)), 200, { 'set-cookie': await open(address) });
  }

  async function issue(address, purpose, extra = {}, deliver = true) {
    const challenge = token();
    const code = String(randomInt(1000000)).padStart(6, '0');
    const refused = await logins.addCode(
      {
        email: address,
        purpose,
        ...extra,
        // The raw challenge stays in the browser, so stored hashes cannot be used to guess a code.
        challenge: hash(challenge),
        code: hash(challenge + ':' + code),
      },
      codeMinutes * 60,
    );
    if (refused) return problem(429, refused);
    if (!deliver) return reply({ challenge });
    const sent = sendCode(address, code, codeMinutes).then(
      () => true,
      (error) => console.error('Sign-in email failed:', error.code || error.name),
    );
    // Waiting for a reset email, or reporting its failure, would reveal that the account exists.
    if (purpose !== 'reset' && !(await sent)) return problem(502, 'mail');
    return reply({ challenge });
  }

  async function signup(input) {
    const address = email(input.email);
    if (!address) return problem(400, 'email');
    if (!validPassword(input.password)) return problem(400, 'password');
    if (!allowed(address) && !(await users.findOne({ _id: address }, { projection: { _id: 1 } })))
      return problem(403, 'domain');
    const given = {
      name: name(input.name),
      password: await protect(input.password),
      requested: input.developer === true,
    };
    return signupCode ? issue(address, 'signup', given) : register(address, given);
  }
  // Returns null when the password is right. Sign-in and password changes share one limit.
  async function refusePassword(address, password, stored, wrong) {
    if (typeof password !== 'string' || password.length > 200) return problem(401, wrong);
    const slot = address + ' ' + Math.floor(Date.now() / (passwordMinutes * 60000));
    // Count before checking, so parallel guesses cannot exceed the limit.
    const count = await logins.countFailure(slot, passwordMinutes * 60);
    if (count > passwordAttempts) return problem(429, 'attempts');
    if (!(await matches(password, stored))) return problem(401, wrong);
    await logins.clearFailures(slot);
    return null;
  }
  async function signin(input) {
    const address = email(input.email);
    if (!address) return problem(400, 'email');
    const user = await users.findOne({ _id: address });
    const refused = await refusePassword(address, input.password, user?.password, 'credentials');
    if (refused) return refused;
    const account = view(user);
    if (account.disabled) return problem(403, 'disabled');
    // The password alone is not enough. The session opens in verify().
    if (signinCode) return issue(address, 'signin');
    return reply(await profile(account), 200, { 'set-cookie': await open(address) });
  }
  async function changePassword(input, account) {
    if (!validPassword(input.password)) return problem(400, 'password');
    const user = await users.findOne({ _id: account.email });
    // Accounts that only use Google or GitHub, or were just removed, have nothing to change.
    if (!user?.password) return problem(409, 'nopassword');
    const refused = await refusePassword(account.email, input.current, user.password, 'current');
    if (refused) return refused;
    // Match the old hash, so only one of several simultaneous changes wins.
    const saved = await users.updateOne(
      { _id: account.email, password: user.password },
      { $set: { password: await protect(input.password) } },
    );
    if (saved.modifiedCount !== 1) return problem(401, 'current');
    await logins.dropCodes(account.email);
    await logins.closeSessions(account.email);
    return reply({}, 200, { 'set-cookie': await open(account.email) });
  }
  async function reset(input) {
    const address = email(input.email);
    if (!address) return problem(400, 'email');
    const user = await users.findOne({ _id: address }, { projection: { _id: 1 } });
    // Unknown emails get the same answers and limits, but nothing is sent.
    return issue(address, 'reset', {}, !!user);
  }

  async function verify(input) {
    const { challenge, code } = input;
    if (!/^[a-f0-9]{64}$/.test(challenge) || !/^\d{6}$/.test(code)) return problem(400, 'code');
    if (input.password !== undefined && !validPassword(input.password)) return problem(400, 'password');
    // Count the attempt before comparing, so parallel guesses cannot exceed the limit.
    const found = await logins.tryCode(hash(challenge));
    if (!found || !timingSafeEqual(Buffer.from(found.code), Buffer.from(hash(challenge + ':' + code))))
      return problem(400, 'code');
    if (found.purpose === 'reset' && input.password === undefined) return problem(400, 'password');
    if (!(await logins.useCode(found.challenge))) return problem(400, 'code');

    const address = found.email;
    if (found.purpose === 'signup') return register(address, found);
    const user = await users.findOne({ _id: address });
    if (!user) return problem(400, 'code');
    if (view(user).disabled) return problem(403, 'disabled');
    if (found.purpose === 'reset') {
      await users.updateOne({ _id: address }, { $set: { password: await protect(input.password) } });
      await logins.dropCodes(address);
      await logins.closeSessions(address);
    }
    return reply(await profile(view(user)), 200, { 'set-cookie': await open(address) });
  }

  async function oauth(req, provider, finishing) {
    const url = new URL(req.url);
    const headers = new Headers();
    const go = (location) => {
      headers.set('location', location);
      return new Response(null, { status: 302, headers });
    };
    if (!finishing) {
      const start = startOauth(provider, providers[provider]);
      headers.append('set-cookie', start.cookie);
      return go(start.location);
    }
    headers.append('set-cookie', clearOauth);
    let result;
    try {
      result = await finishOauth(provider, providers[provider], url, req.headers.get('cookie'));
    } catch (error) {
      console.error('Sign-in with ' + provider + ' failed:', error.message);
      return go('/qa?signin=provider');
    }
    for (const value of result.emails) {
      const address = email(value);
      if (!address || !(allowed(address) || (await users.findOne({ _id: address }, { projection: { _id: 1 } }))))
        continue;
      if (view(await ensure(address, result.name)).disabled) return go('/qa?signin=disabled');
      headers.append('set-cookie', await open(address));
      return go('/qa');
    }
    return go('/qa?signin=domain');
  }

  async function profile(account) {
    if (account.role !== 'superadmin') return { ...account, sessionMinutes };
    // Superadmins from the settings may have asked too, but they already have access.
    const requests = await users.countDocuments({
      _id: { $nin: [...superadmins] },
      requested: true,
      role: 'user',
      disabled: false,
    });
    return { ...account, sessionMinutes, requests };
  }

  async function create(input, actor) {
    const address = email(input.email);
    if (!address) return problem(400, 'email');
    if (!roles.includes(input.role)) return problem(400, 'role');
    const user = {
      _id: address,
      name: name(input.name) || address.split('@')[0],
      role: input.role,
      disabled: false,
      createdAt: new Date(),
      updatedBy: actor.email,
    };
    try {
      await users.insertOne(user);
    } catch (error) {
      if (error.code === 11000) return problem(409, 'exists');
      throw error;
    }
    return reply(view(user));
  }

  async function update(input, actor) {
    const address = email(input.email);
    if (!address) return problem(400, 'email');
    if (!roles.includes(input.role) || typeof input.disabled !== 'boolean') return problem(400, 'role');
    if (address === actor.email || superadmins.has(address)) return problem(403, 'protected');
    const user = await users.findOneAndUpdate(
      { _id: address },
      {
        $set: { role: input.role, disabled: input.disabled, updatedBy: actor.email, updatedAt: new Date() },
        // A new role or an explicit decline settles a Developer request.
        ...((input.role !== 'user' || input.decline === true) && { $unset: { requested: '' } }),
      },
      { returnDocument: 'after' },
    );
    if (!user) return problem(404, 'missing');
    if (input.disabled) await logins.closeSessions(address);
    return reply(view(user));
  }

  return {
    session,
    contacts: async () => (await users.find().toArray()).map(view),
    // Returns null for paths that belong to the project API.
    async handle(req, account) {
      const path = new URL(req.url).pathname.replace(/\/$/, '');
      const route = req.method + ' ' + path;
      if (!/^\/api\/(auth|users)(\/|$)/.test(path)) return null;
      const external = /^GET \/api\/auth\/(\w+)(\/callback)?$/.exec(route);
      if (external && Object.hasOwn(providers, external[1])) return oauth(req, external[1], !!external[2]);
      const input = req.method === 'POST' ? await req.json().catch(() => null) : {};
      if (!input || typeof input !== 'object') return problem(400, 'request');
      if (route === 'POST /api/auth/signup') return signup(input);
      if (route === 'POST /api/auth/signin') return signin(input);
      if (route === 'POST /api/auth/reset') return reset(input);
      if (route === 'POST /api/auth/verify') return verify(input);
      if (route === 'POST /api/auth/logout') {
        const id = sessionId(req.headers.get('cookie'));
        if (id) await logins.closeSession(id);
        return reply({}, 200, { 'set-cookie': noCookie });
      }
      if (!account) return problem(401, 'session');
      if (route === 'GET /api/auth/me') return reply(await profile(account));
      if (route === 'POST /api/auth/password') return changePassword(input, account);
      if (route === 'POST /api/auth/notifications') {
        if (typeof input.enabled !== 'boolean') return problem(400, 'request');
        await users.updateOne({ _id: account.email }, { $set: { notify: input.enabled } });
        return reply({});
      }
      if (route === 'POST /api/auth/logout-all') {
        await logins.closeSessions(account.email);
        return reply({}, 200, { 'set-cookie': noCookie });
      }
      if (path.startsWith('/api/users') && account.role !== 'superadmin') return problem(403, 'role');
      if (route === 'GET /api/users') return reply((await users.find().sort({ _id: 1 }).toArray()).map(view));
      if (route === 'POST /api/users') return create(input, account);
      if (route === 'POST /api/users/update') return update(input, account);
      return problem(404, 'missing');
    },
  };
}
