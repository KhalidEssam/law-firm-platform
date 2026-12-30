import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { inspect, manifests } from './inventory.mjs';

const web = process.argv[2];
if (!web) throw new Error('Expected the path to the phase-7ab web directory');
const { releasePolicy: frontend, accountPage } = await import(
  pathToFileURL(resolve(web, 'account-policy.mjs')).href
);
const require = createRequire(import.meta.url);
require('ts-node/register/transpile-only');
const {
  releasePolicy: backend,
  accountRoute,
} = require('../../src/features/release-policy.ts');
const [production, preview] = manifests(web);
test('production and preview remain separate, with no account release switches', () => {
  assert.deepEqual(inspect(production, preview), []);
  for (const change of [
    (p, s) => {
      p.routes = s.routes;
    },
    (p, s) => {
      s.services = p.services;
    },
    (p) => {
      delete p.durable_objects;
    },
    (p) => {
      p.vars.FEATURE_ACCOUNT_LOGIN = 'true';
    },
    (p, s) => {
      s.vars.AUTH0_MODE = 'identity-only';
    },
    (p, s) => {
      s.mtls_certificates = [{}];
    },
    (p, s) => {
      s.vars.API_ORIGIN = 'https://api.target-firm.rwaq.app';
    },
  ]) {
    const copy = structuredClone([production, preview]);
    change(...copy);
    assert.ok(inspect(...copy).length);
  }
});
const base = {
  TARGET_RELEASE_PROFILE: 'accounts',
  TARGET_DEPLOYMENT_MODE: 'local-isolated',
  TARGET_SESSION_MODE: 'isolated',
  TARGET_CUSTOMER_MODE: 'read-only',
  TARGET_ONBOARDING_MODE: 'local',
};
const switches = [
  'ACCOUNT_REGISTRATION',
  'ACCOUNT_LOGIN',
  'EMAIL_VERIFICATION',
  'ACCOUNT_PROFILE',
  'SESSION_MANAGEMENT',
  'MOBILE_VERIFICATION',
];
test('both servers agree on all 64 switch combinations, including dependencies', () => {
  const overlay = readFileSync(
    new URL('../staging/sessions/compose.accounts.yaml', import.meta.url),
    'utf8',
  );
  assert.deepEqual(
    Array.from(overlay.matchAll(/^  FEATURE_(\w+):/gm), (m) => m[1]).sort(),
    [...switches].sort(),
  );
  for (let mask = 0; mask < 64; mask++) {
    const values = switches.map((_, i) => Boolean(mask & (1 << i)));
    const env = {
      ...base,
      ...Object.fromEntries(
        switches.map((name, i) => ['FEATURE_' + name, String(values[i])]),
      ),
    };
    const [register, signIn, email, profile, devices, mobile] = values;
    const login = signIn && email;
    for (const policy of [frontend, backend])
      assert.deepEqual(policy(env), {
        login,
        registration: login && register && mobile,
        profile: login && profile,
        devices: login && devices,
      });
    const ui = frontend(env),
      api = backend(env);
    for (const [path, method, uri, allowed] of [
      ['start', 'POST', '/sessions/start', login],
      ['current', 'DELETE', '/sessions/current', true],
      ['enroll', 'POST', '/sessions/start', login && register && mobile],
      [
        'onboarding-action/register',
        'POST',
        '/onboarding/register',
        login && register && mobile,
      ],
      [
        'onboarding-action/verify',
        'POST',
        '/onboarding/mobile/verify',
        login && register && mobile,
      ],
      ['rotate', 'POST', '/sessions/rotate', login && devices],
      ['all', 'DELETE', '/sessions/all', login && devices],
      ['dashboard', 'GET', '/customer/dashboard', login && profile],
      ['profile', 'GET', '/customer/profile', login && profile],
      ['tickets', 'GET', '/customer/tickets', false],
      ['documents', 'GET', '/customer/documents', false],
      ['billing', 'GET', '/customer/invoices', false],
      ['change', 'POST', '/customer/changes/start', false],
    ]) {
      const url = new URL('/session/' + path, 'https://example.invalid');
      assert.equal(
        accountPage(ui, method === 'GET' ? 'GET' : 'POST', url),
        allowed,
        path,
      );
      assert.equal(
        accountRoute(
          api,
          method,
          uri,
          path === 'enroll' ? { enroll: true } : undefined,
        ),
        allowed,
        uri,
      );
    }
  }
});
test('both policies reject unreleased switches, invalid values and hosted activation', () => {
  for (const policy of [frontend, backend]) {
    assert.equal(policy({}), null);
    for (const name of [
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
      'UNKNOWN',
    ]) {
      assert.throws(() => policy({ ...base, ['FEATURE_' + name]: 'true' }));
    }
    for (const env of [
      { ...base, FEATURE_ACCOUNT_LOGIN: '1' },
      { FEATURE_ACCOUNT_LOGIN: 'true' },
      { ...base, TARGET_DEPLOYMENT_MODE: 'production' },
      { ...base, TARGET_CUSTOMER_MUTATIONS: 'local' },
    ])
      assert.throws(() => policy(env));
  }
});
