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
export function authConfig(env: Record<string, string | undefined>) {
  const app = origin(env.APP_BASE_URL),
    api = origin(env.API_ORIGIN);
  const domain = env.AUTH0_DOMAIN?.trim()
    .replace(/^https:\/\//, '')
    .replace(/\/$/, '');
  const clientId = env.AUTH0_CLIENT_ID?.trim(),
    clientSecret = env.AUTH0_CLIENT_SECRET?.trim();
  const audience = env.AUTH0_AUDIENCE?.trim(),
    secret = env.AUTH0_SECRET;
  if (
    !app ||
    !api ||
    app === api ||
    !domain ||
    !/^([a-z0-9-]+\.)+[a-z0-9-]+$/i.test(domain) ||
    !clientId ||
    !clientSecret ||
    !audience ||
    !secret ||
    !/^[a-f0-9]{64}$/i.test(secret)
  )
    return null;
  if (app.startsWith('https:') && !api.startsWith('https:')) return null;
  return { app, api, domain, clientId, clientSecret, audience, secret };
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
