import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { provisioningManifest } from '../../src/authorization/catalog/validate';
import {
  array,
  audience,
  check,
  object,
  pages,
  resource,
  string,
  tenant,
  testClient,
  type Request,
} from './provision-api';

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function reviewed(
  input: unknown = JSON.parse(
    readFileSync(
      join(__dirname, '../../docs/auth0-phase4.review.json'),
      'utf8',
    ),
  ),
) {
  const m = provisioningManifest();
  check(
    m.tenant === tenant &&
      m.audience === audience &&
      m.catalogVersion === 1 &&
      m.permissions.length === 145 &&
      m.roles.length === 18 &&
      m.roles.flatMap((r) => r.permissions).length === 392 &&
      [...m.permissions, ...m.roles].every((x) => x.description.trim()) &&
      digest(m) === digest(input) &&
      digest(m) ===
        '164338de2fbd8f782116cce8da65fcc33054c307dca0c75176d4e41ed0d9cd10',
    'Catalog differs from Phase 4 review',
  );
  return m;
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, 'en');
export const testGrant = 'cgr_k3QbYSeZD0iQ5JQ1';
async function settings(get: Request) {
  const api = object(await get(resource));
  check(
    api.id === resource.split('/')[1] &&
      api.identifier === audience &&
      api.name === 'Target firm LLC API (Development)',
    'Unexpected API',
  );
  const policy = object(api.subject_type_authorization);
  check(
    api.signing_alg === 'RS256' &&
      api.enforce_policies === true &&
      api.token_dialect === 'access_token_authz' &&
      ['user', 'client'].every(
        (k) => object(policy[k]).policy === 'require_client_grant',
      ) &&
      (policy.anonymous_user === undefined ||
        ['deny_all', 'require_client_grant'].includes(
          string(object(policy.anonymous_user).policy),
        )),
    'Unexpected authorization settings',
  );
  // The development API omits scopes for the empty collection.
  const scopes = array(api.scopes === undefined ? [] : api.scopes)
    .map((item) => {
      const s = object(item);
      return { value: string(s.value), description: string(s.description) };
    })
    .sort((a, b) => a.value.localeCompare(b.value, 'en'));
  const grants = await pages(
    get,
    'client-grants?audience=' + encodeURIComponent(audience),
  );
  // The existing test grant was checked in the dashboard. Auth0 omits false allow_all_scopes.
  check(grants.length === 1, 'Unexpected application grants');
  const g = object(grants[0]);
  check(
    g.id === testGrant &&
      g.audience === audience &&
      g.client_id === testClient &&
      g.subject_type === 'client' &&
      (g.allow_all_scopes === false || g.allow_all_scopes === undefined) &&
      array(g.scope).length === 0 &&
      !g.default_for,
    'Unexpected test application access',
  );
  return {
    tenant,
    audience,
    resource,
    scopes,
    grant: g.id,
    grantDigest: digest(g),
    settingsDigest: digest([
      api.signing_alg,
      api.token_dialect,
      api.enforce_policies,
      policy,
      api.token_lifetime,
      api.token_lifetime_for_web,
      api.allow_offline_access,
    ]),
  };
}

function identity(raw: unknown) {
  const r = object(raw);
  const id = string(r.id);
  check(
    /^rol_[a-zA-Z0-9_-]+$/.test(id) &&
      !r.owner_id &&
      (r.type === undefined || r.type === 'tenant'),
    'Unexpected role type or ID',
  );
  return { id, name: string(r.name), description: string(r.description) };
}

