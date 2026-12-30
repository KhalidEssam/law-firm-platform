import { sessionAction } from '@/lib/auth/application-sessions';
import type { NextRequest } from 'next/server';

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ action: string }> },
) {
  return sessionAction(request, (await ctx.params).action);
}
export const POST = GET;
