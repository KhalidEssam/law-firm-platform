import {
  requirePermission,
  type AuthorizationActor,
} from '../../auth/authorization-actor';
// There is no organization key on a consultation. A manager role cannot establish scope.
export function requireAssignment(actor: AuthorizationActor) {
  requirePermission(actor, ['admin'], 'consultation:assign');
}
