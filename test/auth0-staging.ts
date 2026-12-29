import { database } from './support/ownership-fixtures';
import { startApp } from './support/authenticated-test-app';
// Interactive, isolated staging only. No token files, Management API writes or shared callbacks.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { auth0Config } from '../src/config/auth0';
import { delegated, tenantContract } from './support/tenant-contract';

const origin = 'http://127.0.0.1:47861';
const redirect = origin + '/callback';
async function run() {
  const domain = process.env.AUTH0_STAGING_DOMAIN;
  const clientId = process.env.AUTH0_STAGING_CLIENT_ID;
  if (
    !domain ||
    !clientId ||
    !/^https:\/\/[a-z0-9-]+-staging(?:-[a-z0-9]+)?\.eu\.auth0\.com$/.test(
      domain,
    )
  ) {
    console.error(
      'An isolated EU staging origin and its PKCE client are required.',
    );
    process.exitCode = 1;
    return;
  }
  const { issuer, audience } = auth0Config({
    AUTH0_DOMAIN: domain,
    AUTH0_ALLOWED_CLIENT_IDS: clientId,
    AUTH0_AUDIENCE: 'urn:target-firm:api',
  });
  if (clientId.includes(',')) throw new Error();
  const oidc = await import('openid-client');
  const config = new oidc.Configuration(
    {
      issuer,
      authorization_endpoint: issuer + 'authorize',
      token_endpoint: issuer + 'oauth/token',
      jwks_uri: issuer + '.well-known/jwks.json',
    },
    clientId,
    { id_token_signed_response_alg: 'RS256' },
    oidc.None(),
  );
  config.timeout = 10;
  oidc.enableNonRepudiationChecks(config);
  const pkce = oidc.randomPKCECodeVerifier(),
    state = oidc.randomState(),
    nonce = oidc.randomNonce();
  const authorize = oidc.buildAuthorizationUrl(config, {
    scope: 'openid email offline_access ' + delegated,
    response_type: 'code',
    audience,
    state,
    nonce,
    redirect_uri: redirect,
    code_challenge: await oidc.calculatePKCECodeChallenge(pkce),
    code_challenge_method: 'S256',
  });
  const server = createServer();
  server.listen(47861, '127.0.0.1');
  await once(server, 'listening');
  let callback: URL;
  try {
    console.log(
      'Open ' +
        origin +
        '/start for disposable staging sign-in. This expires in five minutes.',
    );
    callback = await new Promise<URL>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error()), 300000);
      server.once('close', () => clearTimeout(timer));
      server.on('request', (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'no-referrer');
        if (req.method !== 'GET' || req.headers.host !== new URL(origin).host)
          return res.writeHead(400).end();
        if (req.url === '/start')
          return res.writeHead(302, { Location: authorize.href }).end();
        const url = new URL(origin + (req.url ?? ''));
        if (
          url.pathname !== '/callback' ||
          url.searchParams.get('state') !== state
        )
          return res.writeHead(400).end();
        res
          .writeHead(200, { 'Content-Type': 'text/plain' })
          .end(
            'Callback received. Check the verification process for results.',
          );
        resolve(url);
      });
    });
  } finally {
    server.close();
    server.closeAllConnections();
  }
  const first = await oidc.authorizationCodeGrant(config, callback, {
    pkceCodeVerifier: pkce,
    expectedState: state,
    expectedNonce: nonce,
    idTokenExpected: true,
  });
  if (!first.id_token || !first.refresh_token) throw new Error();
  const renewed = await oidc.refreshTokenGrant(config, first.refresh_token);
  // Staging identity data only reaches this process and a newly created disposable cluster.
  await database(false, async (db) => {
    const h = await startApp(db, { domain, clientId });
    try {
      await tenantContract(
        db,
        h,
        'Bearer ' + first.access_token,
        'Bearer ' + renewed.access_token,
        'Bearer ' + first.id_token,
      );
    } finally {
      await h.close();
    }
  });
  console.log(
    'Hosted staging access, refresh, ID-token rejection and local authorization passed.',
  );
}
void run().catch(() => {
  console.error(
    'Staging verification failed. Check PKCE, grants, Actions, session evidence and disposable PostgreSQL.',
  );
  process.exitCode = 1;
});
