import {
  canonicalRoles,
  isPermission,
  localOnlyRoles,
  machinePermissions,
} from '../authorization/catalog';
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

function profile(payload: JwtPayload) {
  const address = payload['https://exoln.com/email'];
  const verified = payload['https://exoln.com/email_verified'];
  const legacy = payload.email;
  const legacyVerified = payload.email_verified;
  for (const value of [address, legacy]) {
    if (
      value !== undefined &&
      (typeof value !== 'string' || !value.trim() || value !== value.trim())
    )
      throw new UnauthorizedException();
  }
  for (const flag of [verified, legacyVerified]) {
    if (flag !== undefined && typeof flag !== 'boolean')
      throw new UnauthorizedException();
  }
  if (
    (address !== undefined && legacy !== undefined && address !== legacy) ||
    (verified !== undefined &&
      legacyVerified !== undefined &&
      verified !== legacyVerified) ||
    (verified !== undefined && !address)
  )
    throw new UnauthorizedException();
  // A legacy email remains usable for onboarding but cannot independently verify it.
  return {
    email: address ?? legacy,
    emailVerified: !!address && verified === true,
  };
}

function timestamp(value: unknown, latest: number) {
  if (value === undefined) return;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > latest
  )
    throw new UnauthorizedException();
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
    const now = Math.floor(Date.now() / 1000);
    const issuedAt = timestamp(payload.iat, now + 5);
    const roles = canonicalRoles(
      readStrings(payload['https://exoln.com/roles']),
    );
    // Phase 4 provisioned human grants only. Keep legacy service tokens separate.
    const humanCatalog = payload.iss === 'https://rwaq.eu.auth0.com/';
    const permissions = readStrings(payload.permissions).filter(isPermission);
    return this.resolveUser.execute({
      sub: payload.sub,
      issuedAt,
      sessionStartedAt: timestamp(
        payload['https://exoln.com/session_started_at'],
        issuedAt ?? now,
      ),
      loginAt: timestamp(
        payload['https://exoln.com/login_at'],
        issuedAt ?? now,
      ),
      issuer: payload.iss,
      ...profile(payload),
      roles: humanCatalog
        ? roles.filter((r) => !localOnlyRoles.includes(r))
        : roles,
      permissions: humanCatalog
        ? permissions.filter((p) => !machinePermissions.includes(p))
        : permissions,
    });
  }
}
