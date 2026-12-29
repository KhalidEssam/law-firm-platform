import { Role, Permission } from '../../../authorization/catalog';
import { NotFoundException } from '@nestjs/common';
import {
  requireActiveActor,
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';

export type Actor = AuthorizationActor;
export const staff = ['admin', Role.SYSTEM_ADMIN] as const;
export const publisher = [Role.SYSTEM_ADMIN] as const;
type Operation =
  | 'notification:send'
  | 'notification:send-templated'
  | 'notification:dispatch'
  | 'template:read'
  | 'template:create'
  | 'template:update'
  | 'template:render'
  | 'template:activate'
  | 'template:delete';

export class NotificationAccessPolicy {
  static owner(actor: Actor, pathUserId?: string) {
    requireActiveActor(actor);
    if (pathUserId !== undefined && pathUserId !== actor.userId)
      throw new NotFoundException();
    return actor.userId;
  }
  static require(actor: Actor, operation: Operation) {
    const roles =
      operation === Permission.NOTIFICATION_DISPATCH
        ? ['system']
        : operation === Permission.TEMPLATE_ACTIVATE ||
            operation === Permission.TEMPLATE_DELETE
          ? publisher
          : staff;
    requirePermission(actor, roles, operation);
  }
}
