import 'server-only';
import { redirect } from 'next/navigation';
import { accountApi } from './account';
import { config, session } from './session';

export async function currentAccount() {
  const current = await session();
  if (!current || !config) redirect('/sign-in');
  if (current.expired) redirect('/session-expired');
  const api = accountApi(config.api, current.tokenSet.accessToken);
  const result = await api.me();
  if (!result.ok) {
    if (result.status === 401) redirect('/session-expired');
    if (result.status === 403) redirect('/access-denied');
    if (result.status === 409) redirect('/recovery?reason=conflict');
    return { ok: false as const, status: result.status };
  }
  return { ok: true as const, current, user: result.data };
}
