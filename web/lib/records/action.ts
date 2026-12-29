'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { session, config } from '../auth/session';
import { check } from '../portal/context';
import { records } from './context';
import { Unavailable } from './api';
import { command } from './contracts';

export async function change(key: string, data: unknown) {
  const current = await session();
  if (!current || !config || current.expired || current.formKey !== key)
    redirect('/session-expired');
  if ((await headers()).get('origin') !== config.app)
    redirect('/access-denied');
  const parsed = command.safeParse(data);
  if (!parsed.success) return 400;
  const ctx = await records();
  if (!ctx.ok) return ctx.status;
  let destination;
  try {
    destination = await ctx.api.write(parsed.data);
  } catch (error) {
    if (error instanceof Unavailable) return check(error.status);
    throw error;
  }
  if (destination) redirect(destination);
  refresh();
  return 200;
}
