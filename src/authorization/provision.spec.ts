import {
  apply,
  digest,
  inventory,
  plan,
  reviewed,
  testGrant,
  verify,
} from '../../scripts/auth0/provision-catalog';
import {
  audience,
  connect,
  resource,
  rights,
  tenant,
  testClient,
  type Request,
} from '../../scripts/auth0/provision-api';

function fixture() {
  const api = {
    id: resource.split('/')[1],
    identifier: audience,
    name: 'Target firm LLC API (Development)',
    signing_alg: 'RS256',
    enforce_policies: true,
    token_dialect: 'access_token_authz',
    subject_type_authorization: {
      user: { policy: 'require_client_grant' },
      client: { policy: 'require_client_grant' },
    },
    scopes: [] as { value: string; description: string }[],
  };
  const grant = {
    id: testGrant,
    client_id: testClient,
    audience,
    scope: [] as string[],
    subject_type: 'client',
    allow_all_scopes: false,
  };
  const roles: { id: string; name: string; description: string }[] = [];
  const mappings = new Map<
    string,
    { resource_server_identifier: string; permission_name: string }[]
  >();
  const writes: string[] = [];
  const assignments = { users: [] as string[], groups: [] as string[] };
  const request: Request = (path, method, body) => {
    const url = new URL('https://example.test/' + path);
    const [kind, id, action] = url.pathname.slice(1).split('/');
    const start = Number(url.searchParams.get('page')) * 50;
    if (method) writes.push(method + ' ' + url.pathname);
    if (path === resource) {
      if (method) Object.assign(api, body);
      return Promise.resolve(api);
    }
    if (kind === 'client-grants') return Promise.resolve([grant]);
    if (kind !== 'roles') throw new Error(path);
    if (!id) {
      if (!method) return Promise.resolve(roles.slice(start, start + 50));
      const role = {
        ...(body as { name: string; description: string }),
        id: 'rol_' + roles.length,
      };
      roles.push(role);
      mappings.set(role.id, []);
      return Promise.resolve(role);
    }
    if (action === 'users') return Promise.resolve(assignments.users);
    if (action === 'groups')
      return Promise.resolve({ groups: assignments.groups });
    if (action === 'permissions') {
      const permissions = mappings.get(id)!;
      if (method) {
        const batch = (body as { permissions: typeof permissions }).permissions;
        expect(batch.length).toBeLessThanOrEqual(50);
        permissions.push(...batch);
      }
      return Promise.resolve(permissions.slice(start, start + 50));
    }
    return Promise.resolve(roles.find((r) => r.id === id));
  };
  return {
    api,
    grant,
    roles,
    mappings,
    writes,
    assignments,
    request,
    snapshot: async () => plan(await inventory(request)),
  };
}
describe('Auth0 Phase 4', () => {
  it('checks the reviewed catalog and excludes aliases, duplicate identifiers and machine permissions', () => {
    const m = reviewed();
    expect(() => reviewed({ ...m, tenant: 'another' })).toThrow();
    expect(() =>
      reviewed({ ...m, permissions: [...m.permissions, m.permissions[0]] }),
    ).toThrow();
    expect(() =>
      reviewed({ ...m, roles: [...m.roles, { name: 'system admin' }] }),
    ).toThrow();
    expect(
      m.roles.every(
        (r) =>
          !r.permissions.some((p) => m.excluded.machinePermissions.includes(p)),
      ),
    ).toBe(true);
  });
  it('performs a read-only dry run, preserves scopes, paginates, grants only approved pairs and converges', async () => {
    const f = fixture();
    f.api.scopes.push(reviewed().permissions[0]);
    const before = await f.snapshot();
    expect(before.counts).toEqual({ scopes: 144, roles: 18, mappings: 392 });
    expect(f.writes).toEqual([]);
    expect(() => verify(before)).toThrow();
    const log = jest.fn();
    const after = await apply(f.request, digest(before), log);
    verify(after);
    expect(f.api.scopes).toHaveLength(145);
    for (const r of reviewed().roles) {
      const actual = after.before.roles.find((x) => x.name === r.name);
      expect(actual?.permissions).toEqual([...r.permissions].sort());
    }
    expect(log).toHaveBeenLastCalledWith(
      expect.objectContaining({ verified: 'system_admin', total: 124 }),
    );
    f.writes.length = 0;
    await apply(f.request, digest(after), log);
    expect(f.writes).toEqual([]);
  });
  it.each([
    'alias',
    'system',
    'duplicate',
    'assignment',
    'group',
    'elevated',
    'unexpected scope',
    'wrong description',
  ])('blocks %s without writing', async (scenario) => {
    const f = fixture();
    const { name, description } = reviewed().roles[0];
    const role = { name: String(name), description, id: 'rol_test' };
    f.roles.push(role);
    f.mappings.set(role.id, []);
    if (scenario === 'alias') role.name = 'system admin';
    if (scenario === 'system') role.name = 'system';
    if (scenario === 'duplicate') f.roles.push(role);
    if (scenario === 'assignment') f.assignments.users.push('sensitive');
    if (scenario === 'group') f.assignments.groups.push('sensitive');
    if (scenario === 'elevated')
      f.mappings.get(role.id)!.push({
        resource_server_identifier: audience,
        permission_name: 'roles:assign',
      });
    if (scenario === 'unexpected scope')
      f.api.scopes.push({ value: 'foo:bar', description: 'legacy' });
    if (scenario === 'wrong description') role.description = 'different';
    const p = await f.snapshot();
    expect(p.conflicts.length).toBeGreaterThan(0);
    expect(JSON.stringify(p)).not.toContain('sensitive');
    await expect(apply(f.request, digest(p), jest.fn())).rejects.toThrow();
    expect(f.writes).toEqual([]);
  });
  it.each(['audience', 'wildcard', 'scope', 'RBAC', 'client', 'delegation'])(
    'rejects changed %s',
    async (scenario) => {
      const f = fixture();
      if (scenario === 'audience') f.api.identifier = 'management';
      if (scenario === 'wildcard') f.grant.allow_all_scopes = true;
      if (scenario === 'scope') f.grant.scope.push('read:users');
      if (scenario === 'RBAC') f.api.enforce_policies = false;
      if (scenario === 'client') f.grant.client_id = 'replacement';
      if (scenario === 'delegation')
        f.api.subject_type_authorization.user.policy = 'allow_all';
      await expect(f.snapshot()).rejects.toThrow();
    },
  );
  it('requires a fresh approval after drift or an ambiguous write, then resumes without repeating successful operations', async () => {
    const f = fixture();
    const sha = digest(await f.snapshot());
    const interrupted: Request = async (path, method, body) => {
      const result = await f.request(path, method, body);
      if (method && path.endsWith('/permissions')) throw new Error('timeout');
      return result;
    };
    await expect(apply(interrupted, sha, jest.fn())).rejects.toThrow('timeout');
    const count = f.writes.length;
    await expect(apply(f.request, sha, jest.fn())).rejects.toThrow('stale');
    expect(f.writes).toHaveLength(count);
    const next = await f.snapshot();
    expect(next.counts.mappings).toBe(384);
    verify(await apply(f.request, digest(next), jest.fn()));
    expect(
      f.writes.filter((w) => w.includes('rol_0/permissions')),
    ).toHaveLength(1);
  });
  it('refuses changes between planning and the scope patch', async () => {
    const f = fixture();
    const sha = digest(await f.snapshot());
    let reads = 0;
    const race: Request = (path, ...args) => {
      if (path === resource && ++reads === 2)
        f.api.scopes.push(reviewed().permissions[0]);
      return f.request(path, ...args);
    };
    await expect(apply(race, sha, jest.fn())).rejects.toThrow('replan');
    expect(f.writes).toEqual([]);
  });
  const env = {
    AUTH0_DOMAIN: tenant,
    AUTH0_CLIENT_ID: 'temp',
    AUTH0_PHASE4_EXPECTED_CLIENT: 'temp',
    AUTH0_CLIENT_SECRET: 'test',
  };
  it('rejects a different issuer and runtime clients before token exchange', async () => {
    const transport = jest.fn();
    await expect(
      connect({ ...env, AUTH0_DOMAIN: 'elsewhere' }, true, transport),
    ).rejects.toThrow();
    await expect(
      connect(
        {
          ...env,
          AUTH0_CLIENT_ID: testClient,
          AUTH0_PHASE4_EXPECTED_CLIENT: testClient,
        },
        true,
        transport,
      ),
    ).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it.each(['read:role_members', 'read:group_roles'])(
    'rejects missing %s before catalog writes',
    async (missing) => {
      const transport = jest.fn().mockResolvedValueOnce(
        Response.json({
          access_token: 'fixture',
          scope: rights.filter((x) => x !== missing).join(' '),
        }),
      );
      await expect(connect(env, true, transport)).rejects.toThrow(
        'Unexpected Management API grants',
      );
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
  it('refuses cross-API assignments even if permission names match', async () => {
    const f = fixture();
    const { name, description, permissions } = reviewed().roles[0];
    f.roles.push({ id: 'rol_test', name, description });
    f.mappings.set('rol_test', [
      {
        resource_server_identifier: 'another',
        permission_name: permissions[0],
      },
    ]);
    await expect(f.snapshot()).rejects.toThrow('Cross-API');
  });
  it('stops before mapping when a membership check fails after creation', async () => {
    const f = fixture();
    const sha = digest(await f.snapshot());
    const denied: Request = (path, ...args) =>
      path.includes('/users?')
        ? Promise.reject(new Error('403'))
        : f.request(path, ...args);
    await expect(apply(denied, sha, jest.fn())).rejects.toThrow('403');
    expect((await f.snapshot()).counts).toEqual({
      roles: 0,
      scopes: 0,
      mappings: 392,
    });
  });
  it('rejects user assignments, grants and API configuration on other resources', async () => {
    const transport = jest
      .fn()
      .mockResolvedValueOnce(
        Response.json({ access_token: 'fixture', scope: rights.join(' ') }),
      );
    const send = await connect(env, true, transport);
    await expect(send('roles/rol_test/users', 'POST')).rejects.toThrow();
    await expect(send('client-grants', 'POST')).rejects.toThrow();
    await expect(send('resource-servers/other', 'PATCH')).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it('backs off on rate limits, forbids writes during planning and prevents redirects', async () => {
    const transport = jest
      .fn()
      .mockResolvedValueOnce(
        Response.json({ access_token: 'fixture', scope: rights.join(' ') }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(Response.json([]));
    const pause = jest.fn();
    const get = await connect(env, false, transport, pause);
    await expect(get('roles')).resolves.toEqual([]);
    expect(pause).toHaveBeenCalledWith(500);
    await expect(get(resource, 'PATCH')).rejects.toThrow();
    expect(transport).toHaveBeenCalledWith(
      'https://' + tenant + '/api/v2/roles',
      expect.objectContaining({ redirect: 'error' }),
    );
  });
});
