import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  devices,
  sessionAction,
  sessionName,
  sessionSettings,
} from '../lib/auth/application-sessions';

const web = 'https://target-firm-staging.rwaq.app',
  host = new URL(web).host;
const api = 'https://api-staging.rwaq.app';
const key = 'k'.repeat(43),
  token = 'tf1_' + 'a'.repeat(43),
  binding = 'x'.repeat(43);
const env = {
  SESSION_BFF_KEY: key,
  APP_BASE_URL: web,
  API_ORIGIN: api,
  AUTH0_MODE: 'disabled',
  TARGET_SESSION_MODE: 'isolated',
  PUBLIC_CATALOG_PREVIEW: 'false',
};
const req = (path: string, method = 'POST', origin = web) =>
  new NextRequest(web + '/session/' + path, {
    method,
    headers: {
      host,
      origin,
      cookie: sessionName + '=' + token + '; __Host-tf-login=' + binding,
    },
  });
test('sessions stay off on live and public preview', () => {
  for (const input of [
    { ...env, TARGET_SESSION_MODE: '' },
    { ...env, AUTH0_MODE: 'identity-only' },
    { ...env, PUBLIC_CATALOG_PREVIEW: 'true' },
    { ...env, API_ORIGIN: web },
    { ...env, SESSION_BFF_KEY: '' },
  ])
    assert.equal(sessionSettings(input, host), null);
  assert.equal(sessionSettings(env, 'target-firm.rwaq.app'), null);
});
test('BFF enforces Origin, fixed redirects, browser binding, private cookies and a fixed API', async (t) => {
  const original = process.env;
  process.env = { ...original, ...env };
  t.after(() => {
    process.env = original;
  });
  let result: unknown = {};
  const calls: { url: string; headers: Headers }[] = [];
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    calls.push({ url, headers: new Headers(init.headers) });
    return Promise.resolve(
      result === null
        ? new Response(null, { status: 204 })
        : Response.json(result),
    );
  });
  assert.equal(
    (
      await sessionAction(
        req('current', 'POST', 'https://sibling.rwaq.app'),
        'current',
      )
    ).status,
    403,
  );
  assert.equal((await sessionAction(req('all', 'GET'), 'all')).status, 403);
  assert.equal(
    (
      await sessionAction(
        req('callback?code=a&state=x&state=y', 'GET'),
        'callback',
      )
    ).status,
    303,
  );
  assert.equal(calls.length, 0);
  result = { location: 'https://other.invalid/authorize', browser: binding };
  assert.equal(
    (await sessionAction(req('start'), 'start')).headers.get('location'),
    web + '/session?error=retry',
  );
  const location =
    'https://target-firm-staging.eu.auth0.com/authorize?redirect_uri=' +
    encodeURIComponent(web + '/session/callback');
  result = { location, browser: binding };
  const start = await sessionAction(req('start'), 'start');
  assert.equal(start.headers.get('location'), location);
  assert.ok(start.cookies.get('__Host-tf-login')?.httpOnly);
  result = { token, expiresAt: new Date(Date.now() + 60000).toISOString() };
  for (const action of ['callback', 'rotate']) {
    const response = await sessionAction(
      action === 'rotate'
        ? req(action)
        : req('callback?code=a&state=' + binding, 'GET'),
      action,
    );
    assert.equal(response.headers.get('location'), web + '/session');
    const cookie = response.cookies.get(sessionName);
    assert.equal(cookie?.value, token);
    assert.ok(
      cookie?.secure &&
        cookie.httpOnly &&
        cookie.sameSite === 'lax' &&
        !cookie.domain &&
        cookie.path === '/',
    );
    assert.equal(await response.text(), '');
  }
  result = [];
  assert.deepEqual(await devices({ key }, token), []);
  assert.equal(calls.at(-1)?.headers.get('Authorization'), 'Bearer ' + token);
  assert.equal(calls[2].headers.has('Authorization'), false);
  result = null;
  const logout = await sessionAction(req('all'), 'all');
  assert.equal(logout.cookies.get(sessionName)?.maxAge, 0);
  assert.equal(calls.at(-1)?.url, api + '/sessions/all');
  assert.ok(
    calls.every(
      (c) =>
        c.url.startsWith(api + '/sessions') &&
        c.headers.get('x-session-bff') === key &&
        !c.headers.has('cookie'),
    ),
  );
});
