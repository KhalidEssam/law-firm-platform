import { z } from 'zod';
import { user, changes, phoneNumber, otpCode } from './contracts';
export type Outcome<T> = { ok: true; data: T } | { ok: false; status: number };

export function accountApi(
  api: string,
  token: string,
  request: typeof fetch = fetch,
) {
  async function send<T>(
    suffix: string,
    schema: z.ZodType<T>,
    body?: object,
  ): Promise<Outcome<T>> {
    try {
      const res = await request(api + '/users/me' + suffix, {
        method: body ? (suffix ? 'POST' : 'PATCH') : 'GET',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) return { ok: false, status: res.status };
      const result = schema.safeParse(await res.json());
      return result.success
        ? { ok: true, data: result.data }
        : { ok: false, status: 502 };
    } catch {
      return { ok: false, status: 503 };
    }
  }
  const self = z.object({ user }).transform((r) => r.user);
  return {
    me: () => send('', self),
    update: (data: z.infer<typeof changes>) =>
      send('', self, changes.parse(data)),
    sendCode: (number: string) =>
      send(
        '/send-mobile-otp',
        z.object({ success: z.literal(true), expiresAt: z.iso.datetime() }),
        { phoneNumber: phoneNumber.parse(number) },
      ),
    verify: (number: string, code: string) =>
      send(
        '/verify-mobile-otp',
        z.object({
          success: z.literal(true),
          user: user.extend({ mobileVerified: z.literal(true) }),
        }),
        {
          phoneNumber: phoneNumber.parse(number),
          otpCode: otpCode.parse(code),
        },
      ),
  };
}
