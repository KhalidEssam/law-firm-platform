import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loginConfig } from '../lib/auth/config';

const config = JSON.parse(readFileSync('wrangler.staging.jsonc', 'utf8'));

test('isolated Worker requires a binding and derives client rate keys without forwarding caller credentials', async () => {
  const policy = '../staging-policy.mjs';
  const { stagingWorker } = await import(policy);
  const seen: Headers[] = [];
  const worker = stagingWorker({
    fetch: async (request: Request) => {
      seen.push(request.headers);
      return new Response('ok', {
        headers: {
          'Content-Type': 'text/html',
          'Referrer-Policy': 'no-referrer',
        },
      });
    },
  });
  const env = {
    ...config.vars,
    TARGET_SESSION_MODE: 'isolated',
    TARGET_DEPLOYMENT_MODE: 'local-isolated',
    PUBLIC_CATALOG_PREVIEW: 'false',
    SESSION_BFF_KEY: 'a'.repeat(64),
    SESSION_API_ORIGIN: 'https://sessions-staging.rwaq.app',
    SESSION_MTLS: { fetch: async () => new Response(null) },
  };
  const req = (ip = '192.0.2.5', path = '/session') =>
    new Request(config.vars.APP_BASE_URL + path, {
      headers: {
        'cf-connecting-ip': ip,
        'x-session-client': 'spoof',
        'x-session-bff': 'spoof',
        authorization: 'Bearer fake',
        'x-forwarded-for': 'spoof',
        referer: 'https://example.invalid/private',
        cookie: 'locale=ar',
      },
    });
  for (const invalid of [
    { SESSION_MTLS: null },
    { TARGET_DEPLOYMENT_MODE: 'hosted-isolated' },
    { TARGET_DEPLOYMENT_MODE: 'public-preview' },
    { TARGET_ONBOARDING_MODE: 'unknown' },
    { TARGET_CUSTOMER_MODE: 'read-only' },
    { SESSION_API_ORIGIN: config.vars.API_ORIGIN },
    { PUBLIC_CATALOG_PREVIEW: 'true' },
    { AUTH0_MODE: 'identity-only' },
  ]) {
    assert.equal(
      (await worker.fetch(req(), { ...env, ...invalid })).status,
      503,
    );
  }
  assert.equal((await worker.fetch(req(''), env)).status, 503);
  assert.equal((await worker.fetch(req(), config.vars)).status, 404);
  for (const path of [
    '/work',
    '/admin',
    '/account',
    '/onboarding',
    '/portal',
    '/support',
    '/auth/login',
  ])
    assert.equal((await worker.fetch(req(undefined, path), env)).status, 404);
  assert.equal(seen.length, 0);
  for (const ip of ['192.0.2.5', '192.0.2.5', '192.0.2.6']) {
    const result = await worker.fetch(req(ip), env);
    assert.equal(result.headers.get('referrer-policy'), 'same-origin');
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control'), /no-store/);
  }
  for (const h of seen) {
    assert.equal(h.get('cookie'), 'locale=ar');
    for (const name of [
      'x-session-bff',
      'authorization',
      'x-forwarded-for',
      'referer',
    ])
      assert.ok(!h.has(name));
    assert.match(h.get('x-session-client')!, /^[0-9a-f]{64}$/);
  }
  assert.equal(
    seen[0].get('x-session-client'),
    seen[1].get('x-session-client'),
  );
  assert.notEqual(
    seen[0].get('x-session-client'),
    seen[2].get('x-session-client'),
  );
  for (const [path, settings] of [
    ['/session/callback', env],
    ['/', config.vars],
  ] as const) {
    const res = await worker.fetch(req(undefined, path), settings);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  }
});
test('workspace preview stays off by default and exposes only the two GET pages locally', async () => {
  const policy = '../staging-policy.mjs';
  const { stagingWorker } = await import(policy);
  const worker = stagingWorker({ fetch: () => new Response('ok') });
  const env = {
    ...config.vars,
    TARGET_DEPLOYMENT_MODE: 'local-isolated',
    TARGET_SESSION_MODE: 'isolated',
    TARGET_ONBOARDING_MODE: 'local',
    PUBLIC_CATALOG_PREVIEW: 'false',
    SESSION_BFF_KEY: 'b'.repeat(64),
    SESSION_API_ORIGIN: 'https://sessions-staging.rwaq.app',
    SESSION_MTLS: { fetch: () => new Response(null) },
  };
  const request = (path: string, method = 'GET') =>
    new Request(config.vars.APP_BASE_URL + path, {
      method,
      headers: { 'cf-connecting-ip': '192.0.2.5' },
    });
  const local = { ...env, TARGET_CUSTOMER_MODE: 'read-only' };
  const active = { ...local, TARGET_CUSTOMER_MUTATIONS: 'local' };
  const pilot = { ...active, TARGET_CUSTOMER_SUBMISSIONS: 'local' };
  const id = 'abcd1234-1234-4123-8123-123456789ab1';
  for (const path of [
    'services',
    'consultations/new',
    'opinions/new',
    'cases/new',
    'calls/new',
    'opinions/' + id + '/edit',
    'opinions/' + id + '/submit',
  ]) {
    const url = '/session/' + path;
    assert.equal((await worker.fetch(request(url), active)).status, 404);
    assert.equal((await worker.fetch(request(url), pilot)).status, 200);
    assert.equal(
      (await worker.fetch(request(url + '?owner=other'), pilot)).status,
      404,
    );
    assert.equal((await worker.fetch(request(url, 'POST'), pilot)).status, 404);
  }
  assert.equal(
    (
      await worker.fetch(request('/session/services'), {
        ...local,
        TARGET_CUSTOMER_SUBMISSIONS: 'local',
      })
    ).status,
    503,
  );
  assert.equal(
    (await worker.fetch(request('/session/change', 'POST'), local)).status,
    404,
  );
  assert.equal(
    (await worker.fetch(request('/session/change', 'POST'), active)).status,
    200,
  );
  assert.equal(
    (await worker.fetch(request('/session/change'), active)).status,
    404,
  );
  assert.equal(
    (await worker.fetch(request('/customer/profile', 'PATCH'), active)).status,
    404,
  );
  assert.equal(
    (
      await worker.fetch(request('/session/change', 'POST'), {
        ...config.vars,
        TARGET_CUSTOMER_MUTATIONS: 'local',
      })
    ).status,
    503,
  );
  for (const path of [
    '/session/billing',
    ...[
      'documents',
      'notifications',
      'billing/invoices',
      'billing/transactions',
      'billing/refunds',
      'billing/disputes',
    ].flatMap((s) => [
      '/session/' + s,
      '/session/' + s + '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ]),
    '/session/tickets/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '/session/dashboard',
    '/session/profile',
    '/session/membership',
    '/session/quotas',
    ...['calls', 'opinions', 'cases', 'consultations'].flatMap((k) => [
      '/session/' + k,
      '/session/' + k + '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ]),
  ]) {
    assert.equal((await worker.fetch(request(path), config.vars)).status, 404);
    assert.equal((await worker.fetch(request(path), env)).status, 404);
    assert.equal((await worker.fetch(request(path), local)).status, 200);
    assert.equal(
      (await worker.fetch(request(path, 'POST'), local)).status,
      404,
    );
  }
  for (const path of [
    '/customer/profile',
    '/session/profile/other',
    '/session/cases/other',
    '/session/quotas/1',
    '/session/tickets/other',
    '/session/documents/delete',
    '/session/billing/methods',
    '/session/billing/invoices/other',
    '/session/notifications/templates',
    '/customer/documents',
    '/customer/calls',
    '/portal',
    '/admin',
    '/work',
    '/support',
  ])
    assert.equal((await worker.fetch(request(path), local)).status, 404);
});
test('public preview uses only the staging domain and Worker', () => {
  assert.equal(config.name, 'target-firm-web-staging');
  assert.equal(config.main, 'worker.staging.mjs');
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, [
    {
      pattern: 'target-firm-staging.rwaq.app',
      custom_domain: true,
      zone_name: 'rwaq.app',
    },
  ]);
  assert.deepEqual(config.services, [
    { binding: 'WORKER_SELF_REFERENCE', service: config.name },
  ]);
  assert.equal(
    config.vars.APP_BASE_URL,
    'https://target-firm-staging.rwaq.app',
  );
  assert.equal(config.vars.API_ORIGIN, 'https://api-staging.rwaq.app');
  assert.equal(config.vars.DISABLE_LOCAL_API_FALLBACK, 'true');
});
test('preview refuses authentication even if credentials are accidentally supplied', () => {
  assert.equal(config.vars.AUTH0_MODE, 'disabled');
  assert.equal(config.vars.MOBILE_VERIFICATION_ENABLED, 'false');
  assert.equal(config.vars.LOGIN_METHODS_ENABLED, 'false');
  assert.equal(
    loginConfig({
      ...config.vars,
      AUTH0_DOMAIN: 'example.invalid',
      AUTH0_CLIENT_ID: 'fixture',
      AUTH0_CLIENT_SECRET: 'fixture',
      AUTH0_SECRET: '1'.repeat(64),
      AUTH0_AUDIENCE: 'urn:target-firm:api',
    }),
    null,
  );
});
