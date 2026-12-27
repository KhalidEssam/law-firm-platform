const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verify } = require('../scripts/auth0/verify-staging.cjs');
const origin = 'https://staging.invalid',
  domain = 'https://tenant.invalid';
const env = {
  AUTH_STAGING_ORIGIN: origin,
  AUTH_STAGING_ISSUER: domain,
  AUTH_STAGING_CLIENT_ID: 'client',
  AUTH_STAGING_AUDIENCE: 'api',
  AUTH_STAGING_PROVIDERS: 'apple',
};
function fixture(changes = {}, anonStatus = 401) {
  const calls = [];
  async function send(url, options) {
    calls.push({ url, options });
    const path = new URL(url).pathname;
    if (path.endsWith('/config'))
      return Response.json({
        origin,
        domain,
        clientId: 'client',
        audience: 'api',
        providers: [{ id: 'apple', label: 'Apple' }],
        relink: true,
        ...changes,
      });
    if (path.endsWith('/login-methods'))
      return new Response('/account/login-methods/client.js', {
        headers: {
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'cross-origin-opener-policy': 'same-origin-allow-popups',
          'content-security-policy': "frame-ancestors 'none'",
        },
      });
    if (path.includes('openid-configuration'))
      return Response.json({
        issuer: domain + '/',
        authorization_endpoint: domain + '/authorize',
        token_endpoint: domain + '/oauth/token',
        jwks_uri: domain + '/.well-known/jwks.json',
        code_challenge_methods_supported: ['S256'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    if (path.startsWith('/users/'))
      return new Response(null, { status: anonStatus });
    return new Response('fixture', {
      headers: {
        'content-type': path.endsWith('.css') ? 'text/css' : 'text/javascript',
      },
    });
  }
  return { send, calls };
}
test('checks only explicitly supplied HTTPS origins via anonymous GETs', async () => {
  const { calls, send } = fixture();
  await verify(env, send);
  assert.equal(calls.length, 9);
  for (const { url, options } of calls) {
    assert.ok([origin, domain].includes(new URL(url).origin));
    assert.equal(options.method, 'GET');
    assert.equal(options.headers, undefined);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
  }
});
test('no target, insecure origin or missing expectations prevent all requests', async () => {
  const { calls, send } = fixture();
  for (const invalid of [
    {},
    { ...env, AUTH_STAGING_ORIGIN: 'http://localhost' },
    { ...env, AUTH_STAGING_AUDIENCE: '' },
  ])
    await assert.rejects(verify(invalid, send));
  assert.equal(calls.length, 0);
});
test('refuses public configuration drift, missing restoration and anonymous access', async () => {
  for (const override of [
    { relink: false },
    { domain: origin },
    { secret: 'test' },
    { providers: [] },
  ]) {
    await assert.rejects(
      verify(env, fixture(override).send),
      /Unexpected client/,
    );
  }
  await assert.rejects(
    verify(env, fixture({}, 200).send),
    /Unexpected response/,
  );
});
