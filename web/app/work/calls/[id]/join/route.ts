import { NextResponse } from 'next/server';
import { z } from 'zod';
import { professional, load } from '@/lib/work/context';
import { meeting } from '@/lib/portal/records';
import { config } from '@/lib/auth/session';

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const ctx = await professional('calls');
  let destination;
  const valid = z.uuid().safeParse(id).success;
  if (ctx.ok && valid) {
    const result = await load(ctx.api.detail('calls', id));
    if (result.ok) destination = meeting(result.data);
  }
  return NextResponse.redirect(
    destination ||
      new URL(
        valid ? '/work/calls/' + id + '?join=unavailable' : '/work/calendar',
        config!.app,
      ),
    {
      headers: {
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
      },
    },
  );
}
