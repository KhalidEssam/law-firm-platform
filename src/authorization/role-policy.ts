import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { canonicalRole, localOnlyRoles, Role, type RoleName } from './catalog';
import {
  requirePermission,
  type AuthorizationActor,
} from '../core/application/auth/authorization-actor';

export type RoleOperation = 'assign' | 'remove' | 'sync';
export function requireOperator(
  actor: AuthorizationActor,
  target: string,
  operation: RoleOperation,
) {
  requirePermission(actor, [Role.SYSTEM_ADMIN], 'roles:' + operation);
  if (actor.userId === target)
    throw new ForbiddenException('Self-administration is prohibited');
}

export function humanRole(value: string): RoleName {
  const role = canonicalRole(value);
  if (!role) throw new BadRequestException('Unknown role');
  if (localOnlyRoles.includes(role))
    throw new ForbiddenException('Machine role');
  return role;
}

export function compareRoles(
  local: string[],
  remote: { id: string; name: string }[],
) {
  const assigned = new Set<RoleName>();
  const identifiers = new Set<string>();
  for (const item of remote) {
    const name = humanRole(item.name);
    if (!item.id?.trim() || identifiers.has(item.id) || assigned.has(name))
      throw new BadRequestException('Ambiguous remote roles');
    assigned.add(name);
    identifiers.add(item.id);
  }
  const expected = new Set(
    local.filter((name) => name !== Role.SYSTEM).map(humanRole),
  );
  return {
    missingInAuth0: [...expected].filter((n) => !assigned.has(n)).sort(),
    onlyInAuth0: [...assigned].filter((n) => !expected.has(n)).sort(),
  };
}
