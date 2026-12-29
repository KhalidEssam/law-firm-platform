import 'server-only';
import { decodeJwt } from 'jose';
import { redirect } from 'next/navigation';
import { currentAccount } from '../auth/self';
import { config } from '../auth/session';
import { privateRequest } from '../records/api';
import type { Language } from '../content';
import { adminGrants, sections } from './access';
export async function administration() {
  const account = await currentAccount();
  if (!account.ok) return account;
  const { formKey, tokenSet } = account.current;
  if (!account.current.admin) redirect('/access-denied');
  // beforeSessionSaved verifies this exact token before sealing it in the
  // authenticated session. Avoid duplicating its grants in the session cookie.
  const claims = decodeJwt(tokenSet.accessToken);
  const admin = adminGrants(
    claims['https://exoln.com/roles'],
    claims.permissions,
  );
  const can = (key: string) => admin.includes(key);
  const visible = sections.filter(can);
  if (!visible.length) redirect('/access-denied');
  return {
    ok: true as const,
    can,
    visible,
    self: account.user.id,
    formKey,
    send: privateRequest(config!.api, tokenSet.accessToken, account.user.id),
  };
}
export type Context = Extract<
  Awaited<ReturnType<typeof administration>>,
  { ok: true }
>;
export type Props = {
  ctx: Context;
  lang: Language;
  query: Record<string, string | undefined>;
};
