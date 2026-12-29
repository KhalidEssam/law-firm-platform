import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parseCallback, withRotation } from './support/staging-flow';
import { stagingPlan, stagingConfig, delegated } from './support/staging-plan';

const env = {
  AUTH0_STAGING_DOMAIN: 'https://target-firm-staging.eu.auth0.com',
  AUTH0_STAGING_CLIENT_ID: 'x'.repeat(32),
};

test('only the reviewed staging issuer and a single separate public client may start', () => {
  for (const domain of [
    undefined,
    'https://rwaq.eu.auth0.com',
    'https://other-staging.eu.auth0.com',
    env.AUTH0_STAGING_DOMAIN + '/',
    env.AUTH0_STAGING_DOMAIN + '.invalid',
  ]) {
    assert.throws(() =>
      stagingConfig({ ...env, AUTH0_STAGING_DOMAIN: domain }),
    );
  }
  for (const client of [
    undefined,
    'web,other',
    'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk',
    'Z2eMkRcVxVeIfajZJnukNM6f4igwicB2',
  ]) {
    assert.throws(() =>
      stagingConfig({ ...env, AUTH0_STAGING_CLIENT_ID: client }),
    );
  }
  assert.throws(() =>
    stagingConfig({ ...env, AUTH0_CLIENT_ID: env.AUTH0_STAGING_CLIENT_ID }),
  );
  const plan = stagingPlan(env);
  assert.equal(plan.application.callback, 'http://127.0.0.1:47861/callback');
  assert.equal(
    plan.application.scope,
    'openid email offline_access read:support-tickets',
  );
  assert.deepEqual(plan.testRole, { name: 'user', permissions: [delegated] });
});

test('loopback callback rejects ambiguous, failed and unrelated responses', () => {
  for (const path of [
    '/start',
    '//callback?state=s&code=a',
    '/callback?state=s',
    '/callback?code=x&state=t',
    '/callback?state=s&code=x&code=y',
    '/callback?state=s&state=s&code=x',
  ])
    assert.equal(parseCallback(path, 's'), undefined);
  assert.equal(
    parseCallback('/callback?state=s&error=login_required', 's'),
    null,
  );
  assert.equal(
    parseCallback('/callback?state=s&code=x&error=denied', 's'),
    null,
  );
  assert.equal(
    parseCallback('/callback?code=x&state=s', 's')?.searchParams.get('code'),
    'x',
  );
});

const login = {
  tenant: { id: 'target-firm-staging' },
  client: { client_id: env.AUTH0_STAGING_CLIENT_ID },
  transaction: { protocol: 'oidc-basic-profile' },
  user: {
    user_id: 'auth0|fixture',
    email: 'sample@example.invalid',
    email_verified: true,
  },
  resource_server: { identifier: 'urn:target-firm:api' },
  authorization: { roles: ['user'] },
  authentication: {
    methods: [{ name: 'pwd', timestamp: '2025-01-01T00:00:01Z' }],
  },
  session: { id: 'session', created_at: '2025-01-01T00:00:00Z' },
};

async function simulate(overrides: Record<string, unknown>) {
  const claims: Record<string, unknown> = {};
  for (const action of stagingPlan(env).actions) {
    const handlers: {
      onExecutePostLogin?: (event: unknown, api: unknown) => Promise<void>;
    } = {};
    runInNewContext(action.code, { exports: handlers });
    await handlers.onExecutePostLogin!(
      { ...login, ...overrides },
      {
        accessToken: {
          setCustomClaim: (name: string, value: unknown) => {
            claims[name] = value;
          },
        },
      },
    );
  }
  return claims;
}

test('both staging drafts skip unrelated tenants, shared login and other audiences', async () => {
  for (const change of [
    { tenant: undefined },
    { tenant: { id: 'rwaq' } },
    { client: { client_id: 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk' } },
    { resource_server: undefined },
    { resource_server: { identifier: 'other' } },
  ])
    assert.deepEqual(await simulate(change), {});
});

test('fresh, federated and reused sessions retain the same original evidence', async () => {
  const first = await simulate({});
  assert.equal(first['https://exoln.com/session_started_at'], 1735689600);
  assert.equal(first['https://exoln.com/login_at'], 1735689601);
  assert.equal(first['https://exoln.com/email_verified'], true);
  for (const name of ['pwd', 'federated']) {
    const claims = await simulate({
      authentication: {
        methods: [{ ...login.authentication.methods[0], name }],
      },
    });
    assert.equal(claims['https://exoln.com/login_at'], 1735689601);
  }
  const refresh = {
    transaction: { protocol: 'oauth2-refresh-token' },
    refresh_token: {
      session_id: 'session',
      created_at: '2025-01-01T00:05:00Z',
    },
  };
  const renewed = await simulate(refresh);
  assert.equal(renewed['https://exoln.com/session_started_at'], 1735689600);
  assert.equal(renewed['https://exoln.com/login_at'], 1735689601);
  for (const missing of [
    { session: undefined },
    { refresh_token: undefined },
    { refresh_token: { ...refresh.refresh_token, session_id: 'other' } },
  ]) {
    const claims = await simulate({ ...refresh, ...missing });
    assert.equal(claims['https://exoln.com/session_started_at'], undefined);
    assert.equal(claims['https://exoln.com/login_at'], undefined);
  }
});

test('cleanup retires the last rotated token even if the authorization check fails', async () => {
  const calls: string[] = [];
  await assert.rejects(
    withRotation(
      { access_token: 'a', refresh_token: 'r' },
      (token) =>
        Promise.resolve({
          access_token: 'a' + token,
          refresh_token: token + 'x',
        }),
      async (renewed, after) => {
        assert.equal(renewed, 'Bearer ar');
        assert.equal(await after(), 'Bearer arx');
        throw new Error('contract');
      },
      (token) => {
        calls.push(token);
        return Promise.resolve();
      },
    ),
    /contract/,
  );
  assert.deepEqual(calls, ['rxx']);
});

test('failed and non-rotating exchanges stop before verification and attempt cleanup', async () => {
  for (const kind of ['failed', 'missing', 'reused']) {
    const retired: string[] = [];
    await assert.rejects(
      withRotation(
        { access_token: 'a', refresh_token: 'r' },
        (token) => {
          if (kind === 'failed') return Promise.reject(new Error('exchange'));
          return Promise.resolve({
            access_token: 'b',
            refresh_token: kind === 'missing' ? undefined : token,
          });
        },
        () => assert.fail('unexpected verification'),
        (token) => {
          retired.push(token);
          return Promise.resolve();
        },
      ),
      /exchange|rotation required/,
    );
    assert.deepEqual(retired, ['r']);
  }
});
