import { loginConfig } from '../lib/auth/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { releasePolicy, accountPage } from '../account-policy.mjs';
const local = {
  ...JSON.parse(readFileSync('wrangler.staging.jsonc', 'utf8')).vars,
  TARGET_DEPLOYMENT_MODE: 'local-isolated',
  TARGET_SESSION_MODE: 'isolated',
  TARGET_CUSTOMER_MODE: 'read-only',
  TARGET_ONBOARDING_MODE: 'local',
  TARGET_RELEASE_PROFILE: 'accounts',
  PUBLIC_CATALOG_PREVIEW: 'false',
  SESSION_API_ORIGIN: 'https://sessions-staging.rwaq.app',
  SESSION_BFF_KEY: 'b'.repeat(64),
  SESSION_MTLS: { fetch: () => new Response(null) },
};
const enabled = {
  ...local,
  FEATURE_EMAIL_VERIFICATION: 'true',
  FEATURE_ACCOUNT_LOGIN: 'true',
  FEATURE_ACCOUNT_PROFILE: 'true',
  FEATURE_SESSION_MANAGEMENT: 'true',
};
test('identity-only login stays independent from release profiles and stray flags', () => {
  const baseline = {
    AUTH0_MODE: 'identity-only',
    AUTH0_DOMAIN: 'issuer.invalid',
    APP_BASE_URL: 'https://example.invalid',
    AUTH0_CLIENT_ID: 'fixture',
    AUTH0_CLIENT_SECRET: 'fixture',
    AUTH0_SECRET: 'a'.repeat(64),
  };
  assert.equal(loginConfig(baseline)?.mode, 'identity-only');
  assert.equal(
    loginConfig({ ...baseline, TARGET_RELEASE_PROFILE: 'accounts' }),
    null,
  );
  assert.equal(
    loginConfig({ ...baseline, FEATURE_ACCOUNT_LOGIN: 'true' }),
    null,
  );
  assert.equal(loginConfig({ ...baseline, FEATURE_UNKNOWN: 'false' }), null);
});
test('server flags require verified login and preserve the mobile approval policy', () => {
  assert.equal(releasePolicy({}), null);
  assert.deepEqual(releasePolicy(local), {
    login: false,
    devices: false,
    registration: false,
    profile: false,
  });
  assert.equal(
    releasePolicy({ ...enabled, FEATURE_EMAIL_VERIFICATION: 'false' })?.login,
    false,
  );
  assert.equal(
    releasePolicy({ ...enabled, FEATURE_ACCOUNT_REGISTRATION: 'true' })
      ?.registration,
    false,
  );
  const full = releasePolicy({
    ...enabled,
    FEATURE_ACCOUNT_REGISTRATION: 'true',
    FEATURE_MOBILE_VERIFICATION: 'true',
  })!;
  assert.equal(
    accountPage(full, 'POST', new URL('/session/enroll', local.APP_BASE_URL)),
    true,
  );
  for (const feature of [
    'PASSWORD_RECOVERY',
    'IDENTITY_LINKING',
    'MEMBERSHIP_PURCHASE',
    'PAYMENTS',
    'REFUNDS',
    'CONSULTATIONS',
    'LEGAL_OPINIONS',
    'LITIGATION',
    'CALL_REQUESTS',
    'DOCUMENTS',
    'NOTIFICATIONS',
    'SUPPORT_TICKETS',
    'PROVIDER_WORKSPACE',
    'ADMIN_WORKSPACE',
  ])
    assert.throws(() =>
      releasePolicy({ ...enabled, ['FEATURE_' + feature]: 'true' }),
    );
});
test('Worker denies direct actions, aliases, stale flags and legacy routes before rendering', async () => {
  const path = '../staging-policy.mjs';
  const { stagingWorker } = await import(path);
  const worker = stagingWorker({ fetch: async () => new Response('ok') });
  const request = async (
    path: string,
    method = 'GET',
    env = enabled,
    extra = {},
  ) =>
    (
      await worker.fetch(
        new Request(local.APP_BASE_URL + path, {
          method,
          headers: { 'cf-connecting-ip': '192.0.2.1', ...extra },
        }),
        env,
      )
    ).status;
  for (const path of [
    '/',
    '/help',
    '/contact',
    '/services',
    '/consultations',
    '/legal-opinions',
    '/calls',
    '/litigation',
    '/scales.webp',
    '/cairo-at-dusk.webp',
    '/memberships',
    '/session',
    '/session/dashboard',
    '/session/profile',
  ])
    assert.equal(await request(path), 200, path);
  for (const path of [
    '/admin',
    '/auth/login',
    '/work',
    '/portal',
    '/support',
    '/session/register',
    '/session/profile/',
    '/session/%74ickets',
    '/session/profile?userId=x',
    '/session/tickets',
    '/session/services',
    '/session/documents',
    '/session/unknown',
    '/api/users',
    '/customer/profile',
    '/session/notifications',
  ])
    assert.equal(await request(path), 404, path);
  assert.equal(await request('/session/start', 'POST'), 200);
  assert.equal(await request('/session/change', 'POST'), 404);
  assert.equal(await request('/session/enroll', 'POST'), 404);
  assert.equal(
    await request('/session/profile', 'POST', enabled, {
      'next-action': 'test',
    }),
    404,
  );
  assert.equal(await request('/session/start', 'POST', local), 404);
  assert.equal(await request('/session/current', 'POST', local), 200);
  assert.equal(
    await request('/session', 'GET', {
      ...enabled,
      FEATURE_ACCOUNT_LOGIN: '1',
    }),
    503,
  );
  assert.equal(
    await request('/session', 'GET', {
      ...enabled,
      TARGET_DEPLOYMENT_MODE: 'hosted-isolated',
    }),
    503,
  );
});
