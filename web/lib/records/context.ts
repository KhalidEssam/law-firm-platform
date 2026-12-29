import 'server-only';
import { currentAccount } from '../auth/self';
import { config } from '../auth/session';
import { personalApi } from './api';
import { allowed } from '../portal/access';
export async function records() {
  const account = await currentAccount();
  if (!account.ok) return account;
  const { user, current } = account;
  const rights = current.records,
    grants = current.portal,
    ownerOnly = current.ownerOnly;
  const docs =
    ownerOnly && (allowed(grants, 'opinions') || allowed(grants, 'litigation'));
  const api = personalApi(
    config!.api,
    current.tokenSet.accessToken,
    user.id,
    rights,
    grants,
    ownerOnly,
  );
  return {
    ok: true as const,
    rights,
    grants,
    ownerOnly,
    docs,
    api,
    formKey: current.formKey,
  };
}
export type Records = Extract<
  Awaited<ReturnType<typeof records>>,
  { ok: true }
>;
