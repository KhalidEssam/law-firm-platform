import { ForbiddenException } from '@nestjs/common';
import {
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { RequestType } from '../../domain/routing/value-objects/request-type.vo';

export const routingRoles = ['admin', 'system admin'] as const;
export const workloadReads = [
  'consultation:read',
  'opinion:read',
  'case:read',
  'call:read',
  'service:read',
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
      ? ['system admin']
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
  requirePermission(actor, ['system'], 'routing:automate');
  requirePermission(actor, ['system'], 'service:assign');
}

export function requireDispatch(
  actor: AuthorizationActor,
  type: RequestType,
  reassign: boolean,
) {
  requireRouting(actor, reassign ? 'reassign' : 'assign');
  switch (type) {
    case RequestType.CONSULTATION:
      return requirePermission(actor, ['admin'], 'consultation:assign');
    case RequestType.LEGAL_OPINION:
      return requirePermission(actor, ['admin'], 'opinion:assign');
    case RequestType.LITIGATION:
      return requirePermission(actor, ['admin', 'platform'], 'case:assign');
    case RequestType.CALL:
      return requirePermission(
        actor,
        [...routingRoles, 'platform'],
        'call:assign',
      );
    case RequestType.SERVICE:
      return requirePermission(actor, routingRoles, 'service:assign');
    default:
      throw new ForbiddenException();
  }
}
