import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../types/authenticated-user.types';
import { customerOnly } from './customer-policy';
import { CustomerWorkspace } from './customer-workspace';
import { deploymentMode, digest } from './session.config';

describe('Phase 7I-A customer policy', () => {
  const actor: AuthenticatedUser = {
    status: 'active',
    userId: 'self',
    issuer: 'issuer',
    sub: 'subject',
    kind: 'human',
    roles: ['user'],
    permissions: [],
  };
  const token = 'tf1_' + 'a'.repeat(43);
  const request = {
    user: actor,
    applicationSessionId: 'session',
    method: 'GET',
    originalUrl: '/customer/profile',
    headers: { authorization: 'Bearer ' + token, 'x-user-id': 'other' },
  } satisfies Parameters<CustomerWorkspace['profile']>[0];
  const values = {
    fullName: 'Test Reader',
    profession: 'Teacher',
    city: 'Cairo',
    emailVerified: true,
    mobileVerified: false,
  };
  const query = jest.fn();
  const workspace = new CustomerWorkspace({
    $queryRaw: query,
  } as unknown as PrismaService);
  beforeEach(() => {
    query.mockReset();
  });
  it('enables only the isolated read-only onboarding pilot', () => {
    const mode = {
      TARGET_DEPLOYMENT_MODE: 'local-isolated',
      TARGET_SESSION_MODE: 'isolated',
      TARGET_ONBOARDING_MODE: 'local',
      TARGET_OTP_PROVIDER: 'local',
      TARGET_CUSTOMER_MODE: 'read-only',
    };
    expect(deploymentMode(mode)).toBe('local-isolated');
    for (const alternative of [
      { TARGET_DEPLOYMENT_MODE: 'public-preview' },
      { TARGET_ONBOARDING_MODE: 'disabled', TARGET_OTP_PROVIDER: 'disabled' },
      { TARGET_CUSTOMER_MODE: 'write' },
    ])
      expect(() => deploymentMode({ ...mode, ...alternative })).toThrow();
    expect(() =>
      deploymentMode({ TARGET_CUSTOMER_MODE: 'read-only' }),
    ).toThrow();
  });
  it('allows baseline and additional customer-only roles independently of commercial grants', () => {
    for (const roles of [
      ['user'],
      ['user', 'subscriber'],
      ['client', 'user'],
      ['user', 'client', 'subscriber'],
    ])
      expect(customerOnly({ ...actor, roles })).toBe(true);
  });
  it.each<Partial<AuthenticatedUser>>([
    { status: 'pending' },
    { kind: 'service' },
    { roles: ['client'] },
    { roles: ['subscriber'] },
    { roles: ['user', 'admin'] },
    { roles: ['user', 'unknown'] },
    { roles: [] },
  ])('denies non-customer requests %j', async (override) => {
    const req = { ...request, user: { ...actor, ...override } };
    await expect(workspace.profile(req)).rejects.toMatchObject({ status: 403 });
    expect(await workspace.capabilities(req)).toEqual({
      dashboard: false,
      profile: false,
      editProfile: false,
    });
    expect(query).not.toHaveBeenCalled();
  });
  it('only uses server identity, session and credential digest and projects safe fields', async () => {
    query.mockResolvedValue([
      { ...values, activeSessions: 2, email: 'private', userId: 'hidden' },
    ]);
    expect(await workspace.capabilities(request)).toEqual({
      dashboard: true,
      profile: true,
      editProfile: false,
    });
    expect(await workspace.profile(request)).toEqual(values);
    expect(await workspace.dashboard(request)).toEqual({
      activeSessions: 2,
      fullName: values.fullName,
      emailVerified: true,
      mobileVerified: false,
    });
    expect(query).toHaveBeenCalledWith(
      expect.anything(),
      'session',
      'self',
      digest(token),
      'profile',
    );
    expect(JSON.stringify(query.mock.calls)).not.toContain(token);
  });
  it('rejects all selectors, writes and onboarding credentials', async () => {
    await expect(
      workspace.profile({ ...request, originalUrl: '/customer/profile?id=1' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      workspace.dashboard({ ...request, method: 'POST' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      workspace.dashboard({
        ...request,
        headers: { authorization: 'Bearer ob1_' + 'a'.repeat(43) },
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(query).not.toHaveBeenCalled();
  });
  it('fails closed on runtime drift, revoked access and database outage', async () => {
    query
      .mockResolvedValueOnce([{ ok: false }])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('private details'));
    await expect(workspace.onModuleInit()).rejects.toThrow(
      'Invalid customer workspace privileges',
    );
    await expect(workspace.dashboard(request)).rejects.toMatchObject({
      status: 403,
    });
    await expect(workspace.profile(request)).rejects.toMatchObject({
      status: 503,
      message: 'Customer workspace unavailable',
    });
  });
});
