import { ValidationPipe } from '@nestjs/common';
import { CustomerOnboarding, normalizeMobile } from './customer-onboarding';
import { Confirmation, Profile, CheckCode } from './onboarding.controller';
import { secret } from '../sessions/session.config';
import { type VerifiedIdentity } from '../types/authenticated-user.types';
import type { PrismaService } from '../../prisma/prisma.service';

describe('isolated customer onboarding', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const profile = {
    fullName: 'عميل تجريبي',
    language: 'ar',
    terms: 'terms-local-v1',
    privacy: 'privacy-local-v1',
  };
  it('accepts Arabic profiles and rejects browser authority and stale consent', async () => {
    await expect(
      pipe.transform(profile, { type: 'body', metatype: Profile }),
    ).resolves.toMatchObject(profile);
    for (const fields of [
      { terms: 'terms-local-v0' },
      { privacy: null },
      { role: 'admin' },
      { userId: 'id' },
      { emailVerified: true },
      { fullName: '<bad>' },
      { city: null },
    ]) {
      await expect(
        pipe.transform(
          { ...profile, ...fields },
          { type: 'body', metatype: Profile },
        ),
      ).rejects.toThrow();
    }
    await expect(
      pipe.transform(
        { confirm: true, sub: 'test' },
        { type: 'body', metatype: Confirmation },
      ),
    ).rejects.toThrow();
    await expect(
      pipe.transform({ code: '12345' }, { type: 'body', metatype: CheckCode }),
    ).rejects.toThrow();
  });
  it('normalizes international mobiles and rejects invalid Egyptian prefixes', () => {
    expect(normalizeMobile('+20 (11) 0000-0011')).toBe('+201100000011');
    for (const number of [
      '01100000011',
      '+201300000011',
      '+20000000000',
      '+111',
    ])
      expect(() => normalizeMobile(number)).toThrow();
  });
  const identity: VerifiedIdentity = {
    kind: 'human',
    issuer: 'https://target-firm-staging.eu.auth0.com/',
    sub: 'auth0|test',
    roles: [],
    permissions: [],
    loginAt: Math.floor(Date.now() / 1000),
    email: 'test@example.invalid',
    emailVerified: true,
  };
  const db = { $queryRaw: jest.fn(), $transaction: jest.fn() };
  const deliver = jest.fn();
  const service = new CustomerOnboarding(
    db as unknown as PrismaService,
    { deliver } as never,
  );
  const start = (patch: Partial<VerifiedIdentity>) =>
    service.open(
      { ...identity, ...patch },
      'client',
      secret(),
      new Date(Date.now() + 3600000),
      null,
      new Date(),
    );
  it('requires a verified fresh customer and MFA for social enrollment', async () => {
    for (const patch of [
      { kind: 'service' as const },
      { loginAt: undefined },
      { emailVerified: false },
      { roles: ['admin'] },
      { sub: 'google-oauth2|test' },
      { sub: 'facebook|test' },
    ]) {
      await expect(start(patch)).rejects.toMatchObject({ status: 403 });
    }
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
  it('only passes a digest and caps the deadline', async () => {
    db.$queryRaw.mockResolvedValueOnce([{ ok: true }]);
    const { onboardingToken, expiresAt } = await start({});
    expect(onboardingToken).toMatch(/^ob1_[\w-]{43}$/);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 600000);
    expect(JSON.stringify(db.$queryRaw.mock.calls)).not.toContain(
      onboardingToken,
    );
  });
  const headers = {
    authorization: 'Bearer ob1_' + secret(),
    'x-session-client': 'f'.repeat(64),
    'x-onboarding-binding': secret(),
  };
  it('rejects normal credentials and missing browser binding before database work', async () => {
    for (const invalid of [
      { authorization: 'Bearer tf1_' + secret() },
      { 'x-onboarding-binding': '' },
      { 'x-session-client': 'x' },
    ]) {
      await expect(
        service.act({ ...headers, ...invalid }, 'current'),
      ).rejects.toMatchObject({ status: 401 });
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('preserves committed failure counters and never delivers rejected sends', async () => {
    const previous = process.env.LOCAL_OTP_SECRET;
    process.env.LOCAL_OTP_SECRET = 'a'.repeat(64);
    try {
      for (const [state, status] of Object.entries({
        expired: 401,
        limited: 429,
        blocked: 403,
        invalid: 400,
        conflict: 409,
      })) {
        db.$transaction.mockResolvedValueOnce({ state });
        await expect(
          service.act(headers, 'send', { phone: '+201100000011' }),
        ).rejects.toMatchObject({ status });
      }
      expect(deliver).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.LOCAL_OTP_SECRET;
      else process.env.LOCAL_OTP_SECRET = previous;
    }
  });
});
