import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../../auth/types/authenticated-user.types';

export type AuthorizationActor = Pick<
  AuthenticatedUser,
  'userId' | 'roles' | 'permissions' | 'status'
>;

export function requireActiveActor(actor: AuthorizationActor): void {
  if (
    actor?.status !== 'active' ||
    !actor.userId?.trim() ||
    !Array.isArray(actor.roles) ||
    !Array.isArray(actor.permissions)
  ) {
    throw new ForbiddenException();
  }
}

export function hasPermission(
  actor: AuthorizationActor,
  roles: readonly string[],
  permission: string,
): boolean {
  requireActiveActor(actor);
  return (
    roles.some((role) => actor.roles.includes(role)) &&
    actor.permissions.includes(permission)
  );
}

export function requirePermission(
  actor: AuthorizationActor,
  roles: readonly string[],
  permission: string,
): void {
  if (!hasPermission(actor, roles, permission)) throw new ForbiddenException();
}
