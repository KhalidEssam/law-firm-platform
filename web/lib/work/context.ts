import 'server-only';
import { redirect } from 'next/navigation';
import { currentAccount } from '../auth/self';
import { config } from '../auth/session';
import { kinds, type Kind } from '../portal/access';
import { check } from '../portal/context';
import { Unavailable } from '../records/api';
import { readable } from './access';
import { workApi } from './api';

export async function professional(kind?: Kind) {
  const self = await currentAccount();
  if (!self.ok) return self;
  const { work: grants, formKey, tokenSet } = self.current;
  const visible = kinds.filter((k) => readable(grants, k));
  if (!visible.length || (kind && !visible.includes(kind)))
    redirect('/access-denied');
  const api = workApi(config!.api, tokenSet.accessToken, self.user.id, grants);
  return { ok: true as const, grants, formKey, visible, api };
}
export type Professional = Extract<
  Awaited<ReturnType<typeof professional>>,
  { ok: true }
>;
export async function load<T>(request: Promise<T>, partial = false) {
  try {
    return { ok: true as const, data: await request };
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    if (!partial || e.status === 401) check(e.status);
    return { ok: false as const, status: e.status };
  }
}
