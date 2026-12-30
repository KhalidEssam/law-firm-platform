import { deploymentMode, digest, secret } from '../sessions/session.config';
import { SandboxDelivery, type SandboxTransport } from './otp-delivery';
import { CustomerOnboarding } from './customer-onboarding';
import type { PrismaService } from '../../prisma/prisma.service';

describe('Phase 7H deployment boundaries', () => {
  const local = {
    TARGET_DEPLOYMENT_MODE: 'local-isolated',
    TARGET_SESSION_MODE: 'isolated',
    TARGET_ONBOARDING_MODE: 'local',
    TARGET_OTP_PROVIDER: 'local',
  };
  it('keeps default login separate from preview and local isolated authentication', () => {
    expect(deploymentMode({})).toBe('disabled');
    expect(deploymentMode({ TARGET_DEPLOYMENT_MODE: 'public-preview' })).toBe(
      'public-preview',
    );
    expect(deploymentMode(local)).toBe('local-isolated');
  });
  it.each([
    { TARGET_SESSION_MODE: 'isolated' },
    { TARGET_OTP_PROVIDER: 'sms' },
    { TARGET_DEPLOYMENT_MODE: 'hosted-isolated' },
    { TARGET_DEPLOYMENT_MODE: 'other' },
    { ...local, TARGET_DEPLOYMENT_MODE: 'public-preview' },
    { ...local, TARGET_SESSION_MODE: 'disabled' },
    { ...local, PUBLIC_CATALOG_PREVIEW: 'true' },
    { ...local, TARGET_OTP_PROVIDER: 'whatsapp' },
    { ...local, TARGET_ONBOARDING_MODE: 'disabled' },
    { LOCAL_OTP_SECRET: 'unexpected' },
  ])('denies inconsistent settings %#', (env) => {
    expect(() => deploymentMode(env)).toThrow();
  });
});

describe('Phase 7H mobile delivery', () => {
  const phone = '+201100000011';
  it.each(['sms', 'whatsapp'] as const)(
    'retries only explicitly retryable %s failures once with a stable key',
    async (channel) => {
      const send = jest
        .fn<
          ReturnType<SandboxTransport['send']>,
          Parameters<SandboxTransport['send']>
        >()
        .mockResolvedValueOnce('retry')
        .mockResolvedValueOnce('sent');
      await new SandboxDelivery(channel, {
        healthy: () => Promise.resolve(true),
        send,
      }).deliver(phone, '000123');
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][0]).toMatchObject({
        channel,
        phone,
        code: '000123',
        idempotencyKey: send.mock.calls[0][0].idempotencyKey,
      });
    },
  );
  it('does not fall back or retry a rejection, timeout or unavailable provider', async () => {
    const send = jest
      .fn()
      .mockResolvedValueOnce('rejected')
      .mockRejectedValueOnce(new Error('timeout'));
    const delivery = new SandboxDelivery('sms', {
      healthy: jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
      send,
    });
    for (let i = 0; i < 3; i++) {
      await expect(delivery.deliver(phone, '000123')).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(i);
    }
  });
  it('invalidates only the committed challenge on delivery failure and suppresses provider details', async () => {
    const old = process.env.LOCAL_OTP_SECRET;
    process.env.LOCAL_OTP_SECRET = secret();
    try {
      const db = {
        $transaction: jest
          .fn()
          .mockResolvedValue({ state: 'mobile_verification_required' }),
        $queryRaw: jest.fn().mockResolvedValue([]),
      };
      const service = new CustomerOnboarding(db as unknown as PrismaService, {
        ready: () => Promise.resolve(true),
        deliver: jest.fn().mockRejectedValue(new Error(phone)),
      });
      const token = 'ob1_' + secret(),
        browser = secret();
      await expect(
        service.act(
          {
            authorization: 'Bearer ' + token,
            'x-onboarding-binding': browser,
            'x-session-client': 'a'.repeat(64),
          },
          'send',
          { phone },
        ),
      ).rejects.toMatchObject({ status: 503, message: 'Delivery unavailable' });
      expect(db.$queryRaw).toHaveBeenCalledTimes(1);
      expect(db.$queryRaw).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringMatching(/^[a-f0-9]{64}$/),
      );
      expect(JSON.stringify(db.$queryRaw.mock.calls)).not.toContain(
        digest(token + ':' + browser),
      );
    } finally {
      if (old === undefined) delete process.env.LOCAL_OTP_SECRET;
      else process.env.LOCAL_OTP_SECRET = old;
    }
  });
});
