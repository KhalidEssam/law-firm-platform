import {
  applyDecorators,
  Body,
  Query,
  ValidationPipe,
  type Type,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';

export const Allow = (roles: string[], grant: string) =>
  applyDecorators(Roles(...roles), Permissions(grant));
// Keep the reflected parameter type Readonly<T> so the global implicit converter
// cannot convert JSON strings (especially "false") before strict validation.
const strict = (expectedType: Type) =>
  new ValidationPipe({
    expectedType,
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transformOptions: { enableImplicitConversion: false },
  });
export const Payload = (dto: Type) => Body(strict(dto));
export const Filters = (dto: Type) => Query(strict(dto));
