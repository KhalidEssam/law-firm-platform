import { request } from 'node:https';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';

const load = (name) => readFileSync('/worker/' + name);
const bff = process.env.SESSION_BFF_KEY;
const client = randomBytes(32).toString('hex');
const host = 'sessions-staging.rwaq.app';
function send(
  method,
  path,
  { cert = 'worker', token, body, headers = {} } = {},
) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host,
        path,
        method,
        agent: false,
        ca: load('servers.crt'),
        ...(cert
          ? { cert: load(cert + '.crt'), key: load(cert + '.key') }
          : {}),
        headers: {
          'x-session-bff': bff,
          'x-session-client': client,
          ...(token ? { authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        timeout: 14000,
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, text }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
async function check(method, path, expected, options = {}) {
  const r = await send(method, path, options);
  assert.equal(
    r.status,
    expected,
    method + ' ' + path + ' returned ' + r.status,
  );
  assert.match(r.headers['cache-control'] ?? '', /no-store/);
  for (const h of ['access-control-allow-origin', 'location', 'set-cookie'])
    assert.ok(!r.headers[h]);
  if (expected >= 400)
    assert.ok(
      ![bff, client, 'PRIVATE', 'fixture.', 'tf1_'].some((x) =>
        r.text.includes(x),
      ),
    );
  return r.text ? JSON.parse(r.text) : null;
}
const S = '/sessions';
const start = () => check('POST', S + '/start', 201);
async function login() {
  const { location, browser } = await start();
  const url = new URL(location);
  assert.equal(url.origin, 'https://target-firm-staging.eu.auth0.com');
  const q = url.searchParams;
  const body = {
    browser,
    state: q.get('state'),
    code: ['fixture', q.get('nonce'), q.get('code_challenge')].join('.'),
  };
  const { token } = await check('POST', S + '/callback', 201, { body });
  assert.ok(/^tf1_[\w-]{43}$/.test(token));
  await check('POST', S + '/callback', 401, { body });
  return token;
}
async function main() {
  if (process.argv[2] === 'accounts') {
    const register = process.env.FEATURE_ACCOUNT_REGISTRATION === 'true';
    const active = process.env.FEATURE_ACCOUNT_LOGIN === 'true';
    for (const cert of ['', 'other', 'expired'])
      await assert.rejects(send('GET', '/sessions/current', { cert }));
    const token = active ? await login() : undefined;
    for (const [method, path] of [
      ['GET', '/sessions/current/tickets'],
      ...(register
        ? []
        : [
            ['POST', '/onboarding/register'],
            ['GET', '/onboarding/current'],
          ]),
      ['GET', '/users/me'],
      ['GET', '/customer/profile?owner=x'],
      ['PATCH', '/customer/profile'],
      ['POST', '/customer/changes/start'],
      ['GET', '/customer/submissions/eligibility'],
      ...[
        'consultations',
        'opinions',
        'calls',
        'cases',
        'membership',
        'quotas',
        'documents',
        'invoices',
        'transactions',
        'refunds',
        'disputes',
        'notifications',
        'tickets',
      ].flatMap((k) => ['GET', 'POST'].map((m) => [m, '/customer/' + k])),
    ]) {
      const reply = await send(method, path, {
        token,
        body: method === 'GET' ? undefined : {},
        headers: { 'x-feature-payments': 'true' },
      });
      assert.equal(reply.status, 404, path);
      assert.ok(!reply.headers['x-request-id'], path);
    }
    if (active) {
      const summary = await check('GET', '/sessions/current', 200, { token });
      assert.deepEqual(summary.permissions, []);
      assert.deepEqual(summary.capabilities.customer, {
        profile: true,
        dashboard: true,
        editProfile: false,
      });
      assert.equal(summary.capabilities.ownTickets, false);
      await check('GET', '/customer/dashboard', 200, { token });
      await check('GET', '/customer/profile', 200, { token });
      await check('POST', '/sessions/start', register ? 201 : 404, {
        body: { enroll: true },
      });
      await check('DELETE', '/sessions/current', 204, { token });
      await check('GET', '/sessions/current', 401, { token });
    } else {
      await check('POST', '/sessions/start', 404);
      await check('GET', '/sessions/current', 404);
      await check('GET', '/customer/profile', 404);
      await check('DELETE', '/sessions/current', 401);
    }
    console.log('Account gateway, mTLS, disabled routes and logout passed');
    return;
  }
  if (process.argv[2] === 'rotated') {
    await check('GET', S + '/current', 401, { cert: 'replacement' });
    await assert.rejects(
      send('GET', S + '/current'),
      /certificate|tls|ssl|alert|socket hang up/i,
    );
    console.log(
      'Replacement certificate trusted and retired certificate rejected',
    );
    return;
  }
  if (process.argv[2] === 'offline') {
    const { location, browser } = await start();
    const state = new URL(location).searchParams.get('state');
    await check('POST', S + '/callback', 401, {
      body: { browser, state, code: 'fixture.offline' },
    });
    console.log('Issuer outage denied login');
    return;
  }
  if (['db-denied', 'db-offline'].includes(process.argv[2])) {
    const result = await send('POST', S + '/start');
    assert.ok([500, 502, 503, 504].includes(result.status));
    assert.ok(
      !/browser|tf1_|DATABASE_URL|permission denied|LoginTransaction/.test(
        result.text,
      ),
    );
    console.log(process.argv[2], 'returned no credential or database details');
    return;
  }
  if (process.argv[2] === 'routes') {
    const routes = JSON.parse(readFileSync(0, 'utf8'));
    assert.equal(routes.length, 407);
    assert.ok(
      routes.some(([method, path]) => method === 'GET' && path === '/metrics'),
    );
    for (const [method, path] of routes) {
      const result = await send(
        method,
        path.replace(
          /:[A-Za-z_][A-Za-z_0-9]*/g,
          '11111111-1111-4111-8111-111111111111',
        ),
      );
      assert.equal(result.status, 404, method + ' ' + path);
      assert.ok(!result.headers['x-request-id']);
    }
    console.log(
      'Private gateway blocked all 406 default handlers plus Prometheus',
    );
    return;
  }
  for (const cert of ['', 'other', 'expired']) {
    await assert.rejects(send('POST', S + '/start', { cert }), (err) =>
      /certificate|tls|ssl|alert|socket hang up/i.test(err.message),
    );
  }
  console.log('Missing, untrusted and expired certificates rejected');
  for (const [method, path] of [
    ['GET', '/users/me'],
    ['GET', '/health/ready'],
    ['GET', '/metrics'],
    ['GET', '/api/docs'],
    ['GET', '/support-tickets'],
    ['GET', S + '/current?userId=2'],
    ['GET', S + '/current/'],
    ['GET', S + '//current'],
    ['GET', S + '/%63urrent'],
    ['GET', S + '/start'],
    ['HEAD', S],
    ['OPTIONS', S],
    ['POST', S + '/current'],
    ['POST', S + '/callback'],
    ['DELETE', S + '/other'],
    ['PATCH', S + '/current'],
    ['POST', '/billing/refunds'],
    ['POST', '/onboarding/review'],
    ['POST', '/onboarding/profile'],
    ['GET', '/onboarding/current?userId=2'],
    ['GET', '/onboarding/current/'],
    ['GET', '/onboarding/mobile/send'],
    ['PATCH', '/onboarding/current'],
    ['POST', '/onboarding/register'],
  ])
    await check(method, path, 404);
  for (const headers of [
    { 'x-session-bff': '' },
    { 'x-session-bff': 'invalid' },
    { 'x-session-client': 'spoof' },
  ])
    await check('POST', S + '/start', 401, { headers });
  await check('GET', S + '/current', 401);
  const local = process.env.TARGET_ONBOARDING_MODE === 'local';
  const restricted = 'ob1_' + randomBytes(32).toString('base64url');
  await check('GET', S + '/current', 401, { token: restricted });
  await check('GET', '/onboarding/current', local ? 401 : 404, {
    token: restricted,
  });
  await check('POST', '/onboarding/register', local ? 401 : 404, {
    body: { confirm: true },
  });
  if (local) {
    await check('POST', '/onboarding/register', 400, {
      body: { confirm: true, role: 'admin' },
    });
    await check('POST', '/onboarding/submit', 401, {
      body: { confirm: true },
      headers: { 'x-session-bff': 'wrong' },
    });
  }
  const oversized = await send('POST', S + '/callback', {
    body: { code: 'x'.repeat(9000) },
  });
  assert.equal(oversized.status, 413);
  console.log('Gateway route, method, credential and size policies passed');
  const old = await login();
  const token = await login();
  const headers = {
    'x-request-id': 'untrusted-id',
    'x-correlation-id': 'untrusted-correlation',
    'user-agent': 'untrusted-agent',
    cookie: 'session=untrusted-cookie',
    origin: 'https://target-firm-staging.rwaq.app',
  };
  const raw = await send('GET', S + '/current', { token, headers });
  assert.equal(raw.status, 200);
  assert.ok(!JSON.stringify(raw.headers).includes('untrusted'));
  assert.ok(!raw.headers['access-control-allow-origin']);
  const summary = await check('GET', S + '/current', 200, { token });
  assert.equal(summary.capabilities.ownTickets, true);
  const mutations = process.env.TARGET_CUSTOMER_MUTATIONS === 'local';
  const testId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const submissions = process.env.TARGET_CUSTOMER_SUBMISSIONS === 'local';
  for (const [method, path] of [
    ['GET', 'submissions/eligibility'],
    ['POST', 'consultations'],
    ['POST', 'opinions'],
    ['PATCH', 'opinions/' + testId],
    ['POST', 'opinions/' + testId + '/submit'],
    ['POST', 'cases'],
    ['POST', 'calls'],
  ]) {
    const route = '/customer/' + path,
      args = method === 'GET' ? {} : { body: { key: testId } };
    await check(method, route, submissions ? 401 : 404, args);
    await check(method, route + '?userId=other', 404, { ...args, token });
    await check(method, route, submissions ? 401 : 404, {
      ...args,
      token: restricted,
    });
    if (submissions && method !== 'GET')
      await check(method, route, 403, { ...args, token });
  }
  for (const [method, relative] of [
    ['PATCH', 'profile'],
    ['PATCH', 'notifications/' + testId + '/read'],
    ['PATCH', 'notifications/' + testId + '/unread'],
    ['POST', 'notifications/read-all'],
    ['POST', 'tickets'],
    ['PATCH', 'tickets/' + testId],
    ['POST', 'tickets/' + testId + '/reopen'],
    ['POST', 'changes/start'],
    ['POST', 'changes/verify'],
    ['POST', 'changes/cancel'],
    ['GET', 'changes/' + testId],
  ]) {
    const path = '/customer/' + relative;
    const args = method === 'GET' ? {} : { body: { key: testId } };
    await check(method, path, mutations ? 401 : 404, args);
    await check(method, path + '?userId=other', 404, { ...args, token });
    await check(method, path, mutations ? 401 : 404, {
      ...args,
      token: restricted,
    });
  }
  if (mutations) {
    await check('POST', '/customer/tickets', 403, {
      token,
      body: {
        key: testId,
        subject: 'Billing concern',
        category: 'billing',
        description: 'Please check my invoice amount.',
      },
    });
    await check('PATCH', '/customer/profile', 400, {
      token,
      body: { key: testId, version: '0', city: 'Cairo', userId: testId },
    });
    await check('GET', '/customer/changes/' + testId, 404, { token });
  }
  const workspace = process.env.TARGET_CUSTOMER_MODE === 'read-only';
  for (const path of ['/customer/dashboard', '/customer/profile']) {
    await check('GET', path, workspace ? 401 : 404);
    await check('GET', path, workspace ? 401 : 404, { token: restricted });
    await check('GET', path, workspace ? 401 : 404, {
      token,
      headers: { 'x-session-bff': 'bad' },
    });
    for (const suffix of ['?userId=second', '/', '/second'])
      await check('GET', path + suffix, 404, { token });
    for (const method of ['POST', 'PATCH', 'DELETE', 'HEAD'])
      await check(method, path, 404, { token });
    const data = await check('GET', path, workspace ? 200 : 404, {
      token,
      headers: { 'x-user-id': 'second' },
    });
    if (workspace) {
      assert.equal(data.fullName, 'Pilot Reader');
      assert.deepEqual(
        Object.keys(data).sort(),
        path.endsWith('dashboard')
          ? ['activeSessions', 'emailVerified', 'fullName', 'mobileVerified']
          : [
              'city',
              'emailVerified',
              'fullName',
              'mobileVerified',
              'profession',
              ...(mutations ? ['version'] : []),
            ],
      );
    }
  }
  if (workspace)
    assert.deepEqual(summary.capabilities.customer, {
      dashboard: true,
      profile: true,
      editProfile: mutations,
      ...(mutations
        ? { createTicket: false, updateTicket: false, markNotifications: true }
        : {}),
      membership: true,
      documents: true,
      billing: true,
      tickets: true,
      notifications: true,
      quotas: true,
      consultations: false,
      opinions: false,
      cases: false,
      calls: false,
    });
  else assert.equal(summary.capabilities.customer, undefined);
  for (const area of [
    'membership',
    'quotas',
    'cases',
    'opinions',
    'consultations',
    'calls',
  ]) {
    const path = '/customer/' + area;
    const service = !['membership', 'quotas'].includes(area);
    await check('GET', path, workspace ? (service ? 403 : 200) : 404, {
      token,
    });
    for (const suffix of [
      '?userId=another',
      '?page=0',
      '?page=1&page=2',
      '/bad',
      '/',
      '?page=10000',
    ])
      await check('GET', path + suffix, 404, { token });
    await check('POST', path, 404, { token });
    if (service)
      await check(
        'GET',
        path + '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        workspace ? 403 : 404,
        { token },
      );
  }
  for (const area of [
    'documents',
    'invoices',
    'transactions',
    'refunds',
    'disputes',
    'notifications',
    'tickets',
  ]) {
    const path = '/customer/' + area;
    const detail = path + '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    for (const p of [path, detail]) {
      await check('GET', p, workspace ? 401 : 404);
      await check('GET', p, workspace ? 401 : 404, { token: restricted });
      await check('POST', p, 404, { token });
      await check('DELETE', p, 404, { token });
      await check('GET', p + '?userId=second', 404, { token });
    }
    for (const suffix of [
      '?page=0',
      '?page=1&page=2',
      '?page=10000',
      '/bad',
      '/',
    ])
      await check('GET', path + suffix, 404, { token });
    await check('GET', detail, 404, { token });
    await check('GET', path + '?page=2', workspace ? 200 : 404, { token });
  }
  const rows = await check('GET', S + '/current/tickets', 200, { token });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ticketNumber, 'pilot-101');
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'createdAt',
    'status',
    'ticketNumber',
  ]);
  const devices = await check('GET', S, 200, { token });
  assert.equal(devices.length, 2);
  await check('DELETE', S + '/' + devices.find((d) => !d.current).id, 204, {
    token,
  });
  await check('GET', S + '/current', 401, { token: old });
  const next = await check('POST', S + '/rotate', 201, { token });
  await check('GET', S + '/current', 200, next);
  await check('DELETE', S + '/current', 204, next);
  await check('GET', S, 401, next);
  const fresh = await login();
  const replacement = await check('POST', S + '/rotate', 201, { token: fresh });
  await check('POST', S + '/rotate', 401, { token: fresh });
  await check('GET', S, 401, replacement);
  const last = await login();
  for (let i = 0; i < 30; i++)
    await check('GET', S + '/current/tickets', 200, { token: last });
  await check('GET', S + '/current/tickets', 429, { token: last });
  await check('GET', S + '/current', 200, { token: last });
  await check('DELETE', S + '/all', 204, { token: last });
  await check('GET', S, 401, { token: last });
  console.log(
    '9/9 session routes, signed issuer, ownership, device revocation, rotation and replay passed',
  );
}
await main();
