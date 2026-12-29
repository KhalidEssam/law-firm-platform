import { NextResponse, NextRequest } from 'next/server';
import {
  auth,
  loginSettings as config,
  loginSession,
} from '@/lib/auth/session';

export async function POST(req: NextRequest) {
  if (!auth || !config) return new NextResponse(null, { status: 503 });
  // A native form under no-referrer can send Origin: null. Require a session-bound
  // form value in both cases and same-origin fetch metadata for opaque origins.
  const origin = req.headers.get('origin');
  const sameSiteForm =
    origin === 'null' && req.headers.get('sec-fetch-site') === 'same-origin';
  if (
    (origin !== config.app && !sameSiteForm) ||
    !req.headers
      .get('content-type')
      ?.startsWith('application/x-www-form-urlencoded')
  )
    return new NextResponse(null, { status: 403 });
  const current = await loginSession();
  if (!current || (await req.formData()).get('formKey') !== current.formKey)
    return new NextResponse(null, { status: 403 });
  // Only the SDK receives a GET. Never forward logout parameters from the browser.
  const local = NextResponse.redirect(
    new URL('/recovery?reason=logout', config.app),
    303,
  );
  try {
    const result = await auth.middleware(
      new NextRequest(new URL('/auth/logout', config.app), {
        headers: { cookie: req.headers.get('cookie') ?? '' },
      }),
    );
    const url = result.headers.get('location');
    const response =
      url && new URL(url).origin === 'https://' + config.domain
        ? NextResponse.redirect(url, 303)
        : local;
    for (const cookie of result.cookies.getAll()) response.cookies.set(cookie);
    return response;
  } catch {
    for (const { name } of req.cookies.getAll())
      if (
        /^target_(?:session|identity)(?:__\d+)?$|^target_(?:identity_)?login_/.test(
          name,
        )
      )
        local.cookies.delete(name);
    return local;
  }
}
