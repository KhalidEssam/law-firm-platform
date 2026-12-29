import { NextResponse, type NextRequest } from 'next/server';
import { auth, loginSettings as config } from '@/lib/auth/session';
export async function GET(req: NextRequest) {
  if (!auth || !config) return new NextResponse(null, { status: 503 });
  try {
    return await auth.middleware(req);
  } catch {
    return NextResponse.redirect(new URL('/recovery?reason=login', config.app));
  }
}
