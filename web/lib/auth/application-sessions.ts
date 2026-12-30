import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

const web = 'https://target-firm-staging.rwaq.app';
const api = 'https://api-staging.rwaq.app';
const issuer = 'https://target-firm-staging.eu.auth0.com';
export const sessionName = '__Host-tf-app';
const transaction = '__Host-tf-login';
const cookie = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;
const noStore = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};
const opaque = z.string().regex(/^tf1_[A-Za-z0-9_-]{43}$/);
const binding = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const device = z
  .object({
    id: z.string().uuid(),
    createdAt: z.string().datetime(),
    lastActivityAt: z.string().datetime(),
    absoluteExpiresAt: z.string().datetime(),
    current: z.boolean(),
  })
  .strict();

export function sessionSettings(
  env: Record<string, string | undefined>,
  host: string | null,
) {
  const key = env.SESSION_BFF_KEY;
  if (
    env.TARGET_SESSION_MODE !== 'isolated' ||
    env.AUTH0_MODE !== 'disabled' ||
    env.PUBLIC_CATALOG_PREVIEW !== 'false' ||
    env.APP_BASE_URL !== web ||
    env.API_ORIGIN !== api ||
    host !== new URL(web).host ||
    !key ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(key)
  )
    return null;
  return { key };
}

type Settings = { key: string };
function call(
  settings: Settings,
  method: string,
  path: string,
  token?: string,
  body?: object,
) {
  return fetch(api + '/sessions' + path, {
    method,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'x-session-bff': settings.key,
      ...(token ? { Authorization: 'Bearer ' + opaque.parse(token) } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
export async function devices(settings: Settings, token: string) {
  if (!opaque.safeParse(token).success) return null;
  const res = await call(settings, 'GET', '', token);
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error('Session list unavailable');
  return z
    .array(device)
    .max(5)
    .parse(await res.json());
}
function redirect(path = '/session') {
  return NextResponse.redirect(new URL(path, web), {
    status: 303,
    headers: noStore,
  });
}
export async function sessionAction(request: NextRequest, action: string) {
  const cfg = sessionSettings(process.env, request.headers.get('host'));
  if (!cfg || request.nextUrl.origin !== web)
    return new NextResponse(null, { status: 404, headers: noStore });
  const callback = action === 'callback';
  if (
    callback
      ? request.method !== 'GET'
      : request.method !== 'POST' ||
        request.headers.get('origin') !== web ||
        (request.headers.has('sec-fetch-site') &&
          request.headers.get('sec-fetch-site') !== 'same-origin')
  )
    return new NextResponse(null, { status: 403, headers: noStore });
  const fail = () => {
    const response = redirect('/session?error=retry');
    if (callback)
      response.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
    return response;
  };
  try {
    if (action === 'start') {
      const r = await call(cfg, 'POST', '/start');
      if (!r.ok) return fail();
      const value = z
        .object({ location: z.string(), browser: binding })
        .parse(await r.json());
      const url = new URL(value.location);
      if (
        url.origin !== issuer ||
        url.pathname !== '/authorize' ||
        url.username ||
        url.password ||
        url.searchParams.get('redirect_uri') !== web + '/session/callback'
      )
        return fail();
      const res = redirect(url.href);
      res.cookies.set(transaction, value.browser, { ...cookie, maxAge: 300 });
      return res;
    }
    const token = request.cookies.get(sessionName)?.value;
    if (callback || action === 'rotate') {
      let response: Response;
      if (callback) {
        const params = request.nextUrl.searchParams;
        const browser = request.cookies.get(transaction)?.value;
        if (
          params.has('error') ||
          params.getAll('code').length !== 1 ||
          params.getAll('state').length !== 1 ||
          !binding.safeParse(browser).success ||
          !binding.safeParse(params.get('state')).success
        )
          return fail();
        response = await call(cfg, 'POST', '/callback', undefined, {
          browser,
          state: params.get('state'),
          code: params.get('code'),
        });
      } else {
        if (!token) return fail();
        response = await call(cfg, 'POST', '/rotate', token);
      }
      if (!response.ok) return fail();
      const result = z
        .object({ token: opaque, expiresAt: z.string().datetime() })
        .parse(await response.json());
      const res = redirect();
      if (callback) res.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
      res.cookies.set(sessionName, result.token, {
        ...cookie,
        expires: new Date(result.expiresAt),
      });
      return res;
    }
    if (
      !['current', 'all'].includes(action) &&
      !z.string().uuid().safeParse(action).success
    )
      return new NextResponse(null, { status: 404, headers: noStore });
    if (!token) return fail();
    const response = await call(cfg, 'DELETE', '/' + action, token);
    if (
      !response.ok &&
      !(action === 'current' && [401, 403].includes(response.status))
    )
      return fail();
    const res = redirect();
    if (action === 'current' || action === 'all') {
      res.cookies.set(sessionName, '', { ...cookie, maxAge: 0 });
      res.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
    }
    return res;
  } catch {
    return fail();
  }
}
