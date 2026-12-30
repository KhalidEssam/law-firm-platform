import { Role } from '../../authorization/catalog';
import type { AuthenticatedUser } from '../types/authenticated-user.types';

// Self-service is independent of purchase rights. Never infer client or
// subscriber status from an approved account or from an active membership.
export const customerRoleNames: ReadonlySet<string> = new Set([
  Role.USER,
  Role.CLIENT,
  Role.SUBSCRIBER,
]);
export function customerOnly(actor: AuthenticatedUser) {
  return (
    actor.kind === 'human' &&
    actor.status === 'active' &&
    actor.roles.includes(Role.USER) &&
    actor.roles.every((role) => customerRoleNames.has(role))
  );
}

export const serviceReads = {
  consultations: ['subscriber', 'consultation:read'],
  opinions: ['client', 'opinion:read'],
  cases: ['subscriber', 'case:read'],
  calls: ['subscriber', 'call:read'],
} as const;
export type Area = keyof typeof serviceReads;
export const workspaceScopes = Object.values(serviceReads).map(
  ([, permission]) => permission,
);
export function canRead(actor: AuthenticatedUser, area: Area) {
  const [role, permission] = serviceReads[area];
  return (
    customerOnly(actor) &&
    actor.roles.includes(role) &&
    actor.permissions.includes(permission)
  );
}
