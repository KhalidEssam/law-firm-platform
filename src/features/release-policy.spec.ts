import { releasePolicy, accountRoute } from './release-policy';
import { FeatureGuard } from './feature.module';
import { NotFoundException } from '@nestjs/common';
const env = {
  TARGET_RELEASE_PROFILE: 'accounts',
  TARGET_DEPLOYMENT_MODE: 'local-isolated',
  TARGET_SESSION_MODE: 'isolated',
  TARGET_CUSTOMER_MODE: 'read-only',
  TARGET_ONBOARDING_MODE: 'local',
};
const active = {
  ...env,
  FEATURE_ACCOUNT_LOGIN: 'true',
  FEATURE_EMAIL_VERIFICATION: 'true',
  FEATURE_ACCOUNT_PROFILE: 'true',
  FEATURE_SESSION_MANAGEMENT: 'true',
};
const allow = releasePolicy(active)!;
describe('PROD-02 account launch boundary', () => {
  it('keeps existing pilots independent and fails closed without account switches', () => {
    expect(releasePolicy({})).toBeNull();
    const disabled = releasePolicy(env)!;
    expect(disabled).toEqual({
      login: false,
      registration: false,
      profile: false,
      devices: false,
    });
    expect(accountRoute(disabled, 'POST', '/sessions/start')).toBe(false);
    expect(accountRoute(disabled, 'DELETE', '/sessions/current')).toBe(true);
    expect(
      releasePolicy({ ...active, FEATURE_EMAIL_VERIFICATION: 'false' }),
    ).toEqual(disabled);
  });
  it.each([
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
  ])('locks unreleased %s even if configured true', (feature) => {
    expect(() =>
      releasePolicy({ ...active, ['FEATURE_' + feature]: 'true' }),
    ).toThrow();
  });
  it.each([
    { FEATURE_ACCOUNT_LOGIN: 'yes' },
    { FEATURE_UNKNOWN: 'false' },
    { TARGET_CUSTOMER_SUBMISSIONS: 'local' },
    { TARGET_CUSTOMER_MUTATIONS: 'local' },
    { TARGET_RELEASE_PROFILE: 'typo' },
    { TARGET_RELEASE_PROFILE: 'legacy' },
    { TARGET_DEPLOYMENT_MODE: 'hosted-isolated' },
  ])('rejects inconsistent settings %p', (extra) =>
    expect(() => releasePolicy({ ...active, ...extra })).toThrow(),
  );
  it('gates nested enrollment, verification, devices and profile separately', () => {
    const requested = { ...active, FEATURE_ACCOUNT_REGISTRATION: 'true' };
    for (const policy of [allow, releasePolicy(requested)!]) {
      expect(accountRoute(policy, 'POST', '/sessions/start', {})).toBe(true);
      expect(
        accountRoute(policy, 'POST', '/sessions/start', { enroll: true }),
      ).toBe(false);
      expect(accountRoute(policy, 'POST', '/onboarding/register')).toBe(false);
    }
    const registration = releasePolicy({
      ...requested,
      FEATURE_MOBILE_VERIFICATION: 'true',
    })!;
    expect(
      accountRoute(registration, 'POST', '/sessions/start', { enroll: true }),
    ).toBe(true);
    expect(
      accountRoute(registration, 'POST', '/onboarding/mobile/verify'),
    ).toBe(true);
    expect(accountRoute(allow, 'GET', '/customer/profile')).toBe(true);
    expect(accountRoute(allow, 'GET', '/sessions')).toBe(true);
    const loginOnly = releasePolicy({
      ...active,
      FEATURE_ACCOUNT_PROFILE: 'false',
      FEATURE_SESSION_MANAGEMENT: 'false',
    })!;
    expect(accountRoute(loginOnly, 'GET', '/customer/profile')).toBe(false);
    expect(accountRoute(loginOnly, 'POST', '/sessions/rotate')).toBe(false);
  });
  it.each([
    '/users/me',
    '/customer/profile?owner=x',
    '/customer/profile/',
    '/customer/changes/start',
    '/sessions/current/tickets',
    '/customer/billing',
    '/customer/documents',
    '/customer/submissions/eligibility',
    '/admin',
    '/unknown',
  ])('hides %s regardless of role', (originalUrl) => {
    const guard = new FeatureGuard({ accounts: allow });
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE', 'HEAD'])
      expect(() =>
        guard.canActivate({
          switchToHttp: () => ({
            getRequest: () => ({
              originalUrl,
              method,
              user: { roles: ['admin'] },
            }),
          }),
        } as never),
      ).toThrow(NotFoundException);
  });
});
