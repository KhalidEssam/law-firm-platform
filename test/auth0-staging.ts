import { database } from './support/ownership-fixtures';
import { startApp } from './support/authenticated-test-app';
// Interactive, isolated staging only. No token files, Management API writes or shared callbacks.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tenantContract } from './support/tenant-contract';
import { origin, redirect, scope, stagingConfig } from './support/staging-plan';
import { parseCallback, withRotation } from './support/staging-flow';

let stage = 'staging issuer and Native client preflight';
async function run() {
  const { domain, clientId, issuer, audience } = stagingConfig(process.env);
  const mode = process.argv[2] ?? '--interactive';
  if (!['--interactive', '--fresh', '--sso'].includes(mode)) throw new Error();
  stage = 'loopback PKCE sign-in';
  const oidc = await import('openid-client');
  const config = new oidc.Configuration(
    {
      issuer,
      authorization_endpoint: issuer + 'authorize',
      token_endpoint: issuer + 'oauth/token',
      revocation_endpoint: issuer + 'oauth/revoke',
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
    scope,
    ...(mode === '--fresh' ? { prompt: 'login', max_age: '0' } : {}),
    ...(mode === '--sso' ? { prompt: 'none' } : {}),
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
        const url = parseCallback(req.url ?? '', state);
        if (url === null) {
          reject(new Error('Authorization declined or interaction required'));
          return res
            .writeHead(400)
            .end('Sign-in failed. Check the verification process.');
        }
        if (!url) return res.writeHead(400).end();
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
  stage = 'authorization code exchange and signed ID token';
  const first = await oidc.authorizationCodeGrant(config, callback, {
    pkceCodeVerifier: pkce,
    expectedState: state,
    expectedNonce: nonce,
    idTokenExpected: true,
    ...(mode === '--fresh' ? { maxAge: 0 } : {}),
  });
  stage = 'refresh rotation';
  await withRotation(
    first,
    (token) => oidc.refreshTokenGrant(config, token),
    async (renewed, afterRevocation) => {
      const subject = first.claims()?.sub;
      if (!first.id_token || !subject) throw new Error();
      stage = 'NestJS JWKS, Action evidence and disposable PostgreSQL';
      await database(false, async (db) => {
        const h = await startApp(db, { domain, clientId });
        try {
          await tenantContract(
            db,
            h,
            'Bearer ' + first.access_token,
            renewed,
            'Bearer ' + first.id_token,
            afterRevocation,
            { subject, clientId },
          );
        } finally {
          await h.close();
        }
      });
    },
    async (token) => {
      const previous = stage;
      stage = 'refresh token cleanup (review disposable grant manually)';
      await oidc.tokenRevocation(config, token, {
        token_type_hint: 'refresh_token',
      });
      stage = previous;
    },
  );
  console.log(
    'Hosted staging access, refresh, ID-token rejection and local authorization passed.',
  );
}
void run().catch(() => {
  console.error(
    'Staging verification stopped at ' + stage + '. No hosted pass recorded.',
  );
  process.exitCode = 1;
});
