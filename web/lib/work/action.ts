'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { config, session } from '../auth/session';
import { command } from './commands';
import { professional, load } from './context';

export async function act(key: string, data: unknown) {
  const current = await session();
  if (!current || !config || current.expired || current.formKey !== key)
    redirect('/session-expired');
  if ((await headers()).get('origin') !== config.app)
    redirect('/access-denied');
  const parsed = command.safeParse(data);
  if (!parsed.success) return 400;
  const ctx = await professional(parsed.data.kind);
  if (!ctx.ok) return ctx.status;
  const result = await load(ctx.api.write(parsed.data));
  if (!result.ok) {
    if (result.status === 404) redirect('/work/assignments?lost=1');
    return result.status;
  }
  refresh();
  return 200;
}
