'use server';
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { session, config } from '../auth/session';
import { command } from './contracts';
import { operations, read } from './context';

export async function change(key: string, input: unknown) {
  const current = await session();
  if (!current || !config || current.expired || current.formKey !== key)
    redirect('/session-expired');
  if ((await headers()).get('origin') !== config.app)
    redirect('/access-denied');
  const parsed = command.safeParse(input);
  if (!parsed.success) return 400;
  const ctx = await operations();
  if (!ctx.ok) return ctx.status;
  const result = await read(ctx.api.write(parsed.data));
  if (!result.ok) {
    if (result.status === 404) redirect('/support/queue?notice=lost');
    return result.status;
  }
  if (parsed.data.op === 'delete') redirect('/support/queue');
  refresh();
  return 200;
}
