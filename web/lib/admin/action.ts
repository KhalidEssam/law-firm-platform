'use server';
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { session, config } from '../auth/session';
import { read } from '../support/context';
import { administration } from './context';
import { execute, type Outcome } from './api';
import { command } from './contracts';

export async function submit(key: string, input: unknown): Promise<Outcome> {
  const current = await session();
  if (!current || !config || current.expired || current.formKey !== key)
    redirect('/session-expired');
  if ((await headers()).get('origin') !== config.app)
    redirect('/access-denied');
  const parsed = command.safeParse(input);
  if (!parsed.success) return { kind: 'error', status: 400 };
  const ctx = await administration();
  if (!ctx.ok) return { kind: 'error', status: ctx.status };
  const result = await read(execute(ctx, parsed.data));
  if (!result.ok) return { kind: 'error', status: result.status };
  if (['saved', 'assigned', 'report'].includes(result.data.kind)) refresh();
  return result.data;
}
