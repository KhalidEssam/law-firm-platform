const test = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../docs/auth0-phase4.review.json');
const identity =
  require('../scripts/auth0/api-identity-claims').onExecutePostLogin;
const context =
  require('../scripts/auth0/linked-login-time').onExecutePostLogin;

const ns = 'https://exoln.com/';
const sessionClaims =
  require('../scripts/auth0/application-session').onExecutePostLogin;
const base = {
  resource_server: { identifier: manifest.audience },
  client: { client_id: 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk' },
  user: {
    user_id: 'auth0|example',
    email: 'client@example.org',
    email_verified: true,
  },
  authorization: { roles: ['user'] },
  transaction: { protocol: 'oidc-basic-profile' },
  authentication: {
    methods: [{ name: 'pwd', timestamp: '2025-01-01T00:00:01.000Z' }],
  },
  session: { id: 'example', created_at: '2025-01-01T00:00:00Z' },
};
test('SESSION-01 uses the isolated confidential code flow and actual factor time without Enterprise metadata', () => {
  const input = {
    ...base,
    tenant: { id: 'target-firm-staging' },
    session: undefined,
    secrets: { SESSION_CLIENT_ID: 'session-client' },
    client: { client_id: 'session-client' },
    authentication: {
      methods: [
        { name: 'mfa', type: 'otp', timestamp: '2025-01-01T00:00:01Z' },
      ],
    },
  };
  function apply(change) {
    const access = {},
      id = {};
    sessionClaims(
      { ...input, ...change },
      {
        accessToken: { setCustomClaim: (k, v) => (access[k] = v) },
        idToken: { setCustomClaim: (k, v) => (id[k] = v) },
      },
    );
    return { access, id };
  }
  assert.deepEqual(apply({}), {
    access: {
      [ns + 'roles']: ['user'],
      [ns + 'email']: base.user.email,
      [ns + 'email_verified']: true,
    },
    id: { [ns + 'mfa_at']: 1735689601 },
  });
  assert.deepEqual(apply({ authentication: base.authentication }).id, {});
  for (const change of [
    { tenant: { id: 'rwaq' } },
    { client: base.client },
    { secrets: {} },
    { resource_server: undefined },
    { transaction: { protocol: 'oauth2-refresh-token' } },
  ])
    assert.deepEqual(apply(change), { access: {}, id: {} });
});
async function run(extra = {}, actions = [identity, context]) {
  const out = {};
  const api = {
    accessToken: {
      setCustomClaim: (key, value) => {
        assert.ok(key.startsWith(ns));
        assert.ok(!(key in out));
        out[key] = value;
      },
    },
  };
  for (const action of actions) await action({ ...base, ...extra }, api);
  return out;
}
for (const [name, change] of Object.entries({
  'identity-only': { resource_server: undefined },
  'other API': {
    resource_server: { identifier: 'https://rwaq.eu.auth0.com/api/v2/' },
  },
  'dedicated reauthentication': { client: { client_id: 'reauth' } },
  'machine client': {
    client: { client_id: 'Z2eMkRcVxVeIfajZJnukNM6f4igwicB2' },
  },
  'machine protocol': {
    transaction: { protocol: 'oauth2-client-credentials' },
  },
  'missing user': { user: undefined },
  'missing transaction': { transaction: undefined },
}))
  test('skips ' + name, async () => assert.deepEqual(await run(change), {}));
test('emits only approved access token claims', async () => {
  assert.deepEqual(await run(), {
    [ns + 'roles']: ['user'],
    [ns + 'email']: 'client@example.org',
    [ns + 'email_verified']: true,
    [ns + 'login_at']: 1735689601,
    [ns + 'session_started_at']: 1735689600,
  });
});
test('accepts exactly the reviewed human catalog, deduplicates and excludes system, aliases and unknown roles', async () => {
  const names = manifest.roles.map((r) => r.name);
  const input = [...names, ...names, 'system', 'system admin', 'unknown', '*'];
  assert.deepEqual(
    (await run({ authorization: { roles: input } }))[ns + 'roles'],
    names,
  );
  assert.deepEqual(
    (await run({ authorization: { roles: ['user', 'system admin'] } }))[
      ns + 'roles'
    ],
    ['user'],
  );
});
test('never grants roles from profile metadata or malformed authorization', async () => {
  for (const roles of [undefined, null, {}, 'admin', ['admin', 1], []]) {
    const claims = await run({
      authorization: roles === undefined ? undefined : { roles },
      user: { user_id: 'u', user_metadata: { roles: ['admin'] } },
    });
    assert.deepEqual(claims[ns + 'roles'], []);
    assert.equal(claims[ns + 'email_verified'], undefined);
  }
});
test('verification requires an actual boolean and email', async () => {
  for (const email_verified of ['true', false, 1, null, undefined]) {
    assert.equal(
      (await run({ user: { ...base.user, email_verified } }))[
        ns + 'email_verified'
      ],
      false,
    );
  }
  assert.deepEqual(
    await run({ user: { user_id: 'u', email_verified: true } }, [identity]),
    { [ns + 'roles']: ['user'] },
  );
});
test('preserves the latest primary authentication independently of MFA', async () => {
  const methods = [
    ...base.authentication.methods,
    { name: 'federated', timestamp: '2025-01-01T00:00:05Z' },
    { name: 'mfa', timestamp: '2025-01-01T00:00:09Z' },
  ];
  assert.equal(
    (await run({ authentication: { methods } }))[ns + 'login_at'],
    1735689605,
  );
});
test('omits malformed, future and absent timestamps', async () => {
  for (const timestamp of [
    undefined,
    1,
    '2025-02-30T00:00:01Z',
    'invalid',
    '2099-10-10T00:00:00Z',
  ]) {
    assert.deepEqual(
      await run(
        {
          authentication: { methods: [null, { name: 'email', timestamp }] },
          session: { id: 's', created_at: timestamp },
        },
        [context],
      ),
      {},
    );
  }
});
test('unbound refreshes provide no freshness evidence', async () => {
  for (const refresh_token of [
    undefined,
    {},
    { session_id: 'wrong', created_at: base.session.created_at },
    { session_id: 'example', created_at: 'bad' },
  ]) {
    assert.deepEqual(
      await run(
        { refresh_token, transaction: { protocol: 'oauth2-refresh-token' } },
        [context],
      ),
      {},
    );
  }
});
test('bound refresh takes the earlier start and never synthesizes login time', async () => {
  assert.deepEqual(
    await run(
      {
        transaction: { protocol: 'oauth2-refresh-token' },
        refresh_token: {
          session_id: 'example',
          created_at: '2024-12-31T23:59:55Z',
        },
        authentication: undefined,
      },
      [context],
    ),
    { [ns + 'session_started_at']: 1735689595 },
  );
});
test('uses Auth0-compatible async Post Login signatures', () => {
  for (const handler of [identity, context]) {
    assert.equal(handler.constructor.name, 'AsyncFunction');
    assert.equal(handler.length, 2);
  }
});
