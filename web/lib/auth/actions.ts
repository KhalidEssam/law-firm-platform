'use server';
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { config, session, mobileEnabled, auth } from './session';
import { accountApi } from './account';
import { changes, phoneNumber, otpCode, challenge } from './contracts';

async function writable(formKey: string) {
  const current = await session();
  if (!current || current.expired || !config || current.formKey !== formKey)
    redirect('/session-expired');
  if (
    current.selfService !== true ||
    (await headers()).get('origin') !== config.app
  )
    redirect('/access-denied');
  return { current, api: accountApi(config.api, current.tokenSet.accessToken) };
}
function failed(status: number) {
  if (status === 401) redirect('/session-expired');
  if (status === 403) redirect('/access-denied');
  return status;
}

export async function saveProfile(formKey: string, data: unknown) {
  const { api } = await writable(formKey);
  const parsed = changes.safeParse(data);
  if (!parsed.success) return 400;
  const result = await api.update(parsed.data);
  if (!result.ok) return failed(result.status);
  refresh();
  return 200;
}

export async function mobileAction(
  formKey: string,
  mode: 'send' | 'resend' | 'verify' | 'change',
  value: string,
) {
  if (!auth || !mobileEnabled) return 503;
  const { current, api } = await writable(formKey);
  const old = challenge.safeParse(current.challenge).data;
  if (mode === 'change') {
    await auth.updateSession({ ...current, challenge: undefined });
    return 204;
  }
  if (mode === 'verify') {
    if (!old || old.expires <= Date.now()) return 410;
    const code = otpCode.safeParse(value);
    if (!code.success) return 400;
    const verified = await api.verify(old.phone, code.data);
    if (!verified.ok) return failed(verified.status);
    await auth.updateSession({ ...current, challenge: undefined });
    refresh();
    return 200;
  }
  if (mode !== 'send' && mode !== 'resend') return 400;
  if (old && old.resend > Date.now()) return 429;
  const number = phoneNumber.safeParse(mode === 'resend' ? old?.phone : value);
  if (!number.success) return 400;
  const result = await api.sendCode(number.data);
  if (!result.ok) return failed(result.status);
  const expires = Date.parse(result.data.expiresAt);
  if (expires <= Date.now()) return 410;
  await auth.updateSession({
    ...current,
    challenge: { phone: number.data, expires, resend: Date.now() + 60000 },
  });
  return 201;
}
