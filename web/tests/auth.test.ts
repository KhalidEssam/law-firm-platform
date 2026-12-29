import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authConfig,
  loginConfig,
  hasUserRole,
  onboardingPath,
} from '../lib/auth/config';
import { changes, phoneNumber, otpCode } from '../lib/auth/contracts';
import { accountApi } from '../lib/auth/account';

const env = {
  APP_BASE_URL: 'http://127.0.0.1:3011',
  API_ORIGIN: 'http://localhost:3000',
  AUTH0_DOMAIN: 'https://issuer.invalid/',
  AUTH0_AUDIENCE: 'api',
  AUTH0_CLIENT_ID: 'web',
  AUTH0_CLIENT_SECRET: 'fixture',
  AUTH0_SECRET: 'a'.repeat(64),
};
const user = {
  id: 'test-user',
  username: 'test',
  email: 'test@example.invalid',
  emailVerified: true,
  mobileVerified: false,
};
test('configuration is all-or-nothing and bound to explicit origins', () => {
  assert.equal(authConfig(env)?.domain, 'issuer.invalid');
  for (const key of Object.keys(env))
    assert.equal(authConfig({ ...env, [key]: '' }), null);
  for (const api of [
    env.APP_BASE_URL,
    'https://example.org/api',
    'http://example.org',
    'https://u@api.invalid',
    'https://api.invalid?user=1',
  ]) {
    assert.equal(authConfig({ ...env, API_ORIGIN: api }), null);
  }
  assert.equal(
    authConfig({ ...env, APP_BASE_URL: 'https://web.invalid' }),
    null,
  );
  assert.equal(authConfig({ ...env, AUTH0_SECRET: 'abc' }), null);
});
test('only known services and the exact user role qualify', () => {
  assert.equal(onboardingPath('calls'), '/onboarding?service=calls');
  for (const arg of [
    '//outside.invalid',
    'calls&returnTo=x',
    null,
    ['calls'],
    '../admin',
  ])
    assert.equal(onboardingPath(arg), '/onboarding');
  assert.equal(hasUserRole(['user', 'partner']), true);
  for (const roles of [
    ['partner'],
    ['admin'],
    ['system admin'],
    ['subscriber'],
    'user',
    ['user', false],
  ])
    assert.equal(hasUserRole(roles), false);
});
test('refuses identity, verification, role and malformed profile fields', () => {
  for (const change of [
    {},
    { id: 'other' },
    { email: 'other' },
    { auth0Id: 'other' },
    { mobileVerified: true },
    { roles: ['user'] },
    { profileStatus: 'active' },
    { gender: 'invalid' },
    { ageGroup: 'under_18' },
    { employmentSector: 'other' },
    { photo: 'javascript:void(0)' },
    { photo: 'https://user@host.test' },
    { photo: 'bad' },
    { city: 'X' },
    { profession: 'X' },
    { biography: 'too short' },
    { fullName: 'a'.repeat(101) },
  ]) {
    assert.equal(changes.safeParse(change).success, false);
  }
  assert.deepEqual(changes.parse({ city: ' City ', gender: 'other' }), {
    city: 'City',
    gender: 'other',
  });
});
test('international mobile and six-digit OTP formats stay explicit', () => {
  assert.equal(phoneNumber.parse('+1 202 555 0110'), '+12025550110');
  for (const phone of [
    '1234567890',
    '+01234567890',
    '+1234',
    '+1234567890123456',
  ])
    assert.equal(phoneNumber.safeParse(phone).success, false);
  assert.equal(otpCode.parse('012345'), '012345');
  for (const code of ['123', '0000000', 'aaaaaa'])
    assert.equal(otpCode.safeParse(code).success, false);
});
test('account client only sends narrow bearer requests and projects expected envelopes', async () => {
  const calls: unknown[] = [];
  const api = accountApi(env.API_ORIGIN, 'fixture', async (url, init) => {
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.redirect, 'error');
    assert.equal(
      new Headers(init?.headers).get('authorization'),
      'Bearer fixture',
    );
    assert.equal(new Headers(init?.headers).has('cookie'), false);
    calls.push([
      String(url).replace(env.API_ORIGIN, ''),
      init?.method,
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return Response.json({
      user: { ...user, mobileVerified: calls.length === 4, auth0Id: 'hidden' },
      success: true,
      expiresAt: new Date(Date.now() + 180000).toISOString(),
    });
  });
  assert.deepEqual(await api.me(), { ok: true, data: user });
  assert.equal((await api.update({ fullName: 'Test' })).ok, true);
  const phone = '+12025550110';
  assert.equal((await api.sendCode(phone)).ok, true);
  assert.equal((await api.verify(phone, '012345')).ok, true);
  assert.deepEqual(calls, [
    ['/users/me', 'GET', null],
    ['/users/me', 'PATCH', { fullName: 'Test' }],
    ['/users/me/send-mobile-otp', 'POST', { phoneNumber: phone }],
    [
      '/users/me/verify-mobile-otp',
      'POST',
      { phoneNumber: phone, otpCode: '012345' },
    ],
  ]);
});
test('never accepts ambiguous verification or leaks upstream errors', async () => {
  for (const status of [400, 401, 403, 404, 409, 429, 503]) {
    const api = accountApi(env.API_ORIGIN, 'fixture', async () =>
      Response.json({ message: 'private' }, { status }),
    );
    assert.deepEqual(await api.me(), { ok: false, status });
  }
  const api = accountApi(env.API_ORIGIN, 'fixture', async () =>
    Response.json({ user, success: true }),
  );
  assert.deepEqual(await api.verify('+12025550110', '123456'), {
    ok: false,
    status: 502,
  });
  assert.deepEqual(await api.sendCode('+12025550110'), {
    ok: false,
    status: 502,
  });
});
test('identity-only sign-in is opt-in and never enables an API client', () => {
  const settings = { ...env, AUTH0_MODE: 'identity-only' };
  assert.equal(authConfig(settings), null);
  assert.equal(
    loginConfig({ ...settings, API_ORIGIN: '', AUTH0_AUDIENCE: '' })?.mode,
    'identity-only',
  );
  assert.equal(loginConfig({ ...settings, AUTH0_MODE: 'unknown' }), null);
  assert.equal(loginConfig({ ...settings, AUTH0_CLIENT_SECRET: '' }), null);
});
