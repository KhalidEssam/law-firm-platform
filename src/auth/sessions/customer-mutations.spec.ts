import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { command, MutationController } from './customer-mutations';
import { deploymentMode } from './session.config';

const key = '12345678-1234-4123-8123-123456789abc';
describe('7I-D isolated changes', () => {
  it('only starts with local onboarding and isolated customer reads', () => {
    const env = {
      TARGET_DEPLOYMENT_MODE: 'local-isolated',
      TARGET_SESSION_MODE: 'isolated',
      TARGET_ONBOARDING_MODE: 'local',
      TARGET_OTP_PROVIDER: 'local',
      TARGET_CUSTOMER_MODE: 'read-only',
      TARGET_CUSTOMER_MUTATIONS: 'local',
    };
    expect(deploymentMode(env)).toBe('local-isolated');
    for (const invalid of [
      { TARGET_CUSTOMER_MODE: 'disabled' },
      { TARGET_DEPLOYMENT_MODE: 'hosted-isolated' },
      { TARGET_CUSTOMER_MUTATIONS: 'true' },
      { TARGET_ONBOARDING_MODE: 'disabled' },
    ])
      expect(() => deploymentMode({ ...env, ...invalid })).toThrow();
    expect(() =>
      deploymentMode({ TARGET_CUSTOMER_MUTATIONS: 'local' }),
    ).toThrow();
  });
  it.each([
    ['profile', { city: 'Cairo', version: '1', userId: key }],
    ['profile', { version: '1' }],
    ['profile', { version: '1', city: 123 }],
    ['profile', { version: '1', city: 'x' }],
    ['name', { fullName: 'New Person', version: '1', city: 'Cairo' }],
    ['read', { recipient: key }],
    ['readAll', { all: true }],
    ['unread', { isRead: 'yes' }],
    [
      'create',
      {
        subject: 'Enough',
        description: 'a'.repeat(22),
        category: 'general',
        priority: 'high',
      },
    ],
    [
      'create',
      { subject: 'Enough', description: 'a'.repeat(22), category: 'admin' },
    ],
    ['edit', { subject: 'Enough', description: 'a'.repeat(22), version: 0 }],
    ['reopen', { version: '-1' }],
    ['cancel', { key: 'other' }],
    ['verify', { state: 'wrong' }],
  ] as const)('rejects invalid %s submissions', (op, payload) => {
    expect(() => command({ key, ...payload }, op)).toThrow(BadRequestException);
  });
  it('canonicalizes the command before computing the retry fingerprint', () => {
    expect(command({ key, version: '1', city: '  Cairo ' }, 'profile')).toEqual(
      command({ city: 'Cairo', key, version: '1' }, 'profile'),
    );
  });
  const req = {
    originalUrl: '/customer/changes/verify',
    user: {
      kind: 'human',
      status: 'active',
      roles: ['user'],
      sub: 'auth0|test',
      issuer: 'issuer',
      userId: key,
    },
    applicationSessionId: 'one',
    headers: { authorization: 'Bearer tf1_' + 'a'.repeat(43) },
  } as unknown as Parameters<MutationController['verifyChange']>[0];
  const input = {
    key,
    browser: 'a'.repeat(43),
    state: 'b'.repeat(43),
    code: 'sample',
  };
  it.each([
    'different identity',
    'missing MFA',
    'expired',
    'different issuer',
    'missing ticket grant',
  ])('cancels step-up on %s', async (reason) => {
    const db = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([
          {
            result: {
              started: new Date().toISOString(),
              action: reason === 'missing ticket grant' ? 'reopen' : 'name',
              mfa: reason === 'missing MFA',
            },
          },
        ])
        .mockResolvedValueOnce([{ result: { state: 'cancelled' } }]),
    };
    const oidc = {
      exchange: jest.fn().mockResolvedValue({
        expiresAt: new Date(reason === 'expired' ? 0 : Date.now() + 60000),
        identity: {
          ...req.user,
          permissions: [],
          sub: reason === 'different identity' ? 'auth0|second' : req.user.sub,
          issuer: reason === 'different issuer' ? 'second' : 'issuer',
        },
      }),
    };
    const controller = new MutationController(
      db as never,
      oidc as never,
      {} as never,
    );
    await expect(controller.verifyChange(req, input)).rejects.toThrow(
      ForbiddenException,
    );
    expect(db.$queryRaw.mock.calls[1]).toContain('cancel');
  });
  it('fails closed on database outages', async () => {
    const controller = new MutationController(
      { $queryRaw: jest.fn().mockRejectedValue(new Error('private')) } as never,
      {} as never,
      { mutationKey: 'temporary-test-key' } as never,
    );
    await expect(controller.markAll(req, { key })).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
