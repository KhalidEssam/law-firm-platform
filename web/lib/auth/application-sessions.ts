import {
  releasePolicy,
  accountPage,
  type Accounts,
} from '../../account-policy.mjs';
import { NextResponse, type NextRequest } from 'next/server';
import {
  areas,
  detail,
  history,
  membership,
  quotas,
  recordId,
  type Section,
} from './customer-services';
import { z } from 'zod';
import {
  oneRecord,
  recordList,
  recordSections,
  type RecordSection,
} from './customer-records';
import { getCloudflareContext } from '@opennextjs/cloudflare';

if (typeof window !== 'undefined')
  throw new Error('Server session transport only');

const web = 'https://target-firm-staging.rwaq.app';
const api = 'https://api-staging.rwaq.app';
const gateway = 'https://sessions-staging.rwaq.app';
const issuer = 'https://target-firm-staging.eu.auth0.com';
export const sessionName = '__Host-tf-app';
const transaction = '__Host-tf-login';
export const enrollmentName = '__Host-tf-enroll';
export const browserName = '__Host-tf-enroll-browser';
export const enrollmentToken = z.string().regex(/^ob1_[A-Za-z0-9_-]{43}$/);
export const cookie = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;
export const noStore = {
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
  client?: string | null,
) {
  const key = env.SESSION_BFF_KEY;
  const submissions = env.TARGET_CUSTOMER_SUBMISSIONS ?? 'disabled';
  const mutations = env.TARGET_CUSTOMER_MUTATIONS ?? 'disabled';
  const workspace = env.TARGET_CUSTOMER_MODE ?? 'disabled';
  if (
    !['disabled', 'local'].includes(submissions) ||
    (submissions === 'local' && mutations !== 'local') ||
    !['disabled', 'local'].includes(mutations) ||
    (mutations === 'local' && workspace !== 'read-only') ||
    !['disabled', 'read-only'].includes(workspace) ||
    (workspace === 'read-only' && env.TARGET_ONBOARDING_MODE !== 'local') ||
    env.TARGET_DEPLOYMENT_MODE !== 'local-isolated' ||
    !['disabled', 'local'].includes(env.TARGET_ONBOARDING_MODE ?? 'disabled') ||
    env.TARGET_SESSION_MODE !== 'isolated' ||
    env.AUTH0_MODE !== 'disabled' ||
    env.PUBLIC_CATALOG_PREVIEW !== 'false' ||
    env.APP_BASE_URL !== web ||
    env.API_ORIGIN !== api ||
    env.SESSION_API_ORIGIN !== gateway ||
    !client ||
    !/^[a-f0-9]{64}$/.test(client) ||
    host !== new URL(web).host ||
    !key ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(key)
  )
    return null;
  try {
    const { SESSION_MTLS: binding } = getCloudflareContext().env as {
      SESSION_MTLS?: Binding;
    };
    if (typeof binding?.fetch !== 'function') return null;
    return {
      accounts: releasePolicy(env),
      key,
      client,
      binding,
      submissions: submissions === 'local',
      mutations: mutations === 'local',
      workspace: workspace === 'read-only',
    };
  } catch {
    // No Worker context (including plain Next.js). Never downgrade to public fetch.
    return null;
  }
}

