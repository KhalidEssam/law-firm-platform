import 'server-only';
import { redirect } from 'next/navigation';
import { currentAccount } from '../auth/self';
import { config } from '../auth/session';
import { allowed, kinds, type Kind } from './access';
import { portalApi } from './api';

export async function workspace(kind?: Kind) {
  const self = await currentAccount();
  if (!self.ok) return self;
  const grants = self.current.portal;
  const visible = kinds.filter((k) => allowed(grants, k));
  if (!visible.length || (kind && !visible.includes(kind)))
    redirect('/access-denied');
  const api = portalApi(
    config!.api,
    self.current.tokenSet.accessToken,
    self.user.id,
  );
  return {
    ok: true as const,
    api,
    grants,
    visible,
    rights: self.current.records,
    docs:
      self.current.ownerOnly &&
      (allowed(grants, 'opinions') || allowed(grants, 'litigation')),
    key: self.current.formKey,
    ownerOnly: self.current.ownerOnly,
  };
}
export function check(status: number) {
  if (status === 401) redirect('/session-expired');
  if (status === 403) redirect('/access-denied');
  return status;
}
