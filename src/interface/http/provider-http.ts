import type { RoleName, PermissionName } from '../../authorization/catalog';
import { requestPipe } from '../../common/request-pipe';
import { applyDecorators, Body, Query, type Type } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';

export const Allow = (roles: RoleName[], grant: PermissionName) =>
  applyDecorators(Roles(...roles), Permissions(grant));
// Readonly<T> reflects as Object. Bind the concrete DTO explicitly.
export const Payload = (dto: Type) => Body(requestPipe(dto));
export const Filters = (dto: Type) => Query(requestPipe(dto));