type Binding = { fetch: (url: string, init: RequestInit) => Promise<Response> };
export type Settings = {
  accounts?: Accounts | null;
  submissions?: boolean;
  mutations?: boolean;
  key: string;
  client: string;
  binding: Binding;
  workspace?: boolean;
};
function call(
  settings: Settings,
  method: string,
  path: string,
  token?: string,
  body?: object,
) {
  const customer = path.startsWith('/customer/');
  if (customer && (!settings.workspace || method !== 'GET'))
    throw new Error('Customer workspace disabled');
  return settings.binding.fetch(
    gateway + (customer ? '' : '/sessions') + path,
    {
      method,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        'x-session-bff': settings.key,
        'x-session-client': settings.client,
        ...(token ? { Authorization: 'Bearer ' + opaque.parse(token) } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
}
const grants = z.array(z.string().min(1).max(128)).max(200);
const summary = z
  .object({
    status: z.literal('active'),
    roles: grants.min(1),
    permissions: grants,
    capabilities: z
      .object({
        ownTickets: z.boolean(),
        customer: z
          .object({
            dashboard: z.boolean(),
            profile: z.boolean(),
            editProfile: z.boolean(),
            markNotifications: z.boolean().optional(),
            createTicket: z.boolean().optional(),
            updateTicket: z.boolean().optional(),
            documents: z.boolean().optional(),
            billing: z.boolean().optional(),
            notifications: z.boolean().optional(),
            tickets: z.boolean().optional(),
            membership: z.boolean().optional(),
            quotas: z.boolean().optional(),
            consultations: z.boolean().optional(),
            opinions: z.boolean().optional(),
            calls: z.boolean().optional(),
            cases: z.boolean().optional(),
          })
          .strict()
          .optional(),
        account: z.literal(false),
        portal: z.literal(false),
        work: z.literal(false),
        admin: z.literal(false),
      })
      .strict(),
  })
  .strict()
  .transform((value) => value.capabilities);
const ticket = z
  .object({
    ticketNumber: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
    createdAt: z.string().datetime(),
  })
  .strict();

export function sessionFailure(status: number) {
  switch (status) {
    case 401:
      return 'expired';
    case 403:
      return 'denied';
    case 404:
      return 'missing';
    case 409:
      return 'refresh';
    case 429:
      return 'limited';
    default:
      return 'unavailable';
  }
}
type Failure = ReturnType<typeof sessionFailure>;
async function read<T>(
  settings: Settings,
  token: string,
  path: '' | '/current' | '/current/tickets' | `/customer/${string}`,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  if (!opaque.safeParse(token).success) return { ok: false, error: 'expired' };
  try {
    const res = await call(settings, 'GET', path, token);
    if (res.status !== 200)
      return { ok: false, error: sessionFailure(res.status) };
    return { ok: true, data: schema.parse(await res.json()) };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
import { eligibility } from './legal';
export function submissionAccess(settings: Settings, token: string) {
  if (!settings.submissions) throw new Error('Unavailable');
  return read(
    settings,
    token,
    '/customer/submissions/eligibility',
    eligibility,
  );
}
export const currentSession = (settings: Settings, token: string) =>
  read(settings, token, '/current', summary);
export const devices = (settings: Settings, token: string) =>
  read(settings, token, '', z.array(device).max(5));
export const ownTickets = (settings: Settings, token: string) =>
  read(settings, token, '/current/tickets', z.array(ticket).max(10));
const verification = {
  fullName: z.string().max(120).nullable(),
  emailVerified: z.boolean(),
  mobileVerified: z.boolean(),
};
export const customerDashboard = (settings: Settings, token: string) =>
  read(
    settings,
    token,
    '/customer/dashboard',
    z
      .object({ ...verification, activeSessions: z.number().int().positive() })
      .strict(),
  );
export const customerProfile = (settings: Settings, token: string) =>
  read(
    settings,
    token,
    '/customer/profile',
    z
      .object({
        ...verification,
        version: z
          .string()
          .regex(/^\d{1,17}$/)
          .optional(),
        city: z.string().max(80).nullable(),
        profession: z.string().max(80).nullable(),
      })
      .strict(),
  );
export function recordRead(
  settings: Settings,
  token: string,
  section: RecordSection,
  page = 1,
  id?: string,
) {
  if (
    !settings.workspace ||
    !recordSections.includes(section) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 9999 ||
    (id !== undefined && (!recordId.test(id) || page !== 1))
  )
    return { ok: false, error: 'missing' } as const;
  return id
    ? read(
        settings,
        token,
        `/customer/${section}/${id}`,
        oneRecord(section, id),
      )
    : read(
        settings,
        token,
        `/customer/${section}${page === 1 ? '' : '?page=' + page}`,
        recordList(section, page),
      );
}
export function serviceRead(
  settings: Settings,
  token: string,
  section: Section,
  page = 1,
  id?: string,
) {
  if (
    !settings.workspace ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 9999 ||
    (id !== undefined && (!recordId.test(id) || page !== 1))
  )
    return { ok: false, error: 'missing' } as const;
  if (section === 'membership' || section === 'quotas') {
    if (page !== 1 || id !== undefined)
      return { ok: false, error: 'missing' } as const;
    return section === 'membership'
      ? read(settings, token, '/customer/membership', membership)
      : read(settings, token, '/customer/quotas', quotas);
  }
  if (!areas.includes(section)) return { ok: false, error: 'missing' } as const;
  return id
    ? read(
        settings,
        token,
        `/customer/${section}/${id}`,
        detail.refine((item) => item.id === id),
      )
    : read(
        settings,
        token,
        `/customer/${section}${page === 1 ? '' : '?page=' + page}`,
        history.refine((list) => list.page === page),
      );
}
export function redirect(path = '/session') {
  return NextResponse.redirect(new URL(path, web), {
    status: 303,
    headers: noStore,
  });
}
export async function sessionAction(request: NextRequest, action: string) {
  const cfg = sessionSettings(
    process.env,
    request.headers.get('host'),
    request.headers.get('x-session-client'),
  );
  if (!cfg || request.nextUrl.origin !== web)
    return new NextResponse(null, { status: 404, headers: noStore });
  if (
    cfg.accounts &&
    (!accountPage(cfg.accounts, request.method, request.nextUrl) ||
      request.nextUrl.pathname !== '/session/' + action)
  )
    return new NextResponse(null, { status: 404, headers: noStore });
  const callback = action === 'callback';
  const token = request.cookies.get(sessionName)?.value;
  const local = process.env.TARGET_ONBOARDING_MODE === 'local';
  if (action === 'enroll' && (!local || token))
    return new NextResponse(null, { status: 404, headers: noStore });
  // Only remove a stale browser cookie after checking the current credential again.
  // A different tab may have replaced it since the page received a 401.
  if (action === 'expired' && request.method === 'GET') {
    if (!token) return redirect('/session');
    const state = await currentSession(cfg, token);
    if (state.ok || state.error !== 'expired')
      return redirect(cfg.accounts ? '/session' : '/sign-in');
    const res = redirect('/session?error=expired');
    res.cookies.set(sessionName, '', { ...cookie, maxAge: 0 });
    return res;
  }
  if (
    callback
      ? request.method !== 'GET'
      : request.method !== 'POST' ||
        request.headers.get('origin') !== web ||
        (request.headers.has('sec-fetch-site') &&
          request.headers.get('sec-fetch-site') !== 'same-origin')
  )
    return new NextResponse(null, { status: 403, headers: noStore });
  const rotating = action === 'rotate';
  if (rotating && request.headers.get('x-session-control') !== 'rotate')
    return new NextResponse(null, { status: 403, headers: noStore });
  const pausedLogout = action === 'current' && cfg.accounts?.login === false;
  const fail = (status?: number) => {
    const authenticated =
      !callback && action !== 'start' && action !== 'enroll';
    const error =
      !status || (!authenticated && status === 401)
        ? 'retry'
        : sessionFailure(status);
    const response = rotating
      ? NextResponse.json({ error }, { status: 400, headers: noStore })
      : redirect(pausedLogout ? '/' : '/session?error=' + error);
    if (authenticated && status === 401)
      response.cookies.set(sessionName, '', { ...cookie, maxAge: 0 });
    if (callback)
      response.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
    return response;
  };
  try {
    if (action === 'start' || action === 'enroll') {
      const r = await call(
        cfg,
        'POST',
        '/start',
        undefined,
        action === 'enroll' ? { enroll: true } : undefined,
      );
      if (!r.ok) return fail(r.status);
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
    if (callback || rotating) {
      let response: Response;
      if (callback) {
        const params = request.nextUrl.searchParams;
        const browser = request.cookies.get(transaction)?.value;
        if (
          params.has('error') ||
          params.getAll('code').length !== 1 ||
          !params.get('code') ||
          params.get('code')!.length > 4096 ||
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
        if (!token || !opaque.safeParse(token).success) return fail(401);
        response = await call(cfg, 'POST', '/rotate', token);
      }
      if (!response.ok) return fail(response.status);
      const payload: unknown = await response.json();
      if (local && callback && !token) {
        const enrollment = z
          .object({
            onboardingToken: enrollmentToken,
            expiresAt: z.string().datetime(),
          })
          .strict()
          .safeParse(payload);
        if (enrollment.success) {
          const expires = new Date(enrollment.data.expiresAt);
          if (
            expires.getTime() <= Date.now() ||
            expires.getTime() > Date.now() + 600000
          )
            return fail(503);
          const res = redirect('/session/onboarding');
          res.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
          res.cookies.set(enrollmentName, enrollment.data.onboardingToken, {
            ...cookie,
            expires,
          });
          res.cookies.set(
            browserName,
            binding.parse(request.cookies.get(transaction)?.value),
            { ...cookie, expires },
          );
          return res;
        }
      }
      const result = z
        .object({ token: opaque, expiresAt: z.string().datetime() })
        .strict()
        .parse(payload);
      if (Date.parse(result.expiresAt) <= Date.now()) return fail(503);
      const res = rotating
        ? new NextResponse(null, { status: 204, headers: noStore })
        : redirect();
      if (callback) res.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
      if (callback && local) {
        res.cookies.set(enrollmentName, '', { ...cookie, maxAge: 0 });
        res.cookies.set(browserName, '', { ...cookie, maxAge: 0 });
      }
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
    if (!token || !opaque.safeParse(token).success) return fail(401);
    const response = await call(cfg, 'DELETE', '/' + action, token);
    if (response.status !== 204) return fail(response.status);
    const res = redirect(pausedLogout ? '/' : '/session');
    if (action === 'current' || action === 'all') {
      res.cookies.set(sessionName, '', { ...cookie, maxAge: 0 });
      res.cookies.set(transaction, '', { ...cookie, maxAge: 0 });
    }
    return res;
  } catch {
    return fail(503);
  }
}
