import 'server-only';
import { redirect } from 'next/navigation';
import { currentAccount } from '../auth/self';
import { config } from '../auth/session';
import { check } from '../portal/context';
import { Unavailable } from '../records/api';
import { supportApi } from './api';

export async function operations() {
  const account = await currentAccount();
  if (!account.ok) return account;
  const { support: rights, formKey, tokenSet } = account.current;
  if (!rights.read) redirect('/access-denied');
  const self = account.user.id;
  return {
    ok: true as const,
    rights,
    personal: account.current.records.support,
    self,
    formKey,
    api: supportApi(config!.api, tokenSet.accessToken, self, rights),
  };
}
export type Staff = Extract<
  Awaited<ReturnType<typeof operations>>,
  { ok: true }
>;
export async function read<T>(promise: Promise<T>) {
  try {
    return { ok: true as const, data: await promise };
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    return { ok: false as const, status: check(e.status) };
  }
}
