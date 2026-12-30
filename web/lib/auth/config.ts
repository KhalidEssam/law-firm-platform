import { findService } from '../content';

export function origin(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      return null;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return url.protocol === 'https:' || (loopback && url.protocol === 'http:')
      ? url.origin
      : null;
  } catch {
    return null;
  }
}
export function loginConfig(env: Record<string, string | undefined>) {
  // An isolated or unrecognized session configuration must never activate the SDK.
  if (
    (env.TARGET_RELEASE_PROFILE ?? 'legacy') !== 'legacy' ||
    Object.keys(env).some((k) => k.startsWith('FEATURE_')) ||
    (env.TARGET_DEPLOYMENT_MODE ?? 'disabled') !== 'disabled' ||
    (env.TARGET_ONBOARDING_MODE ?? 'disabled') !== 'disabled'
  )
    return null;
  if (env.TARGET_SESSION_MODE && env.TARGET_SESSION_MODE !== 'disabled')
    return null;
  const app = origin(env.APP_BASE_URL);
  const domain = env.AUTH0_DOMAIN?.trim()
    .replace(/^https:\/\//, '')
    .replace(/\/$/, '');
  const clientId = env.AUTH0_CLIENT_ID?.trim(),
    clientSecret = env.AUTH0_CLIENT_SECRET?.trim();
  const audience = env.AUTH0_AUDIENCE?.trim(),
    secret = env.AUTH0_SECRET;
  if (
    !app ||
    !domain ||
    !/^([a-z0-9-]+\.)+[a-z0-9-]+$/i.test(domain) ||
    !clientId ||
    !clientSecret ||
    !secret ||
    !/^[a-f0-9]{64}$/i.test(secret)
  )
    return null;
  const credentials = { app, domain, clientId, clientSecret, secret };
  if (env.AUTH0_MODE === 'identity-only') {
    return { ...credentials, mode: 'identity-only' as const };
  }
  const api = origin(env.API_ORIGIN);
  if (
    env.AUTH0_MODE ||
    !api ||
    api === app ||
    !audience ||
    (app.startsWith('https:') && !api.startsWith('https:'))
  )
    return null;
  return { ...credentials, mode: 'api' as const, api, audience };
}
export function authConfig(env: Record<string, string | undefined>) {
  const settings = loginConfig(env);
  return settings?.mode === 'api' ? settings : null;
}
export function onboardingPath(service: unknown) {
  const item = findService(service);
  return '/onboarding' + (item ? '?service=' + item.slug : '');
}
export function hasUserRole(roles: unknown) {
  return (
    Array.isArray(roles) &&
    roles.every((role) => typeof role === 'string') &&
    roles.includes('user')
  );
}
