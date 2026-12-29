import { canonicalRoles, isPermission } from '../authorization/catalog';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import * as jwksRsa from 'jwks-rsa';
import { ResolveAuthenticatedUserUseCase } from '../core/application/auth/use-cases/resolve-authenticated-user.use-case';
import type {
  JwtPayload,
  RequestPrincipal,
} from './types/authenticated-user.types';

function readStrings(value: unknown): string[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === 'string')
  ) {
    throw new UnauthorizedException();
  }
  return value;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly resolveUser: ResolveAuthenticatedUserUseCase) {
    const domain = process.env.AUTH0_DOMAIN?.trim().replace(/\/+$/, '');
    const audience = process.env.AUTH0_AUDIENCE?.trim();
    if (!domain || !audience) {
      throw new Error('AUTH0_DOMAIN and AUTH0_AUDIENCE are required');
    }
    super({
      secretOrKeyProvider: jwksRsa.passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksUri: `${domain}/.well-known/jwks.json`,
      }),
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      audience,
      issuer: `${domain}/`,
      algorithms: ['RS256'],
    });
  }

  validate(payload: JwtPayload): Promise<RequestPrincipal> {
    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      throw new UnauthorizedException();
    }
    return this.resolveUser.execute({
      sub: payload.sub,
      issuedAt: payload.iat,
      sessionStartedAt: payload['https://exoln.com/session_started_at'],
      loginAt: payload['https://exoln.com/login_at'],
      issuer: payload.iss,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      roles: canonicalRoles(readStrings(payload['https://exoln.com/roles'])),
      permissions: readStrings(payload.permissions).filter(isPermission),
    });
  }
}
