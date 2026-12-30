import { NextRequest, NextResponse } from 'next/server';

// A crawler or shared link must get the URL's language even with a stale preference.
export function middleware(request: NextRequest) {
  const lang = request.nextUrl.pathname.startsWith('/ar/') ? 'ar' : 'en';
  if (request.cookies.get('locale')?.value === lang) return NextResponse.next();
  request.cookies.set('locale', lang);
  const response = NextResponse.next({ request: { headers: request.headers } });
  if (request.headers.get('sec-fetch-dest') === 'document') {
    response.cookies.set('locale', lang, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 31536000,
    });
  }
  return response;
}
export const config = { matcher: ['/blog/:path*', '/ar/blog/:path*'] };
