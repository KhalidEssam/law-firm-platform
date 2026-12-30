import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  browserName,
  cookie,
  enrollmentName,
  enrollmentToken,
  noStore,
  redirect,
  sessionName,
  sessionSettings,
} from './application-sessions';

const site = 'https://target-firm-staging.rwaq.app';
export const base = '/session/onboarding';
const gateway = 'https://sessions-staging.rwaq.app/onboarding/';
const routes = {
  current: ['GET', 'current'],
  register: ['POST', 'register'],
  profile: ['PATCH', 'profile'],
  send: ['POST', 'mobile/send'],
  verify: ['POST', 'mobile/verify'],
  submit: ['POST', 'submit'],
  cancel: ['DELETE', 'current'],
} as const;
type Op = keyof typeof routes;
const confirmation = z
  .object({ confirm: z.literal('yes') })
  .strict()
  .transform(() => ({ confirm: true }));
const optionalText = z
  .string()
  .trim()
  .max(80)
  .optional()
  .transform((value) => value || undefined);
const forms = {
  register: confirmation,
  submit: confirmation,
  cancel: z.object({}).strict(),
  profile: z
    .object({
      fullName: z.string().trim().min(2).max(120),
      language: z.enum(['en', 'ar']),
      city: optionalText,
      profession: optionalText,
      terms: z.literal('terms-local-v1'),
      privacy: z.literal('privacy-local-v1'),
    })
    .strict(),
  send: z.object({ phone: z.string().trim().max(32) }).strict(),
  verify: z.object({ code: z.string().regex(/^\d{6}$/) }).strict(),
};
export const paths = {
  registration_required: '',
  profile_required: '/profile',
  mobile_verification_required: '/mobile',
  ready_to_submit: '/approval',
  pending_approval: '/complete',
} as const;
const result = z
  .object({
    state: z.enum([
      'registration_required',
      'profile_required',
      'mobile_verification_required',
      'ready_to_submit',
      'pending_approval',
    ]),
    ending: z
      .string()
      .regex(/^\d{4}$/)
      .nullable(),
    expiresAt: z.string().datetime(),
  })
  .strict();
type Jar = { get(name: string): { value: string } | undefined };
export function onboardingContext(h: Pick<Headers, 'get'>, jar: Jar) {
  if (process.env.TARGET_ONBOARDING_MODE !== 'local' || jar.get(sessionName))
    return null;
  const settings = sessionSettings(
    process.env,
    h.get('host'),
    h.get('x-session-client'),
  );
  if (!settings || (settings.accounts && !settings.accounts.registration))
    return null;
  const token = jar.get(enrollmentName)?.value;
  const browser = jar.get(browserName)?.value;
  return { settings, token, browser };
}
type Context = NonNullable<ReturnType<typeof onboardingContext>>;
async function request(
  { settings, token, browser }: Context,
  op: Op,
  data?: object,
) {
  if (
    !browser ||
    !/^[\w-]{43}$/.test(browser) ||
    !enrollmentToken.safeParse(token).success
  )
    return null;
  const [method, path] = routes[op];
  return settings.binding.fetch(gateway + path, {
    method,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'x-session-bff': settings.key,
      'x-session-client': settings.client,
      'x-onboarding-binding': browser,
      Authorization: 'Bearer ' + token,
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
}
export async function progress(ctx: Context) {
  try {
    const res = await request(ctx, 'current');
    if (res?.status !== 200) return null;
    const state = result.parse(await res.json());
    return Date.parse(state.expiresAt) > Date.now() ? state : null;
  } catch {
    return null;
  }
}
export async function onboardingAction(req: NextRequest, action: string) {
  const ctx = onboardingContext(req.headers, req.cookies);
  if (!ctx || req.nextUrl.origin !== site || !Object.hasOwn(forms, action))
    return new NextResponse(null, { status: 404, headers: noStore });
  if (
    req.method !== 'POST' ||
    req.headers.get('origin') !== site ||
    (req.headers.has('sec-fetch-site') &&
      req.headers.get('sec-fetch-site') !== 'same-origin') ||
    req.nextUrl.search ||
    req.headers.get('content-type')?.split(';')[0] !==
      'application/x-www-form-urlencoded' ||
    Number(req.headers.get('content-length')) > 8192
  )
    return new NextResponse(null, { status: 403, headers: noStore });
  const op = action as keyof typeof forms;
  const recovery = () => redirect(base + '/recovery');
  const invalid = () => redirect(base + '?error=invalid');
  try {
    const raw = await req.text();
    if (raw.length > 8192) return invalid();
    const form = new URLSearchParams(raw);
    if (new Set(form.keys()).size !== form.size) return invalid();
    const parsed = forms[op].safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid();
    const res = await request(
      ctx,
      op,
      op === 'cancel' ? undefined : parsed.data,
    );
    if (res?.status === 429) return redirect(base + '?error=limited');
    if (res?.status === 400) return invalid();
    if (!res?.ok) return recovery();
    if (op === 'cancel' && res.status === 204) {
      const out = redirect();
      for (const name of [browserName, enrollmentName])
        out.cookies.set(name, '', { ...cookie, maxAge: 0 });
      return out;
    }
    const next = result
      .extend({ onboardingToken: enrollmentToken })
      .parse(await res.json());
    const expires = new Date(next.expiresAt);
    if (
      expires.getTime() <= Date.now() ||
      expires.getTime() > Date.now() + 600000
    )
      return recovery();
    const out = redirect(base + paths[next.state]);
    out.cookies.set(enrollmentName, next.onboardingToken, {
      ...cookie,
      expires,
    });
    return out;
  } catch {
    return recovery();
  }
}
