import { NextResponse, type NextRequest } from 'next/server';
import { auth, loginSettings as config } from '@/lib/auth/session';
import { onboardingPath } from '@/lib/auth/config';
import { language } from '@/lib/locale';
export async function GET(req: NextRequest) {
  if (!auth || !config) return new NextResponse(null, { status: 503 });
  if (
    req.headers.get('sec-fetch-site') === 'cross-site' ||
    req.headers.has('next-router-prefetch')
  )
    return new NextResponse(null, { status: 403 });
  try {
    return await auth.startInteractiveLogin(
      {
        returnTo: onboardingPath(req.nextUrl.searchParams.get('service')),
        authorizationParameters: { ui_locales: await language() },
      },
      req,
    );
  } catch {
    return NextResponse.redirect(new URL('/recovery?reason=login', config.app));
  }
}
