import {
  Role,
  Permission,
  roles,
  permissions,
  rolePermissions,
  aliases,
  localOnlyRoles,
  catalogVersion,
  machinePermissions,
  type RoleName,
} from './index';

function exact(label: string, actual: string[], expected: string[]) {
  const seen = new Set(actual);
  if (
    seen.size !== actual.length ||
    seen.size !== expected.length ||
    expected.some((x) => !seen.has(x))
  )
    throw new Error('Invalid or duplicate ' + label);
}

export function validateCatalog() {
  const names = Object.values(Role);
  const scopes = Object.values(Permission);
  exact(
    'roles',
    roles.map((r) => r.name),
    names,
  );
  exact(
    'permissions',
    permissions.map((p) => p.name),
    scopes,
  );
  exact('role mappings', Object.keys(rolePermissions), names);
  if (
    names.some((n) => !/^[a-z][a-z0-9_]*$/.test(n)) ||
    scopes.some((n) => !/^[a-z0-9_-]+(:[a-z0-9_-]+)+$/.test(n))
  )
    throw new Error('Invalid catalog identifier');
  for (const [alias, name] of aliases)
    if (
      !names.includes(name) ||
      alias !== name.replaceAll('_', ' ') ||
      alias === name
    )
      throw new Error('Invalid role alias');
  const assigned = new Set<string>();
  for (const name of names) {
    const grants = rolePermissions[name];
    if (
      new Set(grants).size !== grants.length ||
      grants.some((p) => !scopes.includes(p))
    )
      throw new Error('Invalid grant for ' + name);
    for (const grant of grants) {
      if (!localOnlyRoles.includes(name) && machinePermissions.includes(grant))
        throw new Error('Machine privilege assigned to human role');
      if (
        ['roles:assign', 'roles:remove', 'roles:sync'].includes(grant) &&
        name !== Role.SYSTEM_ADMIN
      )
        throw new Error('Unauthorized role administration');
      assigned.add(grant);
    }
  }
  if (scopes.some((x) => !assigned.has(x)))
    throw new Error(
      'Unassigned permission ' +
        scopes.filter((x) => !assigned.has(x)).join(','),
    );
}

// This is a review artifact only. It never contacts a tenant.
export function provisioningManifest() {
  validateCatalog();
  const human = roles.filter((r) => !localOnlyRoles.includes(r.name));
  return {
    catalogVersion,
    tenant: 'rwaq.eu.auth0.com',
    audience: 'urn:target-firm:api',
    permissions: permissions
      .filter((p) => !machinePermissions.includes(p.name))
      .map((p) => ({ value: p.name, description: p.description })),
    roles: human.map((r) => ({ ...r, permissions: rolePermissions[r.name] })),
    excluded: { localOnlyRoles, machinePermissions },
  };
}

export function validateHandler(
  route: string,
  allowed: readonly string[],
  required: readonly string[],
) {
  const names = Object.values<string>(Role);
  if (
    allowed.some((r) => !names.includes(r)) ||
    required.some((p) => !Object.values<string>(Permission).includes(p))
  )
    throw new Error('Unknown role or permission on ' + route);
  if (
    !(allowed.length ? allowed : names).some((r) =>
      required.every((p) =>
        rolePermissions[r as RoleName].some((g) => g === p),
      ),
    )
  )
    throw new Error('No catalog role can satisfy ' + route);
}
