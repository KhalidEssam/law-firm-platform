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

export function releasePolicy(env) {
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

// Paths are deliberately exact. Server actions and business endpoints are not public pages.
export function accountPage(policy, method, url) {
  const path = url.pathname;
  if (method === 'GET') {
    if (
      /^\/($|about$|help$|contact$|blog(\/[a-z0-9-]+)?$|services(\/(consultations|legal-opinions|litigation|calls))?$|memberships(\/[0-9]+)?$|(_next\/static|brand|images|fonts)\/[\w./-]+$|consultations$|legal-opinions$|litigation$|calls$|cairo-at-dusk\.webp$|scales\.webp$|favicon\.ico$)/.test(
        path,
      )
    )
      return true;
    if (!policy.login) return false;
    if (path === '/session/callback') return true;
    if (path === '/session')
      return [...url.searchParams.keys()].every(
        (k) => k === 'error' || k === '_rsc',
      );
    if ([...url.searchParams.keys()].some((k) => k !== '_rsc')) return false;
    if (path === '/session/expired') return true;
    if (policy.profile && /^\/session\/(dashboard|profile)$/.test(path))
      return true;
    return (
      policy.registration &&
      /^\/session\/(register|onboarding(\/(mobile|profile|approval|complete|recovery))?)$/.test(
        path,
      )
    );
  }
  if (method !== 'POST' || url.search) return false;
  if (path === '/session/current') return true;
  if (!policy.login) return false;
  if (path === '/session/start') return true;
  if (
    policy.devices &&
    /^\/session\/(rotate|all|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.test(
      path,
    )
  )
    return true;
  return (
    policy.registration &&
    /^\/session\/(enroll|onboarding-action\/(register|profile|send|verify|submit|cancel))$/.test(
      path,
    )
  );
}
