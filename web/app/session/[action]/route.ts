import { stepCallback } from '@/lib/auth/changes';
import { sessionAction } from '@/lib/auth/application-sessions';
import type { NextRequest } from 'next/server';

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ action: string }> },
) {
  if ((await ctx.params).action === 'callback' && request.method === 'GET') {
    const result = await stepCallback(request);
    if (result) return result;
  }
  return sessionAction(request, (await ctx.params).action);
}
export const POST = GET;
