// Anonymous GETs only. Never infer a deployment from a developer's .env.
const path = '/account/login-methods';

function required(value, field) {
  if (!value || !value.trim()) throw new Error('Missing ' + field);
  return value.trim();
}
function httpsOrigin(value, field) {
  const origin = required(value, field);
  if (
    !URL.canParse(origin) ||
    !origin.startsWith('https://') ||
    new URL(origin).origin !== origin
  )
    throw new Error(
      field + ' must be an HTTPS origin without a path or trailing slash',
    );
  return origin;
}
function check(condition, detail) {
  if (!condition) throw new Error(detail);
}
async function verify(env, send = fetch) {
  const origin = httpsOrigin(env.AUTH_STAGING_ORIGIN, 'AUTH_STAGING_ORIGIN');
  const domain = httpsOrigin(env.AUTH_STAGING_ISSUER, 'AUTH_STAGING_ISSUER');
  const client = required(env.AUTH_STAGING_CLIENT_ID, 'AUTH_STAGING_CLIENT_ID');
  const audience = required(env.AUTH_STAGING_AUDIENCE, 'AUTH_STAGING_AUDIENCE');
  const providers = required(
    env.AUTH_STAGING_PROVIDERS,
    'AUTH_STAGING_PROVIDERS',
  )
    .split(',')
    .map((x) => x.trim())
    .sort();
  async function read(url, status = 200) {
    const response = await send(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    check(
      response.status === status,
      'Unexpected response at ' + new URL(url).pathname,
    );
    return response;
  }
  const shell = await read(origin + path);
  check(
    shell.headers.get('cache-control')?.includes('no-store') &&
      shell.headers.get('referrer-policy') === 'no-referrer' &&
      shell.headers.get('cross-origin-opener-policy') ===
        'same-origin-allow-popups' &&
      shell.headers
        .get('content-security-policy')
        ?.includes("frame-ancestors 'none'") &&
      (await shell.text()).includes(path + '/client.js'),
    'Missing page or security headers',
  );
  const config = await (await read(origin + path + '/config')).json();
  check(
    Object.keys(config).every((k) =>
      [
        'origin',
        'domain',
        'clientId',
        'audience',
        'providers',
        'relink',
      ].includes(k),
    ) &&
      config.origin === origin &&
      config.domain === domain &&
      config.clientId === client &&
      config.audience === audience &&
      config.relink === true &&
      Array.isArray(config.providers) &&
      config.providers.every(
        (p) => Object.keys(p).sort().join(',') === 'id,label',
      ) &&
      config.providers
        .map((p) => p.id)
        .sort()
        .join(',') === providers.join(','),
    'Unexpected client, issuer, audience, providers or restoration configuration',
  );
  for (const file of ['client.js', 'auth0.js', 'styles.css']) {
    const asset = await read(origin + path + '/' + file);
    check(
      asset.headers
        .get('content-type')
        ?.includes(file.endsWith('.css') ? 'text/css' : 'javascript') &&
        (await asset.text()).length > 0,
      'Invalid ' + file,
    );
  }
  const oidc = await (
    await read(domain + '/.well-known/openid-configuration')
  ).json();
  check(
    oidc.issuer === domain + '/' &&
      oidc.authorization_endpoint === domain + '/authorize' &&
      oidc.token_endpoint === domain + '/oauth/token' &&
      oidc.jwks_uri === domain + '/.well-known/jwks.json' &&
      oidc.code_challenge_methods_supported?.includes('S256') &&
      oidc.id_token_signing_alg_values_supported?.includes('RS256'),
    'Unexpected discovery metadata',
  );
  for (const endpoint of [
    '/users/me/identities',
    '/users/me/identities/revoked',
    '/users/me/identity-challenges/staging-check',
  ]) {
    await read(origin + endpoint, 401);
  }
}
module.exports = { verify };
if (require.main === module) {
  verify(process.env)
    .then(() =>
      console.log(
        'Anonymous checks passed. Complete the authenticated staging checklist before rollout.',
      ),
    )
    .catch((error) => {
      console.error('Staging preflight failed.', error.message);
      process.exitCode = 1;
    });
}
