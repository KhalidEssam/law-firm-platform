import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { loginConfig } from '../lib/auth/config';
import { onboardingAction } from '../lib/auth/onboarding';
import {
  currentSession,
  customerDashboard,
  serviceRead,
  customerProfile,
  ownTickets,
  devices,
  sessionAction,
  sessionName,
  sessionSettings,
} from '../lib/auth/application-sessions';

const web = 'https://target-firm-staging.rwaq.app',
  host = new URL(web).host;
const api = 'https://sessions-staging.rwaq.app';
const client = 'd'.repeat(64);
const bindingMock = {
  fetch: (url: string, init: RequestInit) => globalThis.fetch(url, init),
};
const context = Symbol.for('__cloudflare-context__');
const worker = globalThis as typeof globalThis & { [key: symbol]: unknown };
worker[context] = { env: { SESSION_MTLS: bindingMock } };
const key = 'k'.repeat(43),
  token = 'tf1_' + 'a'.repeat(43),
  binding = 'x'.repeat(43);
const env = {
  SESSION_BFF_KEY: key,
  APP_BASE_URL: web,
  API_ORIGIN: 'https://api-staging.rwaq.app',
  SESSION_API_ORIGIN: api,
  AUTH0_MODE: 'disabled',
  TARGET_SESSION_MODE: 'isolated',
  TARGET_DEPLOYMENT_MODE: 'local-isolated',
  PUBLIC_CATALOG_PREVIEW: 'false',
};
const req = (path: string, method = 'POST', origin = web) =>
  new NextRequest(web + '/session/' + path, {
    method,
    headers: {
      host,
      'x-session-client': client,
      origin,
      ...(path === 'rotate' ? { 'x-session-control': 'rotate' } : {}),
      cookie: sessionName + '=' + token + '; __Host-tf-login=' + binding,
    },
  });
