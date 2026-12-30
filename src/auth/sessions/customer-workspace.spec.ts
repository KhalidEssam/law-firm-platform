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
    query
      .mockResolvedValueOnce([{ areas: [] }])
      .mockResolvedValue([
        { ...values, activeSessions: 2, email: 'private', userId: 'hidden' },
      ]);
    expect(await workspace.capabilities(request)).toEqual({
      dashboard: true,
      profile: true,
      membership: true,
      documents: true,
      billing: true,
      tickets: false,
      notifications: true,
      quotas: true,
      consultations: false,
      opinions: false,
      cases: false,
      calls: false,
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
  const client = {
    ...request,
    user: {
      ...actor,
      roles: ['user', 'subscriber', 'client'],
      permissions: ['opinion:read'],
    },
    originalUrl: '/customer/opinions',
  };
  it('requires the controller role as well as the delegated permission for history', async () => {
    for (const user of [
      { ...client.user, roles: ['user', 'subscriber'] },
      { ...client.user, permissions: [] },
    ]) {
      await expect(
        workspace.matters({ ...client, user }, 'opinions'),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(query).not.toHaveBeenCalled();
    query
      .mockResolvedValueOnce([{ areas: [] }])
      .mockResolvedValueOnce([{ areas: ['opinions'] }])
      .mockResolvedValue([{ data: null }]);
    expect((await workspace.capabilities(client)).opinions).toBe(false);
    expect((await workspace.capabilities(client)).opinions).toBe(true);
    await expect(workspace.matters(client, 'opinions')).rejects.toMatchObject({
      status: 403,
    });
  });
  it('rejects selectors, malformed identifiers and ambiguous pages before a query', async () => {
    for (const suffix of [
      '?userId=other',
      '?page=01',
      '?page=2&page=3',
      '?page=10000',
      '/id',
      '/../admin',
    ]) {
      await expect(
        workspace.matters(
          { ...client, originalUrl: client.originalUrl + suffix },
          'opinions',
          suffix.startsWith('/'),
        ),
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(query).not.toHaveBeenCalled();
  });
  it('bounds lists, hides private columns and gives a uniform missing detail response', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const item = {
      id,
      reference: 'A',
      status: 'pending',
      submittedAt: '2026-01-01T00:00:00',
      description: 'private',
    };
    query
      .mockResolvedValueOnce([{ data: Array(11).fill(item) }])
      .mockResolvedValueOnce([{ data: [] }]);
    const list = await workspace.matters(client, 'opinions');
    expect(list).toMatchObject({ page: 1, hasMore: true });
    expect('items' in list && list.items).toHaveLength(10);
    expect(JSON.stringify(list)).not.toContain('private');
    await expect(
      workspace.matters(
        { ...client, originalUrl: client.originalUrl + '/' + id },
        'opinions',
        true,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
  describe('Phase 7I-C customer records', () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const req = {
      ...request,
      user: { ...actor, permissions: ['read:support-tickets'] },
    };
    const sections = [
      'documents',
      'invoices',
      'transactions',
      'refunds',
      'disputes',
      'notifications',
      'tickets',
    ] as const;
    it.each(sections)(
      'binds %s page and detail reads to this credential',
      async (section) => {
        const item = { section, id };
        const data = { items: [item], totals: [], unread: null };
        query
          .mockResolvedValueOnce([
            { data: { ...data, items: Array(11).fill(item) } },
          ])
          .mockResolvedValueOnce([{ data }]);
        const url = '/customer/' + section;
        const page = await workspace.records(
          { ...req, originalUrl: url + '?page=2' },
          section,
        );
        expect(page).toMatchObject({ page: 2, hasMore: true });
        expect('items' in page && page.items).toHaveLength(10);
        expect(query).toHaveBeenCalledWith(
          expect.anything(),
          'session',
          'self',
          digest(token),
          section,
          null,
          2,
        );
        await expect(
          workspace.records(
            { ...req, originalUrl: url + '/' + id },
            section,
            true,
          ),
        ).resolves.toEqual(item);
        expect(query).toHaveBeenCalledWith(
          expect.anything(),
          'session',
          'self',
          digest(token),
          section,
          id,
          1,
        );
      },
    );
    it.each(sections)(
      'denies selectors, writes and revoked %s access',
      async (section) => {
        const url = '/customer/' + section;
        for (const originalUrl of [
          url + '?userId=other',
          url + '?page=2&page=3',
          url + '?page=0',
          url + '?page=10000',
          url + '/bad',
        ])
          await expect(
            workspace.records({ ...req, originalUrl }, section),
          ).rejects.toMatchObject({ status: 400 });
        await expect(
          workspace.records(
            { ...req, originalUrl: url, method: 'POST' },
            section,
          ),
        ).rejects.toMatchObject({ status: 400 });
        expect(query).not.toHaveBeenCalled();
        query
          .mockResolvedValueOnce([{ data: null }])
          .mockResolvedValueOnce([{ data: { items: [] } }]);
        await expect(
          workspace.records({ ...req, originalUrl: url }, section),
        ).rejects.toMatchObject({ status: 403 });
        await expect(
          workspace.records(
            { ...req, originalUrl: url + '/' + id },
            section,
            true,
          ),
        ).rejects.toMatchObject({ status: 404 });
      },
    );
    it('denies support without the delegated grant and rejects privileged identities', async () => {
      await expect(
        workspace.records(
          { ...request, originalUrl: '/customer/tickets' },
          'tickets',
        ),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        workspace.records(
          {
            ...req,
            user: { ...actor, roles: ['user', 'admin'] },
            originalUrl: '/customer/documents',
          },
          'documents',
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(query).not.toHaveBeenCalled();
    });
    it('fails closed on unexpected record types and database errors', async () => {
      const r = { ...req, originalUrl: '/customer/notifications' };
      query
        .mockResolvedValueOnce([
          { data: { items: [{ id, section: 'transactions' }] } },
        ])
        .mockRejectedValueOnce(new Error('private'));
      for (let i = 0; i < 2; i++)
        await expect(
          workspace.records(r, 'notifications'),
        ).rejects.toMatchObject({
          status: 503,
          message: 'Customer workspace unavailable',
        });
    });
  });
});
