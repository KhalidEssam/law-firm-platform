import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  cookie,
  noStore,
  redirect,
  sessionName,
  sessionSettings,
  type Settings,
} from './application-sessions';

import { legalActions, legalFields } from './legal';
const host = 'https://target-firm-staging.rwaq.app';
const api = 'https://sessions-staging.rwaq.app/customer/';
const issuer = 'https://target-firm-staging.eu.auth0.com';
const proofCookie = '__Host-tf-change';
const uuid = z
  .string()
  .regex(
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  );
const opaque = z.string().regex(/^[\w-]{43}$/);
const version = z.string().regex(/^\d{1,17}$/);
const action = z.enum([
  ...legalActions,
  'profile',
  'name',
  'create',
  'edit',
  'reopen',
  'read',
  'unread',
  'readAll',
  'cancel',
]);
export type Action = z.infer<typeof action>;
const receipt = z
  .object({
    action,
    state: z.enum(['pending', 'checking', 'approved', 'cancelled', 'done']),
    id: uuid.nullable().optional(),
    draft: z
      .object({
        version: version.optional(),
        title: z.string().max(200).optional(),
        description: z.string().max(1500).optional(),
        caseType: z.string().max(40).optional(),
        fullName: z.string().max(120).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const ticket = {
  subject: z.string().trim().min(5).max(200),
  description: z.string().trim().min(20).max(10000),
};
const fields = {
  ...legalFields,
  profile: z
    .object({
      city: z.string().trim().min(2).max(80).or(z.literal('')).optional(),
      profession: z.string().trim().min(2).max(80).or(z.literal('')).optional(),
    })
    .strict(),
  name: z.object({ fullName: z.string().trim().min(2).max(120) }).strict(),
  edit: z.object(ticket).strict(),
  create: z
    .object({
      ...ticket,
      category: z.enum(['technical', 'billing', 'general', 'complaint']),
    })
    .strict(),
};
export function csrf(
  secret: string,
  token: string,
  key: string,
  op: string,
  target = '',
  rev = '',
  stage = 'submit',
) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['change', token, key, op, target, rev, stage]))
    .digest('hex');
}
function config(req: NextRequest) {
  const cfg = sessionSettings(
    process.env,
    req.headers.get('host'),
    req.headers.get('x-session-client'),
  );
  const token = req.cookies.get(sessionName)?.value;
  return cfg?.mutations && cfg.workspace && req.nextUrl.origin === host && token
    ? { cfg, token }
    : null;
}
type Context = { cfg: Settings; token: string };
async function send(
  { cfg, token }: Context,
  path: string,
  body?: object,
  method = 'POST',
) {
  if (!cfg.mutations || !cfg.workspace || !/^tf1_[\w-]{43}$/.test(token))
    throw new Error('Unavailable');
  return cfg.binding.fetch(api + path, {
    method,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'x-session-bff': cfg.key,
      'x-session-client': cfg.client,
      Authorization: 'Bearer ' + token,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
export async function status(context: Context, key: string) {
  if (!uuid.safeParse(key).success) return 404;
  try {
    const r = await send(context, 'changes/' + key, undefined, 'GET');
    return r.ok ? receipt.parse(await r.json()) : r.status;
  } catch {
    return 503;
  }
}
const reject = (code = 403) =>
  new NextResponse(null, { status: code, headers: noStore });
function recovery(key: string, error?: number) {
  return redirect(
    '/session/recovery/' + key + (error ? '?error=' + error : ''),
  );
}
export function parseSubmission(
  params: URLSearchParams,
  secret: string,
  token: string,
) {
  if (new Set(params.keys()).size !== params.size)
    throw new Error('Duplicate fields');
  const {
    key,
    op,
    target = '',
    rev = '',
    stage,
    proof,
    ...raw
  } = Object.fromEntries(params);
  uuid.parse(key);
  const kind = action.parse(op);
  if (['edit', 'reopen', 'read', 'unread', 'revise', 'submit'].includes(kind))
    uuid.parse(target);
  else z.literal('').parse(target);
  if (['profile', 'name', 'edit', 'reopen', 'revise', 'submit'].includes(kind))
    version.parse(rev);
  else z.literal('').parse(rev);
  if (kind === 'submit' || kind === 'revise')
    z.string()
      .regex(/^[1-9]\d{0,8}$/)
      .parse(rev);
  const sensitive = ['name', 'reopen', 'litigation', 'submit'].includes(kind);
  if (sensitive) z.enum(['start', 'confirm']).parse(stage);
  else z.literal('submit').parse(stage);
  const expected = csrf(secret, token, key, op, target, rev, stage);
  if (
    !/^[a-f0-9]{64}$/.test(proof) ||
    !timingSafeEqual(Buffer.from(proof), Buffer.from(expected))
  )
    throw new Error('Invalid proof');
  const data =
    kind in fields
      ? fields[kind as keyof typeof fields].parse(raw)
      : z.object({}).strict().parse(raw);
  const payload = {
    key,
    ...(rev ? { version: rev } : {}),
    ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== '')),
  };
  const routes = {
    consult: 'consultations',
    draft: 'opinions',
    revise: 'opinions/' + target,
    submit: 'opinions/' + target + '/submit',
    litigation: 'cases',
    call: 'calls',
    profile: 'profile',
    name: 'profile',
    create: 'tickets',
    edit: 'tickets/' + target,
    reopen: 'tickets/' + target + '/reopen',
    read: 'notifications/' + target + '/read',
    unread: 'notifications/' + target + '/unread',
    readAll: 'notifications/read-all',
    cancel: 'changes/cancel',
  };
  const start = stage === 'start';
  return {
    key,
    start,
    body: start
      ? { ...payload, action: kind, ...(target ? { target } : {}) }
      : payload,
    path: start ? 'changes/start' : routes[kind],
    method:
      start ||
      [
        'cancel',
        'create',
        'reopen',
        'readAll',
        'consult',
        'draft',
        'submit',
        'litigation',
        'call',
      ].includes(kind)
        ? 'POST'
        : 'PATCH',
  };
}
export async function submit(req: NextRequest) {
  const ctx = config(req);
  if (!ctx) return reject(404);
  if (
    req.method !== 'POST' ||
    req.nextUrl.search ||
    req.headers.get('origin') !== host ||
    (req.headers.has('sec-fetch-site') &&
      req.headers.get('sec-fetch-site') !== 'same-origin') ||
    req.headers.get('content-type')?.split(';')[0] !==
      'application/x-www-form-urlencoded'
  )
    return reject();
  if (Number(req.headers.get('content-length')) > 24000) return reject(413);
  const text = await req.text();
  if (Buffer.byteLength(text) > 24000) return reject(413);
  const params = new URLSearchParams(text);
  let submission;
  try {
    if (
      !ctx.cfg.submissions &&
      Object.hasOwn(legalFields, params.get('op') ?? '')
    )
      return reject(404);
    submission = parseSubmission(params, ctx.cfg.key, ctx.token);
  } catch {
    const key = params.get('key');
    return key && uuid.safeParse(key).success
      ? recovery(key, 400)
      : reject(400);
  }
  const { key, start, path, method, body } = submission;
  try {
    const r = await send(ctx, path, body, method);
    if (!r.ok) return recovery(key, r.status);
    if (!start) {
      receipt.parse(await r.json());
      return recovery(key);
    }
    const { location, browser } = z
      .object({ location: z.string(), browser: opaque })
      .strict()
      .parse(await r.json());
    const url = new URL(location);
    const state = opaque.parse(url.searchParams.get('state'));
    if (
      url.origin !== issuer ||
      url.pathname !== '/authorize' ||
      url.username ||
      url.password ||
      url.searchParams.get('redirect_uri') !== host + '/session/callback'
    )
      throw new Error('Invalid redirect');
    const response = redirect(url.href);
    response.cookies.set(proofCookie, [key, state, browser].join('.'), {
      ...cookie,
      maxAge: 300,
    });
    return response;
  } catch {
    return recovery(key);
  }
}
export async function stepCallback(req: NextRequest) {
  const value = req.cookies.get(proofCookie)?.value;
  if (!value) return null;
  const [key, state, browser] = value.split('.');
  const q = req.nextUrl.searchParams;
  if (state !== q.get('state')) return null;
  const ctx = config(req);
  if (
    !ctx ||
    !uuid.safeParse(key).success ||
    !opaque.safeParse(browser).success ||
    !opaque.safeParse(state).success
  )
    return reject();
  const code = q.get('code');
  const verify =
    !q.has('error') &&
    code &&
    code.length <= 4096 &&
    q.getAll('code').length === 1 &&
    q.getAll('state').length === 1;
  let result;
  try {
    const r = await send(
      ctx,
      verify ? 'changes/verify' : 'changes/cancel',
      verify ? { key, state, browser, code } : { key },
    );
    result = recovery(key, r.ok ? undefined : r.status);
  } catch {
    result = recovery(key);
  }
  result.cookies.set(proofCookie, '', { ...cookie, maxAge: 0 });
  return result;
}
