import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  isAuthenticated,
  type AuthenticatedUser,
} from '../types/authenticated-user.types';

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<Request>();
    if (!isAuthenticated(request)) throw new ForbiddenException();
    return data ? request.user[data] : request.user;
  },
);
