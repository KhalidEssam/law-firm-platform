'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { session, config } from '../auth/session';
import { check, workspace } from './context';
import { allowed, kinds, operations } from './access';
import { options } from './records';
import { payload } from './input';
const target = z.strictObject({
  kind: z.enum(kinds),
  op: z.enum(operations),
  id: z.uuid().optional(),
  version: z.string().optional(),
});
export async function change(
  key: string,
  command: unknown,
  data: unknown,
): Promise<{ status: number; field?: string }> {
  const current = await session();
  if (!config || !current || current.expired || key !== current.formKey)
    redirect('/session-expired');
  if ((await headers()).get('origin') !== config.app)
    redirect('/access-denied');
  const parsed = target.safeParse(command);
  if (!parsed.success) return { status: 400 };
  const { kind, op, id, version } = parsed.data;
  if ((op === 'create') === !!id || !allowed(current.portal, kind, op))
    redirect('/access-denied');
  const context = await workspace(kind);
  if (!context.ok) return { status: context.status };
  const { api, grants } = context;
  const queue = await api.list(kind);
  if (!queue.ok) return { status: check(queue.status) };
  let record;
  if (id) {
    const fresh = await api.detail(kind, id);
    if (!fresh.ok) return { status: check(fresh.status) };
    record = fresh.data;
    if (
      !options(kind, record, grants).includes(op) ||
      version !== (record.updatedAt ?? record.createdAt)
    )
      return { status: 409 };
  }
  const input = payload(kind, op, data, record);
  if ('error' in input)
    return {
      status: input.error === 'quoteVersion' ? 409 : 400,
      field: input.error,
    };
  const result = await api.write(kind, op, id, input.body);
  if (!result.ok) return { status: check(result.status) };
  if (op === 'create') redirect('/portal/' + kind + '/' + result.data);
  refresh();
  return { status: 200 };
}
