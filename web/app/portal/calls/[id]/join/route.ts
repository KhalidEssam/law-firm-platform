import { NextResponse } from 'next/server';
import { workspace, check } from '@/lib/portal/context';
import { meeting } from '@/lib/portal/records';
import { config } from '@/lib/auth/session';
import { z } from 'zod';
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const context = await workspace('calls');
  const base = '/portal/calls';
  let url;
  if (context.ok && z.uuid().safeParse(id).success) {
    const queue = await context.api.list('calls');
    if (!queue.ok) check(queue.status);
    else {
      const detail = await context.api.detail('calls', id);
      if (detail.ok) url = meeting(detail.data);
      else check(detail.status);
    }
  }
  const path = z.uuid().safeParse(id).success
    ? base + '/' + id + '?join=unavailable'
    : base;
  return NextResponse.redirect(url || new URL(path, config!.app), {
    headers: {
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