test('onboarding requires explicit mode, origin, browser binding and minimal forms', async (t) => {
  const original = process.env;
  process.env = { ...original, ...env, TARGET_ONBOARDING_MODE: 'disabled' };
  t.after(() => {
    process.env = original;
  });
  const transport = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      state: 'profile_required',
      ending: null,
      expiresAt: new Date(Date.now() + 300000).toISOString(),
      onboardingToken: 'ob1_' + 'b'.repeat(43),
    }),
  );
  const form = (body = 'confirm=yes', origin = web, withBrowser = true) =>
    new NextRequest(web + '/session/onboarding-action/register', {
      method: 'POST',
      headers: {
        host,
        origin,
        'x-session-client': client,
        'content-type': 'application/x-www-form-urlencoded',
        cookie:
          '__Host-tf-enroll=ob1_' +
          'a'.repeat(43) +
          (withBrowser ? '; __Host-tf-enroll-browser=' + binding : ''),
      },
      body,
    });
  const post = (request: NextRequest) => onboardingAction(request, 'register');
  assert.equal((await post(form())).status, 404);
  process.env.TARGET_ONBOARDING_MODE = 'local';
  assert.equal((await onboardingAction(form(), 'review')).status, 404);
  assert.equal(
    (await post(form(undefined, 'https://example.invalid'))).status,
    403,
  );
  assert.equal(
    (await post(form(undefined, web, false))).headers.get('location'),
    web + '/session/onboarding/recovery',
  );
  for (const extra of [
    'role=admin',
    'confirm=yes',
    'userId=1',
    'verified=true',
  ])
    assert.equal(
      (await post(form('confirm=yes&' + extra))).headers.get('location'),
      web + '/session/onboarding?error=invalid',
    );
  assert.equal(transport.mock.callCount(), 0);
  const response = await post(form());
  assert.equal(
    response.headers.get('location'),
    web + '/session/onboarding/profile',
  );
  assert.equal(transport.mock.callCount(), 1);
  assert.equal(response.cookies.get('__Host-tf-enroll')?.httpOnly, true);
  assert.equal(response.cookies.has(sessionName), false);
});
test('workspace reads require local opt-in, an application credential and strict owner DTOs', async (t) => {
  const values = {
    fullName: 'Reader',
    emailVerified: true,
    mobileVerified: false,
  };
  const profile = { ...values, city: null, profession: 'Teacher' };
  const fetch = t.mock.fn<typeof bindingMock.fetch>(async (url) =>
    Response.json(
      url === api + '/customer/dashboard'
        ? { ...values, activeSessions: 2 }
        : profile,
    ),
  );
  const cfg = { binding: { fetch }, key, client, workspace: true };
  assert.equal(
    sessionSettings(
      { ...env, TARGET_CUSTOMER_MODE: 'read-only' },
      host,
      client,
    ),
    null,
  );
  assert.equal(
    sessionSettings(
      {
        ...env,
        TARGET_ONBOARDING_MODE: 'local',
        TARGET_CUSTOMER_MODE: 'write',
      },
      host,
      client,
    ),
    null,
  );
  assert.equal(
    (await customerProfile({ ...cfg, workspace: false }, token)).ok,
    false,
  );
  assert.equal((await customerDashboard(cfg, 'ob1_' + binding)).ok, false);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await customerProfile(cfg, token), {
    ok: true,
    data: profile,
  });
  assert.deepEqual(await customerDashboard(cfg, token), {
    ok: true,
    data: { ...values, activeSessions: 2 },
  });
  assert.deepEqual(
    fetch.mock.calls.map((c) => c.arguments[0]),
    [api + '/customer/profile', api + '/customer/dashboard'],
  );
  for (const call of fetch.mock.calls) {
    const init = call.arguments[1];
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), 'Bearer ' + token);
    assert.ok(!headers.has('cookie') && !headers.has('x-user-id'));
  }
  fetch.mock.mockImplementation(async () =>
    Response.json({ ...profile, issuer: 'private' }),
  );
  assert.deepEqual(await customerProfile(cfg, token), {
    ok: false,
    error: 'unavailable',
  });
  fetch.mock.mockImplementation(
    async () => new Response(null, { status: 403 }),
  );
  assert.deepEqual(await customerDashboard(cfg, token), {
    ok: false,
    error: 'denied',
  });
});
test('sessions stay off on live and public preview', () => {
  for (const input of [
    { ...env, TARGET_SESSION_MODE: '' },
    { ...env, TARGET_DEPLOYMENT_MODE: 'hosted-isolated' },
    { ...env, TARGET_DEPLOYMENT_MODE: undefined },
    { ...env, TARGET_ONBOARDING_MODE: 'hosted' },
    { ...env, AUTH0_MODE: 'identity-only' },
    { ...env, PUBLIC_CATALOG_PREVIEW: 'true' },
    { ...env, API_ORIGIN: web },
    { ...env, SESSION_BFF_KEY: '' },
    { ...env, SESSION_API_ORIGIN: env.API_ORIGIN },
  ])
    assert.equal(sessionSettings(input, host, client), null);
  assert.ok(sessionSettings(env, host, client));
  assert.equal(sessionSettings(env, host, 'spoof'), null);
  const saved = worker[context];
  try {
    worker[context] = { env: {} };
    assert.equal(sessionSettings(env, host, client), null);
  } finally {
    worker[context] = saved;
  }
  assert.equal(sessionSettings(env, 'target-firm.rwaq.app', client), null);
});
test('an mTLS failure never falls back to a public fetch or retries', async (t) => {
  const publicFetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json([]),
  );
  const transport = t.mock.fn<typeof bindingMock.fetch>(async () => {
    throw new Error('client certificate unavailable');
  });
  const result = await devices(
    { key, client, binding: { fetch: transport } },
    token,
  );
  assert.deepEqual(result, { ok: false, error: 'unavailable' });
  assert.equal(publicFetch.mock.callCount(), 0);
  assert.equal(transport.mock.callCount(), 1);
  const [url, init] = transport.mock.calls[0].arguments;
  assert.equal(url, api + '/sessions');
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
  assert.equal(new Headers(init.headers).get('x-session-client'), client);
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
  for (const operation of ['start', 'current', 'all']) {
    const opaqueOrigin = req(operation, 'POST', 'null');
    assert.equal((await sessionAction(opaqueOrigin, operation)).status, 403);
    opaqueOrigin.headers.delete('origin');
    assert.equal((await sessionAction(opaqueOrigin, operation)).status, 403);
  }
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
    if (action === 'rotate') assert.equal(response.status, 204);
    else assert.equal(response.headers.get('location'), web + '/session');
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
  assert.deepEqual(
    await devices({ key, client, binding: bindingMock }, token),
    { ok: true, data: [] },
  );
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

const capabilities = {
  ownTickets: true,
  account: false,
  portal: false,
  work: false,
  admin: false,
};
const summary = {
  status: 'active',
  roles: ['user'],
  permissions: ['read:support-tickets'],
  capabilities,
};

test('SDK credentials cannot enable fallback from a conflicting or unknown mode', () => {
  const live = {
    APP_BASE_URL: 'https://target-firm.rwaq.app',
    AUTH0_DOMAIN: 'login.example.org',
    AUTH0_CLIENT_ID: 'id',
    AUTH0_CLIENT_SECRET: 'secret',
    AUTH0_SECRET: 'b'.repeat(64),
    AUTH0_MODE: 'identity-only',
  };
  assert.equal(loginConfig(live)?.mode, 'identity-only');
  for (const mode of ['isolated', 'invalid']) {
    assert.equal(loginConfig({ ...live, TARGET_SESSION_MODE: mode }), null);
    assert.equal(
      loginConfig({
        ...live,
        AUTH0_MODE: '',
        API_ORIGIN: api,
        AUTH0_AUDIENCE: 'urn:api',
        TARGET_SESSION_MODE: mode,
      }),
      null,
    );
  }
});

test('only typed capabilities and ticket summaries survive the fixed private reads', async (t) => {
  const calls: string[] = [];
  let result: unknown = summary;
  t.mock.method(
    globalThis,
    'fetch',
    async (url: string, options: RequestInit) => {
      const headers = new Headers(options.headers);
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.ok(options.signal);
      assert.equal(headers.get('authorization'), 'Bearer ' + token);
      assert.equal(headers.get('x-session-bff'), key);
      assert.equal(headers.get('x-session-client'), client);
      assert.equal(headers.has('cookie'), false);
      calls.push(url);
      return Response.json(result);
    },
  );
  assert.deepEqual(
    await currentSession({ key, client, binding: bindingMock }, 'bad'),
    {
      ok: false,
      error: 'expired',
    },
  );
  assert.deepEqual(
    await currentSession({ key, client, binding: bindingMock }, token),
    {
      ok: true,
      data: capabilities,
    },
  );
  const rows = [
    {
      ticketNumber: 'TKT-123',
      createdAt: new Date().toISOString(),
      status: 'in_progress',
    },
  ];
  result = rows;
  assert.deepEqual(
    await ownTickets({ key, client, binding: bindingMock }, token),
    { ok: true, data: rows },
  );
  assert.deepEqual(calls, [
    api + '/sessions/current',
    api + '/sessions/current/tickets',
  ]);
  for (result of [
    { ...summary, token },
    { ...summary, status: 'pending' },
    { ...summary, capabilities: { ...capabilities, admin: true } },
  ])
    assert.deepEqual(
      await currentSession({ key, client, binding: bindingMock }, token),
      {
        ok: false,
        error: 'unavailable',
      },
    );
  for (result of [
    [{ ...rows[0], subject: 'private' }],
    Array(11).fill(rows[0]),
    [{ ...rows[0], status: 'invalid' }],
  ])
    assert.deepEqual(
      await ownTickets({ key, client, binding: bindingMock }, token),
      {
        ok: false,
        error: 'unavailable',
      },
    );
});

test('only a confirmed 401 clears a stale cookie, all failures are redacted and never retried', async (t) => {
  const original = process.env;
  process.env = { ...original, ...env };
  t.after(() => {
    process.env = original;
  });
  let status = 401,
    calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (status === 0) throw new Error(token);
    return Response.json(status === 200 ? summary : { message: token }, {
      status,
    });
  });
  const forged = req('rotate');
  forged.headers.delete('x-session-control');
  assert.equal((await sessionAction(forged, 'rotate')).status, 403);
  const cross = req('rotate');
  cross.headers.set('sec-fetch-site', 'cross-site');
  assert.equal((await sessionAction(cross, 'rotate')).status, 403);
  assert.equal(
    (await sessionAction(req('tickets'), 'current/tickets')).status,
    404,
  );
  assert.equal(calls, 0);
  for (const [code, error] of [
    [401, 'expired'],
    [403, 'denied'],
    [404, 'missing'],
    [409, 'refresh'],
    [429, 'limited'],
    [503, 'unavailable'],
    [0, 'unavailable'],
  ] as const) {
    status = code;
    const before: number = calls;
    for (const read of [devices, currentSession, ownTickets])
      assert.deepEqual(
        await read({ key, client, binding: bindingMock }, token),
        { ok: false, error },
      );
    const action = await sessionAction(req('all'), 'all');
    assert.equal(
      action.headers.get('location'),
      web + '/session?error=' + error,
    );
    const rotate = await sessionAction(req('rotate'), 'rotate');
    assert.deepEqual(await rotate.json(), { error });
    const cleanup = await sessionAction(req('expired', 'GET'), 'expired');
    for (const res of [action, rotate, cleanup]) {
      assert.equal(
        res.cookies.get(sessionName)?.maxAge,
        status === 401 ? 0 : undefined,
      );
      assert.match(res.headers.get('cache-control')!, /no-store/);
    }
    assert.equal(calls - before, 6);
  }
  status = 200;
  assert.equal(
    (await sessionAction(req('expired', 'GET'), 'expired')).cookies.has(
      sessionName,
    ),
    false,
  );
  status = 401;
  assert.equal(
    (
      await sessionAction(
        req('callback?code=a&state=' + binding, 'GET'),
        'callback',
      )
    ).cookies.has(sessionName),
    false,
  );
});
test('7I-B only forwards bounded customer paths to the private binding', async () => {
  const urls: string[] = [];
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const summary = {
    id,
    reference: 'Request-1',
    status: 'pending',
    submittedAt: new Date().toISOString(),
  };
  const cfg = {
    key,
    client,
    workspace: true,
    binding: {
      fetch: async (url: string, init: RequestInit) => {
        assert.equal(init.cache, 'no-store');
        assert.equal(init.method, 'GET');
        urls.push(url);
        return Response.json(
          url.endsWith(id)
            ? {
                ...summary,
                scheduledAt: null,
                finishedAt: null,
                recordingUrl: 'private',
              }
            : { items: [summary], page: 2, hasMore: false },
        );
      },
    },
  };
  for (const page of [0, 1.1, 10000])
    assert.equal((await serviceRead(cfg, token, 'calls', page)).ok, false);
  for (const value of ['../cases', id + '?userId=other', ''])
    assert.equal((await serviceRead(cfg, token, 'calls', 1, value)).ok, false);
  assert.equal(
    (await serviceRead({ ...cfg, workspace: false }, token, 'membership')).ok,
    false,
  );
  assert.equal(urls.length, 0);
  assert.equal((await serviceRead(cfg, token, 'calls', 2)).ok, true);
  assert.deepEqual(await serviceRead(cfg, token, 'calls', 1, id), {
    ok: false,
    error: 'unavailable',
  });
  assert.deepEqual(urls, [
    api + '/customer/calls?page=2',
    api + '/customer/calls/' + id,
  ]);
});
test('7I-B rejects contradictory quota states and extra commercial fields', async () => {
  const { quotas, membership } = await import('../lib/auth/customer-services');
  const items = [
    'CONSULTATION',
    'LEGAL_OPINION',
    'LITIGATION',
    'CALL_REQUEST',
    'SERVICE_REQUEST',
  ].map((code) => ({
    code,
    state: 'excluded',
    unit: code === 'CALL_REQUEST' ? 'minutes' : 'requests',
  }));
  assert.equal(quotas.safeParse({ status: 'active', items }).success, true);
  assert.equal(quotas.safeParse({ status: 'expired', items }).success, false);
  assert.equal(
    quotas.safeParse({ status: 'active', items: items.map(() => items[0]) })
      .success,
    false,
  );
  const plan = {
    status: 'none',
    tier: null,
    startDate: null,
    endDate: null,
    autoRenew: false,
    purchase: null,
    included: [],
    cycle: null,
  };
  assert.equal(membership.safeParse(plan).success, true);
  assert.equal(
    membership.safeParse({ ...plan, paymentId: 'private' }).success,
    false,
  );
});
