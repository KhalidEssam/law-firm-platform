import { generateKeyPairSync, createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { JwtService } from '@nestjs/jwt';

export const issuer = 'https://tenant.invalid/';
export const callback = 'https://api.invalid/auth/identity/callback';
const clientId = 'identity-verification';
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const signer = new JwtService({
  privateKey,
  signOptions: { algorithm: 'RS256', keyid: 'primary' },
});

export function configureIssuer() {
  process.env.AUTH0_DOMAIN = issuer;
  process.env.AUTH0_REAUTH_CLIENT_ID = clientId;
  process.env.AUTH0_REAUTH_CLIENT_SECRET = 'test-only-client-secret';
  process.env.AUTH0_REAUTH_CALLBACK_URL = callback;
  process.env.AUTH0_REAUTH_CONNECTIONS = JSON.stringify({
    auth0: 'database',
    apple: 'apple',
  });
}

// Only the token and key endpoints are simulated. The actual OpenID client
// builds the request, exchanges the code and validates the signed ID token.
export async function withIssuer<T>(
  authorizationUrl: string,
  subject: string,
  action: () => Promise<T>,
  overrides: Record<string, unknown> = {},
  badSignature = false,
) {
  const url = new URL(authorizationUrl);
  const params = url.searchParams;
  assert.equal(url.origin + '/authorize', issuer + 'authorize');
  assert.equal(params.get('client_id'), clientId);
  assert.equal(params.get('redirect_uri'), callback);
  assert.equal(params.get('max_age'), '0');
  assert.equal(params.get('prompt'), 'login');
  assert.equal(params.get('code_challenge_method'), 'S256');
  const previous = globalThis.fetch;
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const address =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (address === issuer + '.well-known/jwks.json') {
      return Promise.resolve(
        Response.json({
          keys: [
            {
              ...publicKey.export({ format: 'jwk' }),
              kid: 'primary',
              alg: 'RS256',
              use: 'sig',
            },
          ],
        }),
      );
    }
    assert.equal(address, issuer + 'oauth/token');
    const body = init?.body;
    assert.ok(typeof body === 'string' || body instanceof URLSearchParams);
    const form = new URLSearchParams(body);
    assert.equal(form.get('code'), 'one-time-code');
    assert.equal(form.get('redirect_uri'), callback);
    assert.equal(form.get('client_secret'), 'test-only-client-secret');
    const digest = createHash('sha256')
      .update(form.get('code_verifier')!)
      .digest('base64url');
    assert.equal(digest, params.get('code_challenge'));
    const now = Math.floor(Date.now() / 1000);
    let idToken = signer.sign({
      iss: issuer,
      aud: clientId,
      sub: subject,
      nonce: params.get('nonce'),
      auth_time: now,
      'https://exoln.com/connection': params.get('connection'),
      'https://exoln.com/mfa_at': now,
      exp: now + 300,
      ...overrides,
    });
    if (badSignature)
      idToken = idToken.slice(0, idToken.lastIndexOf('.') + 1) + 'invalid';
    return Promise.resolve(
      Response.json({
        token_type: 'Bearer',
        access_token: 'unused',
        id_token: idToken,
      }),
    );
  };
  try {
    return await action();
  } finally {
    globalThis.fetch = previous;
  }
}