async function detail(get: Request, id: string) {
  const base = 'roles/' + id;
  const permissions = (await pages(get, base + '/permissions'))
    .map((raw) => {
      const p = object(raw);
      check(
        p.resource_server_identifier === audience,
        'Cross-API role permission',
      );
      return string(p.permission_name);
    })
    .sort();
  // One result is sufficient to block. Never store user or group records.
  const users = array(await get(base + '/users?per_page=1'));
  const groups = object(await get(base + '/groups?take=1'));
  return {
    permissions,
    assigned: !!(users.length || array(groups.groups).length || groups.next),
  };
}
export async function inventory(get: Request) {
  const api = await settings(get);
  const roles: (ReturnType<typeof identity> &
    Awaited<ReturnType<typeof detail>>)[] = [];
  for (const r of (await pages(get, 'roles')).map(identity).sort(byName)) {
    roles.push({ ...r, ...(await detail(get, r.id)) });
  }
  return { ...api, roles };
}
type Inventory = Awaited<ReturnType<typeof inventory>>;
export function plan(before: Inventory) {
  const m = reviewed();
  const conflicts: string[] = [];
  const found = new Set<string>();
  for (const s of before.scopes) {
    const expected = m.permissions.find((p) => p.value === s.value);
    if (
      !expected ||
      found.has(s.value) ||
      expected.description !== s.description
    )
      conflicts.push(
        'Unexpected, duplicate or conflicting permission ' + s.value,
      );
    found.add(s.value);
  }
  const names = new Set<string>(),
    ids = new Set<string>();
  for (const r of before.roles) {
    const expected = m.roles.find((role) => role.name === r.name);
    if (
      !expected ||
      names.has(r.name) ||
      ids.has(r.id) ||
      r.description !== expected.description
    )
      conflicts.push('Unexpected, duplicate or conflicting role ' + r.name);
    if (r.assigned) conflicts.push('Assigned role ' + r.name);
    if (
      new Set(r.permissions).size !== r.permissions.length ||
      r.permissions.some(
        (p) => !found.has(p) || !expected?.permissions.some((x) => x === p),
      )
    )
      conflicts.push('Unexpected or duplicate mapping ' + r.name);
    names.add(r.name);
    ids.add(r.id);
  }
  const scopes = m.permissions.filter((p) => !found.has(p.value));
  const roles = m.roles
    .filter((r) => !names.has(r.name))
    .map(({ name, description }) => ({ name, description }));
  const mappings = m.roles
    .map((r) => {
      const old = before.roles.find((x) => x.name === r.name);
      return {
        name: r.name,
        permissions: r.permissions.filter((p) => !old?.permissions.includes(p)),
      };
    })
    .filter((x) => x.permissions.length);
  const counts = {
    scopes: scopes.length,
    roles: roles.length,
    mappings: mappings.flatMap((r) => r.permissions).length,
  };
  return {
    manifest: digest(m),
    before,
    conflicts,
    scopes,
    roles,
    mappings,
    counts,
  };
}
type Plan = ReturnType<typeof plan>;
export function verify(result: Plan) {
  check(
    !result.conflicts.length &&
      Object.values(result.counts).every((n) => n === 0),
    'Incomplete or conflicting catalog',
  );
}

export async function apply(
  request: Request,
  approved: string,
  journal: (entry: object) => void,
) {
  // Always compute writes from the current API response and checked-in catalog.
  const current = plan(await inventory(request));
  check(
    !current.conflicts.length && digest(current) === approved,
    'Blocked or stale approval. Make a new plan',
  );
  const { before, scopes, roles, mappings } = current;
  const { roles: existing, ...original } = before;
  const ids = new Map(existing.map((r) => [r.name, r.id]));
  const expected = {
    ...original,
    scopes: [...original.scopes, ...scopes].sort((a, b) =>
      a.value.localeCompare(b.value, 'en'),
    ),
  };
  const assertApi = async (want: typeof original) =>
    check(
      digest(await settings(request)) === digest(want),
      'API or client grant changed. Stop and replan',
    );
  await assertApi(original);
  if (scopes.length) {
    journal({ start: 'scopes', count: scopes.length });
    await request(resource, 'PATCH', { scopes: expected.scopes });
    await assertApi(expected);
    journal({ verified: 'scopes', count: expected.scopes.length });
  }
  for (const role of roles) {
    journal({ start: 'create', name: role.name });
    const created = identity(await request('roles', 'POST', role));
    check(
      created.name === role.name &&
        created.description === role.description &&
        ![...ids.values()].includes(created.id),
      'Unexpected created role',
    );
    ids.set(role.name, created.id);
    journal({ created: role.name, id: created.id });
  }
  const rank = (name: string) =>
    name === 'system_admin' ? 2 : name.includes('admin') ? 1 : 0;
  for (const { name, permissions } of mappings.sort(
    (a, b) => rank(a.name) - rank(b.name),
  )) {
    const id = string(ids.get(name));
    const path = 'roles/' + id;
    const want = reviewed().roles.find((r) => r.name === name)!;
    const allowed = [
      ...(existing.find((r) => r.name === name)?.permissions ?? []),
    ];
    const checkRole = async () => {
      const info = identity(await request(path));
      const state = await detail(request, id);
      check(
        info.name === name &&
          info.id === id &&
          info.description === want.description &&
          !state.assigned &&
          digest(state.permissions) === digest(allowed.sort()),
        'Role changed or assigned. Stop and replan ' + name,
      );
    };
    await checkRole();
    for (let i = 0; i < permissions.length; i += 50) {
      const batch = permissions.slice(i, i + 50);
      journal({ start: 'map', name, id, batch });
      await request(path + '/permissions', 'POST', {
        permissions: batch.map((permission_name) => ({
          resource_server_identifier: audience,
          permission_name,
        })),
      });
      allowed.push(...batch);
      await checkRole();
      journal({ verified: name, id, total: allowed.length });
    }
  }
  const after = plan(await inventory(request));
  verify(after);
  check(
    after.before.roles.every((r) => ids.get(r.name) === r.id),
    'Role ID changed',
  );
  await assertApi(expected);
  return after;
}
