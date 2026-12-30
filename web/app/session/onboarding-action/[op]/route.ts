import type { NextRequest } from 'next/server';
import { onboardingAction } from '@/lib/auth/onboarding';

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ op: string }> },
) {
  return onboardingAction(request, (await ctx.params).op);
}
