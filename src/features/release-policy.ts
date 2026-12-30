const locked = [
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
];
const supported = [
  'ACCOUNT_REGISTRATION',
  'ACCOUNT_LOGIN',
  'EMAIL_VERIFICATION',
  'ACCOUNT_PROFILE',
  'SESSION_MANAGEMENT',
  'MOBILE_VERIFICATION',
];
const names = new Set([...locked, ...supported].map((key) => 'FEATURE_' + key));

export function releasePolicy(env: Record<string, string | undefined>) {
  const flags = Object.keys(env).filter((k) => k.startsWith('FEATURE_'));
  if ((env.TARGET_RELEASE_PROFILE ?? 'legacy') === 'legacy' && !flags.length)
    return null;
  // This profile can only restrict the isolated simulator. No production activation path.
  if (
    env.TARGET_RELEASE_PROFILE !== 'accounts' ||
    env.TARGET_DEPLOYMENT_MODE !== 'local-isolated' ||
    env.TARGET_SESSION_MODE !== 'isolated' ||
    env.TARGET_CUSTOMER_MODE !== 'read-only' ||
    env.TARGET_ONBOARDING_MODE !== 'local' ||
    (env.TARGET_CUSTOMER_MUTATIONS ?? 'disabled') !== 'disabled' ||
    (env.TARGET_CUSTOMER_SUBMISSIONS ?? 'disabled') !== 'disabled' ||
    flags.some(
      (k) => !names.has(k) || !['true', 'false'].includes(env[k] ?? ''),
    ) ||
    locked.some((k) => env['FEATURE_' + k] === 'true')
  )
    throw new Error('Invalid account release policy');
  const login =
    env.FEATURE_ACCOUNT_LOGIN === 'true' &&
    env.FEATURE_EMAIL_VERIFICATION === 'true';
  return Object.freeze({
    login,
    registration:
      login &&
      env.FEATURE_ACCOUNT_REGISTRATION === 'true' &&
      env.FEATURE_MOBILE_VERIFICATION === 'true',
    profile: login && env.FEATURE_ACCOUNT_PROFILE === 'true',
    devices: login && env.FEATURE_SESSION_MANAGEMENT === 'true',
  });
}

export type ReleasePolicy = NonNullable<ReturnType<typeof releasePolicy>>;
const device =
  /^DELETE \/sessions\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function accountRoute(
  policy: ReleasePolicy,
  method: string,
  uri: string,
  body?: unknown,
) {
  const route = method + ' ' + uri;
  if (route === 'GET /health/ready' || route === 'DELETE /sessions/current')
    return true;
  if (!policy.login) return false;
  switch (route) {
    case 'POST /sessions/start':
      return (
        !body ||
        typeof body !== 'object' ||
        !Object.hasOwn(body, 'enroll') ||
        policy.registration
      );
    case 'POST /sessions/callback':
    case 'GET /sessions/current':
      return true;
    case 'GET /sessions':
    case 'POST /sessions/rotate':
    case 'DELETE /sessions/all':
      return policy.devices;
    case 'GET /customer/dashboard':
    case 'GET /customer/profile':
      return policy.profile;
    case 'GET /onboarding/current':
    case 'DELETE /onboarding/current':
    case 'POST /onboarding/register':
    case 'PATCH /onboarding/profile':
    case 'POST /onboarding/mobile/send':
    case 'POST /onboarding/mobile/verify':
    case 'POST /onboarding/submit':
      return policy.registration;
    default:
      return policy.devices && device.test(route);
  }
}
