import type { Request } from 'express';

export interface JwtPayload {
  sub: string;
  iss: string;
  email?: string;
  email_verified?: boolean;
  'https://exoln.com/email'?: string;
  'https://exoln.com/email_verified'?: boolean;
  'https://exoln.com/roles'?: string[];
  permissions?: string[];
  'https://exoln.com/login_at'?: number;
  'https://exoln.com/session_started_at'?: number;
  iat?: number;
  exp?: number;
  nbf?: number;
  azp?: string;
  scope?: string;
  gty?: string;
  aud?: string | string[];
}

export interface VerifiedIdentity {
  readonly sub: string;
  readonly kind?: 'human' | 'service';
  readonly issuedAt?: number;
  readonly sessionStartedAt?: number;
  readonly loginAt?: number;
  readonly issuer: string;
  readonly email?: string;
  readonly emailVerified?: boolean;
  readonly roles: readonly string[];
  readonly permissions: readonly string[];
}

export interface AuthenticatedUser extends VerifiedIdentity {
  readonly userId: string;
  readonly status: 'active' | 'pending';
}

// Only the explicit first-login endpoint may receive an unlinked identity.
export type RequestPrincipal =
  | AuthenticatedUser
  | (VerifiedIdentity & { readonly status: 'unlinked' });

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

export function isAuthenticated(req: Request): req is AuthenticatedRequest {
  const { user } = req as Request & { user?: RequestPrincipal };
  return (
    !!user &&
    (user.status === 'active' || user.status === 'pending') &&
    typeof user.userId === 'string' &&
    !!user.userId.trim()
  );
}
