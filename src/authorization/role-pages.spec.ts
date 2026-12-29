import { Auth0Service } from '../infrastructure/persistence/auth0/auth0.service';

describe('Management API role snapshots', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      AUTH0_DOMAIN: 'https://tenant.invalid',
      AUTH0_MANAGEMENT_AUDIENCE: 'https://tenant.invalid/api/v2/',
      AUTH0_CLIENT_ID: 'fixture',
      AUTH0_CLIENT_SECRET: 'fixture',
    };
  });
  afterEach(() => {
    process.env = env;
    jest.restoreAllMocks();
  });
  function fixture() {
    return jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('Unexpected request'))
      .mockResolvedValueOnce(
        Response.json({ access_token: 'test', expires_in: 3600 }),
      );
  }
  it('retrieves complete pages before comparing user roles', async () => {
    const first = Array.from({ length: 50 }, (_, i) => ({
      id: 'r' + i,
      name: 'role' + i,
    }));
    const last = { id: 'last', name: 'user' };
    const fetch = fixture()
      .mockResolvedValueOnce(
        Response.json({ roles: first, start: 0, total: 51 }),
      )
      .mockResolvedValueOnce(
        Response.json({ roles: [last], start: 50, total: 51 }),
      );
    expect(await new Auth0Service().getUserRoles('auth0|fixture')).toEqual([
      ...first,
      last,
    ]);
    expect(fetch.mock.calls[2][0]).toContain(
      '/users/auth0%7Cfixture/roles?page=1&per_page=50&include_totals=true',
    );
  });
  it('coalesces simultaneous renewals and bounds read retries', async () => {
    const page = () => Response.json({ roles: [], start: 0, total: 0 });
    const fetch = fixture()
      .mockResolvedValueOnce(new Response('temporary', { status: 503 }))
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(page());
    const service = new Auth0Service();
    await Promise.all([service.getRoles(), service.getRoles()]);
    expect(
      fetch.mock.calls.filter(([, options]) => options?.method === 'POST'),
    ).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const [, init] of fetch.mock.calls) {
      expect(init?.redirect).toBe('error');
      expect(init?.signal).toBeDefined();
    }
  });
  it('does not expose upstream errors or retry writes', async () => {
    process.env.AUTH0_ROLE_WRITES_ENABLED = 'true';
    const fetch = fixture().mockResolvedValueOnce(
      new Response('sensitive body', { status: 503 }),
    );
    await expect(
      new Auth0Service().assignRole('auth0|one', 'r'),
    ).rejects.toThrow(/^Management API request failed$/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('keeps writes disabled by default', async () => {
    const fetch = fixture();
    delete process.env.AUTH0_ROLE_WRITES_ENABLED;
    await expect(
      new Auth0Service().removeRole('auth0|one', 'r'),
    ).rejects.toThrow('disabled');
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    { roles: [], start: 0, total: 1 },
    {
      roles: [
        { id: 'one', name: 'admin' },
        { id: 'one', name: 'user' },
      ],
      start: 0,
      total: 2,
    },
    { roles: [], start: 1, total: 1 },
  ])('rejects incomplete or duplicate snapshots', async (result) => {
    fixture().mockResolvedValueOnce(Response.json(result));
    await expect(new Auth0Service().getRoles()).rejects.toThrow(/role/);
  });
  it('does not request a management token with missing configuration', async () => {
    const spy = fixture();
    delete process.env.AUTH0_MANAGEMENT_AUDIENCE;
    await expect(new Auth0Service().getRoles()).rejects.toThrow(
      'configuration',
    );
    expect(spy).not.toHaveBeenCalled();
  });
});
