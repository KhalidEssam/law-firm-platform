import { providerForSubject } from '../../../core/application/auth/identity-provider';
import {
  Injectable,
  ServiceUnavailableException,
  ForbiddenException,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { AuthProvider } from '@prisma/client';
import {
  IdentityProofVerifier,
  PROOF_TTL,
  type ProofRequest,
} from '../../../core/application/auth/ports/identity-challenge.port';

function parameters(state: string, browserSecret: string) {
  // Separate, per-attempt secrets. Only hashes of the inputs reach PostgreSQL.
  const derive = (purpose: string) =>
    createHmac('sha256', browserSecret)
      .update(purpose + ':' + state)
      .digest('base64url');
  return { nonce: derive('nonce'), verifier: derive('pkce') };
}

@Injectable()
export class Auth0IdentityProofVerifier extends IdentityProofVerifier {
  private async client(issuer: string) {
    try {
      const domain = process.env.AUTH0_DOMAIN?.trim().replace(/\/+$/, '');
      const clientId = process.env.AUTH0_REAUTH_CLIENT_ID?.trim();
      const secret = process.env.AUTH0_REAUTH_CLIENT_SECRET?.trim();
      const callback = new URL(process.env.AUTH0_REAUTH_CALLBACK_URL ?? '');
      const tenant = new URL(issuer);
      if (
        !clientId ||
        !secret ||
        clientId === process.env.AUTH0_CLIENT_ID ||
        issuer !== domain + '/' ||
        tenant.protocol !== 'https:' ||
        tenant.origin + '/' !== issuer ||
        callback.protocol !== 'https:' ||
        callback.href !== callback.origin + '/auth/identity/callback'
      ) {
        throw new Error();
      }
      const oidc = await import('openid-client');
      const config = new oidc.Configuration(
        {
          issuer,
          authorization_endpoint: issuer + 'authorize',
          token_endpoint: issuer + 'oauth/token',
          jwks_uri: issuer + '.well-known/jwks.json',
        },
        clientId,
        { id_token_signed_response_alg: 'RS256', [oidc.clockTolerance]: 5 },
        oidc.ClientSecretPost(secret),
      );
      config.timeout = 10;
      oidc.enableNonRepudiationChecks(config);
      return { oidc, config, callback, clientId };
    } catch {
      throw new ServiceUnavailableException(
        'Identity verification is unavailable',
      );
    }
  }

  async authorize(
    issuer: string,
    provider: AuthProvider,
    state: string,
    browserSecret: string,
    candidate = false,
  ) {
    const { oidc, config, callback } = await this.client(issuer);
    let connection: unknown;
    try {
      const allowed = JSON.parse(
        process.env.AUTH0_REAUTH_CONNECTIONS ?? '{}',
      ) as Record<string, unknown>;
      connection = allowed[provider];
    } catch {
      throw new ServiceUnavailableException(
        'Invalid reauthentication configuration',
      );
    }
    if (typeof connection !== 'string' || !connection.trim())
      throw new ServiceUnavailableException(
        'Login method unavailable for reauthentication',
      );
    const { nonce, verifier } = parameters(state, browserSecret);
    const url = oidc.buildAuthorizationUrl(config, {
      response_type: 'code',
      redirect_uri: callback.href,
      scope: candidate ? 'openid email' : 'openid',
      prompt: 'login',
      max_age: '0',
      connection,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    return { authorizationUrl: url.href, connection };
  }

  async verify(
    proof: ProofRequest,
    code: string,
    state: string,
    browserSecret: string,
  ) {
    const { claims, verifiedAt } = await this.exchange(
      proof,
      code,
      state,
      browserSecret,
    );
    if (claims.sub !== proof.proofSubject) throw new ForbiddenException();
    return verifiedAt;
  }

  async verifyCandidate(
    proof: ProofRequest,
    provider: AuthProvider,
    code: string,
    state: string,
    browserSecret: string,
  ) {
    const { claims, verifiedAt } = await this.exchange(
      proof,
      code,
      state,
      browserSecret,
    );
    // A connection name and a full subject from the expected provider must agree.
    const subject = claims.sub;
    if (providerForSubject(subject) !== provider)
      throw new ForbiddenException();
    const email =
      claims.email_verified === true && typeof claims.email === 'string'
        ? claims.email
        : '';
    const suffix = subject.split('|').at(-1)!;
    const hint = /^[^@\s]+@[^@\s]+$/.test(email)
      ? email[0] + '***@' + email.split('@')[1]
      : '***' + (suffix.length > 4 ? suffix.slice(-4) : '');
    return { subject, hint, verifiedAt };
  }

  private async exchange(
    proof: ProofRequest,
    code: string,
    state: string,
    browserSecret: string,
  ) {
    const { oidc, config, callback, clientId } = await this.client(
      proof.issuer,
    );
    const { nonce, verifier } = parameters(state, browserSecret);
    // Never reconstruct the callback origin from request headers.
    callback.search = new URLSearchParams({ code, state }).toString();
    const result = await oidc.authorizationCodeGrant(config, callback, {
      expectedState: state,
      expectedNonce: nonce,
      pkceCodeVerifier: verifier,
      idTokenExpected: true,
      maxAge: PROOF_TTL / 1000,
    });
    const claims = result.claims();
    // The dedicated Auth0 Action attests to the actual connection and a fresh
    // MFA challenge. An upstream social session alone cannot authorize changes.
    const mfa = claims?.['https://exoln.com/mfa_at'];
    const auth = claims?.auth_time;
    if (
      !claims ||
      typeof claims.sub !== 'string' ||
      claims.aud !== clientId ||
      (claims.azp !== undefined && claims.azp !== clientId) ||
      claims['https://exoln.com/connection'] !== proof.connection ||
      typeof auth !== 'number' ||
      typeof mfa !== 'number' ||
      !Number.isSafeInteger(auth) ||
      !Number.isSafeInteger(mfa)
    )
      throw new ForbiddenException();
    const verifiedAt = Math.min(auth, mfa) * 1000;
    const now = Date.now();
    if (
      verifiedAt < Math.floor(proof.createdAt.getTime() / 1000) * 1000 ||
      verifiedAt <= now - PROOF_TTL ||
      Math.max(auth, mfa) * 1000 > now + 5000
    )
      throw new ForbiddenException();
    return { claims, verifiedAt: new Date(verifiedAt) };
  }
}
