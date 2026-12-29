const { test } = require('node:test');
const assert = require('node:assert/strict');
const challenge =
  require('../scripts/auth0/reauth-challenge').onExecutePostLogin;
const claims = require('../scripts/auth0/reauth-claims').onExecutePostLogin;

function run(methods, client = 'step-up') {
  const event = {
    client: { client_id: client },
    secrets: { REAUTH_CLIENT_ID: 'step-up' },
    connection: { name: 'apple' },
    authentication: { methods },
  };
  const result = { claims: {} };
  const api = {
    access: {
      deny: () => {
        result.denied = true;
      },
    },
    authentication: {
      challengeWithAny: (factors) => {
        result.factors = factors;
      },
    },
    idToken: {
      setCustomClaim: (key, value) => {
        result.claims[key] = value;
      },
    },
  };
  challenge(event, api);
  claims(event, api);
  return result;
}

test('Actions leave unrelated Auth0 applications alone', () => {
  assert.deepEqual(run([], 'normal-login'), { claims: {} });
});
test('Actions require an enrolled approved method and retain its timestamp', () => {
  const result = run([
    { name: 'mfa', type: 'otp', timestamp: '2026-01-01T00:00:00Z' },
  ]);
  assert.deepEqual(
    result.factors.map((f) => f.type),
    ['webauthn-platform', 'webauthn-roaming', 'otp'],
  );
  assert.deepEqual(result.claims, {
    'https://exoln.com/connection': 'apple',
    'https://exoln.com/mfa_at': 1767225600,
  });
});
test('Actions deny missing, malformed or unsupported MFA evidence', () => {
  for (const methods of [
    undefined,
    [],
    [{ name: 'mfa', type: 'otp', timestamp: 'invalid' }],
    [{ name: 'mfa', type: 'email', timestamp: new Date().toISOString() }],
  ]) {
    const result = run(methods);
    assert.ok(result.denied);
    assert.deepEqual(result.claims, {});
  }
});

test('application access token uses the original authentication time even after an MFA or token refresh', async () => {
  const login =
    require('../scripts/auth0/linked-login-time').onExecutePostLogin;
  const claims = {};
  const api = {
    accessToken: {
      setCustomClaim: (name, value) => {
        claims[name] = value;
      },
    },
  };
  const event = {
    resource_server: { identifier: 'urn:target-firm:api' },
    client: { client_id: 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk' },
    transaction: { protocol: 'oidc-basic-profile' },
    user: { user_id: 'auth0|fixture' },
    authentication: {
      methods: [{ name: 'mfa', timestamp: '2026-01-02T00:00:00Z' }],
    },
  };
  await login(event, api);
  assert.deepEqual(claims, {});
  event.authentication.methods.push({
    name: 'federated',
    timestamp: '2026-01-01T00:00:00Z',
  });
  await login(event, api);
  assert.deepEqual(claims, { 'https://exoln.com/login_at': 1767225600 });
});

test('login Action uses the original session and fails closed on unbound refreshes', async () => {
  const login =
    require('../scripts/auth0/linked-login-time').onExecutePostLogin;
  const session = { id: 'current', created_at: '2026-01-01T00:01:00Z' };
  const read = async (extra) => {
    const result = {};
    await login(
      {
        resource_server: { identifier: 'urn:target-firm:api' },
        client: { client_id: 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk' },
        transaction: { protocol: 'oidc-basic-profile' },
        user: { user_id: 'auth0|fixture' },
        session,
        ...extra,
      },
      {
        accessToken: {
          setCustomClaim: (key, value) => {
            result[key] = value;
          },
        },
      },
    );
    return result['https://exoln.com/session_started_at'];
  };
  assert.equal(await read({}), 1767225660);
  assert.equal(
    await read({ session: { id: 'current', created_at: 'broken' } }),
    undefined,
  );
  const refresh = { transaction: { protocol: 'oauth2-refresh-token' } };
  assert.equal(await read(refresh), undefined);
  const token = { session_id: 'current', created_at: '2026-01-01T00:00:00Z' };
  assert.equal(await read({ ...refresh, refresh_token: token }), 1767225600);
  assert.equal(
    await read({
      ...refresh,
      refresh_token: { ...token, created_at: '2026-01-01T01:00:00Z' },
    }),
    1767225660,
  );
  assert.equal(
    await read({
      ...refresh,
      refresh_token: { ...token, session_id: 'other' },
    }),
    undefined,
  );
  assert.equal(
    await read({ ...refresh, refresh_token: { ...token, created_at: 'bad' } }),
    undefined,
  );
  assert.equal(
    await read({ ...refresh, refresh_token: token, session: undefined }),
    undefined,
  );
});
