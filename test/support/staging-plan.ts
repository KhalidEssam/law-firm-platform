import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { auth0Config } from '../../src/config/auth0';

// Offline review only. No Management API, client secrets or shared tenant manifest.
const tenant = 'target-firm-staging';
const webClient = 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk';
const managementClient = 'Z2eMkRcVxVeIfajZJnukNM6f4igwicB2';
export const origin = 'http://127.0.0.1:47861';
export const redirect = origin + '/callback';
export const delegated = 'read:support-tickets';
export const scope = 'openid email offline_access ' + delegated;

export function stagingConfig(env: NodeJS.ProcessEnv) {
  const domain = env.AUTH0_STAGING_DOMAIN;
  const clientId = env.AUTH0_STAGING_CLIENT_ID;
  if (
    domain !== 'https://' + tenant + '.eu.auth0.com' ||
    !clientId ||
    !/^[a-zA-Z0-9_-]{32}$/.test(clientId) ||
    [
      webClient,
      managementClient,
      env.AUTH0_CLIENT_ID,
      env.AUTH0_REAUTH_CLIENT_ID,
      env.AUTH0_RELINK_CLIENT_ID,
    ].includes(clientId)
  )
    throw new Error(
      'Expected the reviewed EU staging origin and a distinct Native client.',
    );
  return {
    ...auth0Config({
      AUTH0_DOMAIN: domain,
      AUTH0_ALLOWED_CLIENT_IDS: clientId,
      AUTH0_AUDIENCE: 'urn:target-firm:api',
    }),
    clientId,
  };
}

export function stagingPlan(env: NodeJS.ProcessEnv) {
  const { issuer, clientId, audience } = stagingConfig(env);
  const actions = ['api-identity-claims', 'linked-login-time'].map((name) => {
    const template = readFileSync(
      join(__dirname, '../../scripts/auth0', name + '.js'),
      'utf8',
    );
    const guard = "event.client?.client_id !== '" + webClient + "'";
    if (
      template.split(guard).length !== 2 ||
      !template.includes(
        "event.resource_server?.identifier !== '" + audience + "'",
      )
    )
      throw new Error(
        'Review changed Action guards before generating staging drafts.',
      );
    return {
      name: 'staging-' + name,
      code: template.replace(
        guard,
        "event.tenant?.id !== '" +
          tenant +
          "' ||\n    event.client?.client_id !== '" +
          clientId +
          "'",
      ),
    };
  });
  return {
    issuer,
    api: {
      audience,
      algorithm: 'RS256',
      rbac: true,
      tokenProfile: 'access_token_authz',
      offlineAccess: true,
      perAppAccess: true,
    },
    application: {
      clientId,
      type: 'native',
      callback: redirect,
      authentication: 'none',
      pkce: 'S256',
      grants: ['authorization_code', 'refresh_token'],
      rotatingRefreshTokens: true,
      scope,
    },
    testRole: { name: 'user', permissions: [delegated] },
    actions,
  };
}

if (require.main === module) {
  console.log(JSON.stringify(stagingPlan(process.env), null, 2));
}
