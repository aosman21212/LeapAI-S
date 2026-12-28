import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const hex = () => randomBytes(32).toString('hex');
const stateCookie = '__Host-leapqa-oauth';

async function json(url, options) {
  const res = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Error('Provider returned ' + res.status);
  return res.json();
}

// Each profile returns only addresses that the provider itself has verified, best match first.
export const providers = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    api: 'https://openidconnect.googleapis.com',
    scope: 'openid email profile',
    async profile(api, headers) {
      const user = await json(api + '/v1/userinfo', { headers });
      return { name: user.name, emails: user.email_verified === true ? [user.email] : [] };
    },
  },
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    api: 'https://api.github.com',
    scope: 'read:user user:email',
    async profile(api, headers) {
      const [user, emails] = await Promise.all([
        json(api + '/user', { headers }),
        json(api + '/user/emails', { headers }),
      ]);
      return {
        name: user.name || user.login,
        emails: emails
          .filter((e) => e.verified === true)
          .sort((a, b) => Number(b.primary) - Number(a.primary))
          .map((e) => e.email),
      };
    },
  },
};

export function oauthSettings(env, origin) {
  const enabled = {};
  for (const [name, provider] of Object.entries(providers)) {
    const id = env[name.toUpperCase() + '_CLIENT_ID']?.trim();
    const secret = env[name.toUpperCase() + '_CLIENT_SECRET']?.trim();
    if (!id && !secret) continue;
    if (!id || !secret)
      throw Error('Set both ' + name.toUpperCase() + '_CLIENT_ID and ' + name.toUpperCase() + '_CLIENT_SECRET.');
    enabled[name] = { ...provider, id, secret, callback: origin + '/api/auth/' + name + '/callback' };
  }
  return enabled;
}

export function startOauth(name, provider) {
  const state = hex();
  const verifier = hex();
  const url = new URL(provider.authorize);
  url.search = new URLSearchParams({
    client_id: provider.id,
    redirect_uri: provider.callback,
    response_type: 'code',
    scope: provider.scope,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  // Lax, because the provider sends the browser back from another site.
  const cookie =
    stateCookie + '=' + [name, state, verifier].join('.') + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600';
  return { location: url.href, cookie };
}

export const clearOauth = stateCookie + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';

export async function finishOauth(name, provider, url, cookies) {
  const saved = new RegExp('(?:^|;\\s*)' + stateCookie + '=' + name + '\\.([a-f0-9]{64})\\.([a-f0-9]{64})(?:;|$)').exec(
    cookies || '',
  );
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code');
  if (!saved || !code || !/^[a-f0-9]{64}$/.test(state) || !timingSafeEqual(Buffer.from(saved[1]), Buffer.from(state)))
    throw Error('Invalid sign-in response');
  const { access_token: token } = await json(provider.token, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: provider.id,
      client_secret: provider.secret,
      code,
      code_verifier: saved[2],
      grant_type: 'authorization_code',
      redirect_uri: provider.callback,
    }),
  });
  if (typeof token !== 'string' || !token) throw Error('Missing access token');
  return provider.profile(provider.api, {
    accept: 'application/json',
    authorization: 'Bearer ' + token,
    'user-agent': 'LeapAI-QA',
  });
}
