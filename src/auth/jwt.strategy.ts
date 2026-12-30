import { auth0Config } from '../config/auth0';
import { sessionMode } from './sessions/session.config';
import { providerForSubject } from '../core/application/auth/identity-provider';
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
  VerifiedIdentity,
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
  // Only the paired Action claims can attest to an email for onboarding.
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
  private readonly tenant: ReturnType<typeof auth0Config>;

  constructor(private readonly resolveUser: ResolveAuthenticatedUserUseCase) {
    const tenant = auth0Config();
    super({
      secretOrKeyProvider: jwksRsa.passportJwtSecret({
        cache: true,
        rateLimit: true,
        timeout: 5000,
        jwksUri: tenant.jwksUri,
      }),
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      audience: tenant.audience,
      issuer: tenant.issuer,
      algorithms: ['RS256'],
    });
    this.tenant = tenant;
  }

  validate(payload: JwtPayload): Promise<RequestPrincipal> {
    if (sessionMode && payload.gty !== 'client-credentials')
      throw new UnauthorizedException();
    return this.resolveUser.execute(verifiedClaims(payload, this.tenant));
  }
}

// Caller verifies the RS256 signature first. Reuse the same scope and client
// restrictions for the access token returned directly by the code exchange.
export function verifiedClaims(
  payload: JwtPayload,
  tenant: ReturnType<typeof auth0Config>,
): VerifiedIdentity {
  const { sub, iss, aud, azp, exp, scope, gty } = payload;
  const audiences = typeof aud === 'string' ? [aud] : readStrings(aud);
  const now = Math.floor(Date.now() / 1000);
  const issuedAt = timestamp(payload.iat, now + 5);
  const nbf = timestamp(payload.nbf, now);
  if (
    iss !== tenant.issuer ||
    !audiences.includes(tenant.audience) ||
    audiences.some((a) => a !== tenant.audience && a !== iss + 'userinfo') ||
    typeof sub !== 'string' ||
    !sub ||
    typeof azp !== 'string' ||
    !issuedAt ||
    typeof exp !== 'number' ||
    !Number.isSafeInteger(exp) ||
    exp <= now ||
    exp <= issuedAt ||
    exp - issuedAt > 86400 ||
    (nbf && nbf >= exp) ||
    typeof scope !== 'string' ||
    !/^[\x21\x23-\x5b\x5d-\x7e]+(?: [\x21\x23-\x5b\x5d-\x7e]+)*$/.test(scope)
  )
    throw new UnauthorizedException();
  const delegated = new Set(scope.split(' '));
  const roles = canonicalRoles(readStrings(payload['https://exoln.com/roles']));
  const permissions = readStrings(payload.permissions)
    .filter(isPermission)
    .filter((p) => delegated.has(p));
  if (gty === 'client-credentials') {
    if (
      !tenant.services.includes(azp) ||
      sub !== azp + '@clients' ||
      roles.some((r) => r !== 'system')
    )
      throw new UnauthorizedException();
    // Auth0 client grants use scope. Only an explicitly mapped service can resolve.
    return {
      kind: 'service',
      sub,
      issuer: iss,
      issuedAt,
      roles: ['system'],
      permissions: [...delegated].filter(isPermission),
    };
  }
  if (
    !tenant.humans.includes(azp) ||
    !providerForSubject(sub) ||
    sub.endsWith('@clients') ||
    (gty !== undefined &&
      gty !== 'authorization_code' &&
      gty !== 'refresh_token')
  )
    throw new UnauthorizedException();
  return {
    kind: 'human',
    sub,
    issuedAt,
    issuer: iss,
    sessionStartedAt: timestamp(
      payload['https://exoln.com/session_started_at'],
      issuedAt,
    ),
    loginAt: timestamp(payload['https://exoln.com/login_at'], issuedAt),
    ...profile(payload),
    roles: roles.filter((r) => !localOnlyRoles.includes(r)),
    permissions: permissions.filter((p) => !machinePermissions.includes(p)),
  };
}
