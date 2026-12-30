import { FeaturePolicy } from '../../features/feature.module';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwksClient } from 'jwks-rsa';
import { createHmac } from 'node:crypto';
import { verifiedClaims } from '../jwt.strategy';
import { customerRoleNames, workspaceScopes } from './customer-policy';
import type { JwtPayload } from '../types/authenticated-user.types';
import {
  SESSION_CONFIG,
  customerMode,
  mutationMode,
  submissionMode,
  type SessionConfig,
  callback,
  minute,
} from './session.config';

const customerScopes = [
  // Keep submission permissions separate from enrollment.
  ...workspaceScopes,
  ...(mutationMode ? ['create:support-tickets', 'update:support-tickets'] : []),
  ...(submissionMode
    ? [
        'consultation:create',
        'opinion:create',
        'opinion:update',
        'case:create',
        'call:create',
      ]
    : []),
];
function binding(state: string, browser: string) {
  const derive = (purpose: string) =>
    createHmac('sha256', browser)
      .update(purpose + ':' + state)
      .digest('base64url');
  return { nonce: derive('nonce'), verifier: derive('pkce') };
}
export interface LoginReturn {
  state: string;
  browser: string;
  code: string;
}

@Injectable()
export class SessionOidc {
  private readonly keys: JwksClient;
  private readonly jwt = new JwtService();
  constructor(
    @Inject(SESSION_CONFIG) private readonly settings: SessionConfig,
    private readonly features: FeaturePolicy,
  ) {
    this.keys = new JwksClient({
      jwksUri: settings.tenant.jwksUri,
      cache: true,
      rateLimit: true,
      timeout: 5000,
    });
  }
  protected async client() {
    const {
      tenant: { issuer, jwksUri },
      clientId,
      clientSecret,
    } = this.settings;
    const oidc = await import('openid-client');
    const config = new oidc.Configuration(
      {
        issuer,
        authorization_endpoint: issuer + 'authorize',
        token_endpoint: issuer + 'oauth/token',
        jwks_uri: jwksUri,
      },
      clientId,
      { id_token_signed_response_alg: 'RS256', [oidc.clockTolerance]: 5 },
      oidc.ClientSecretPost(clientSecret),
    );
    config.timeout = 10;
    oidc.enableNonRepudiationChecks(config);
    return { config, oidc };
  }
  async authorize(state: string, browser: string, enroll = false) {
    const { config, oidc } = await this.client();
    const { nonce, verifier } = binding(state, browser);
    return oidc.buildAuthorizationUrl(config, {
      audience: this.settings.tenant.audience,
      scope: [
        'openid',
        'email',
        ...(this.features.accounts
          ? []
          : [
              'read:support-tickets',
              ...(customerMode && !enroll ? customerScopes : []),
            ]),
      ].join(' '),
      state,
      nonce,
      response_type: 'code',
      redirect_uri: callback,
      prompt: 'login',
      max_age: '0',
      code_challenge_method: 'S256',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    }).href;
  }
  async exchange(input: LoginReturn, started: Date, enroll = false) {
    try {
      const { config, oidc } = await this.client();
      const { state, browser, code } = input;
      const { nonce, verifier } = binding(state, browser);
      const url = new URL(callback);
      url.search = new URLSearchParams({ code, state }).toString();
      const result = await oidc.authorizationCodeGrant(config, url, {
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: verifier,
        idTokenExpected: true,
        maxAge: 300,
      });
      const claims = result.claims();
      const { tenant, clientId } = this.settings;
      const header = this.jwt.decode<{
        header?: { kid?: string; alg?: string };
      }>(result.access_token, { complete: true })?.header;
      if (
        !claims ||
        claims.aud !== clientId ||
        (claims.azp !== undefined && claims.azp !== clientId) ||
        !header ||
        header.alg !== 'RS256' ||
        typeof header.kid !== 'string' ||
        !header.kid ||
        result.refresh_token
      )
        throw new Error();
      const key = await this.keys.getSigningKey(header.kid);
      const payload = await this.jwt.verifyAsync<JwtPayload>(
        result.access_token,
        {
          publicKey: key.getPublicKey(),
          algorithms: ['RS256'],
          issuer: tenant.issuer,
          audience: tenant.audience,
        },
      );
      const user = verifiedClaims(payload, tenant);
      // Reject unexpected claims before canonicalization can discard them.
      const suppliedRoles = payload['https://exoln.com/roles'];
      if (
        this.features.accounts &&
        (typeof payload.scope !== 'string' ||
          payload.scope.split(' ').sort().join(' ') !== 'email openid' ||
          !Array.isArray(suppliedRoles) ||
          suppliedRoles.some((role) => !customerRoleNames.has(role)) ||
          !Array.isArray(payload.permissions) ||
          payload.permissions.length !== 0)
      )
        throw new Error();
      // A staff claim discarded during grant intersection must not turn a
      // mixed-role login into a customer session.
      if (
        customerMode &&
        user.roles.includes('user') &&
        (!Array.isArray(suppliedRoles) ||
          suppliedRoles.some((role) => !customerRoleNames.has(role)))
      )
        throw new Error();
      if (
        enroll &&
        (!Array.isArray(suppliedRoles) ||
          suppliedRoles.some((role) => role !== 'user') ||
          !Array.isArray(payload.permissions) ||
          payload.permissions.some(
            (permission) => permission !== 'read:support-tickets',
          ))
      )
        throw new Error();
      if (
        user.kind !== 'human' ||
        payload.gty === 'refresh_token' ||
        payload.azp !== clientId ||
        !user.emailVerified ||
        claims.email_verified !== true ||
        claims.email !== user.email ||
        claims.sub !== user.sub ||
        !payload.exp ||
        !user.issuedAt ||
        user.permissions.some(
          (p) =>
            p !== 'read:support-tickets' &&
            !(
              customerMode &&
              !enroll &&
              user.roles.includes('user') &&
              customerScopes.some((scope) => p === scope)
            ),
        )
      )
        throw new Error();
      const fresh = (v: unknown): v is number =>
        typeof v === 'number' &&
        Number.isSafeInteger(v) &&
        v * 1000 >= Math.floor(started.getTime() / 1000) * 1000 &&
        v * 1000 <= Date.now() &&
        v <= user.issuedAt! &&
        Date.now() - v * 1000 <= 5 * minute;
      const auth = claims.auth_time;
      const mfa = claims['https://exoln.com/mfa_at'];
      if (!fresh(auth) || (mfa !== undefined && (!fresh(mfa) || mfa < auth)))
        throw new Error();
      // Only the one-use local transaction establishes the application session.
      return {
        identity: {
          ...user,
          loginAt: auth,
          sessionStartedAt: Math.floor(started.getTime() / 1000),
        },
        mfaAt: typeof mfa === 'number' ? new Date(mfa * 1000) : null,
        expiresAt: new Date(payload.exp * 1000),
      };
    } catch {
      throw new UnauthorizedException('Fresh verified sign-in required');
    }
  }
}
