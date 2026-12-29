import { Role, Permission } from '../../../authorization/catalog';
import { ForbiddenException } from '@nestjs/common';
import {
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { RequestType } from '../../domain/routing/value-objects/request-type.vo';

export const routingRoles = ['admin', Role.SYSTEM_ADMIN] as const;
export const workloadReads = [
  Permission.CONSULTATION_READ,
  Permission.OPINION_READ,
  Permission.CASE_READ,
  Permission.CALL_READ,
  Permission.SERVICE_READ,
] as const;
type Action =
  | 'read'
  | 'create'
  | 'update'
  | 'activate'
  | 'delete'
  | 'test'
  | 'assign'
  | 'reassign'
  | 'workload'
  | 'statistics';

export function requireRouting(actor: AuthorizationActor, action: Action) {
  const roles =
    action === 'activate' || action === 'delete'
      ? [Role.SYSTEM_ADMIN]
      : routingRoles;
  requirePermission(actor, roles, 'routing:' + action);
  if (action === 'workload')
    for (const grant of workloadReads) requirePermission(actor, roles, grant);
}

// A service worker can only run automatic selection through the internal entry point.
export function requireAutomation(
  actor: AuthorizationActor,
  type: RequestType,
) {
  if (type !== RequestType.SERVICE) throw new ForbiddenException();
  requirePermission(actor, ['system'], Permission.ROUTING_AUTOMATE);
  requirePermission(actor, ['system'], Permission.SERVICE_ASSIGN);
}

export function requireDispatch(
  actor: AuthorizationActor,
  type: RequestType,
  reassign: boolean,
) {
  requireRouting(actor, reassign ? 'reassign' : 'assign');
  switch (type) {
    case RequestType.CONSULTATION:
      return requirePermission(
        actor,
        ['admin'],
        Permission.CONSULTATION_ASSIGN,
      );
    case RequestType.LEGAL_OPINION:
      return requirePermission(actor, ['admin'], Permission.OPINION_ASSIGN);
    case RequestType.LITIGATION:
      return requirePermission(
        actor,
        ['admin', 'platform'],
        Permission.CASE_ASSIGN,
      );
    case RequestType.CALL:
      return requirePermission(
        actor,
        [...routingRoles, 'platform'],
        Permission.CALL_ASSIGN,
      );
    case RequestType.SERVICE:
      return requirePermission(actor, routingRoles, Permission.SERVICE_ASSIGN);
    default:
      throw new ForbiddenException();
  }
}
