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
