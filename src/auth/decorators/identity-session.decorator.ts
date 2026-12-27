import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import type { IdentitySession } from '../../core/application/auth/ports/identity-challenge.port';
import { isAuthenticated } from '../types/authenticated-user.types';

// Bind the challenge to the exact bearer credential already verified by Passport.
// A token refresh during a challenge requires a fresh start.
export const CurrentIdentitySession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): IdentitySession => {
    const req = ctx.switchToHttp().getRequest<Request>();
    const bearer = /^Bearer\s+(\S+)$/i.exec(
      req.headers.authorization ?? '',
    )?.[1];
    if (!bearer || !isAuthenticated(req) || req.user.status !== 'active')
      throw new ForbiddenException();
    const { userId, issuer, sub } = req.user;
    return {
      userId,
      issuer,
      initiatingSubject: sub,
      sessionHash: createHash('sha256').update(bearer).digest('hex'),
    };
  },
);
