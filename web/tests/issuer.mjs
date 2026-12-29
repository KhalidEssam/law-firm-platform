// Node preloader for the isolated Playwright server only. No app-side test mode.
import { createHash, randomBytes } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const issuer = 'https://issuer.invalid/';
const client = 'fixture-web';
const audience = 'fixture-api';
const identityOnly = process.env.AUTH0_MODE === 'identity-only';
const app = identityOnly ? 'http://127.0.0.1:3124' : 'http://127.0.0.1:3123';
Object.assign(process.env, {
  AUTH0_DOMAIN: 'issuer.invalid',
  AUTH0_CLIENT_ID: client,
  AUTH0_CLIENT_SECRET: randomBytes(32).toString('hex'),
  AUTH0_AUDIENCE: identityOnly ? '' : audience,
  AUTH0_SECRET: randomBytes(32).toString('hex'),
  APP_BASE_URL: app,
  API_ORIGIN: identityOnly ? '' : 'http://localhost:3121',
  MOBILE_VERIFICATION_ENABLED: 'true',
  LOGIN_METHODS_ENABLED: 'true',
});
const { privateKey, publicKey } = await generateKeyPair('RS256');
const key = {
  ...(await exportJWK(publicKey)),
  kid: 'local',
  alg: 'RS256',
  use: 'sig',
};
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== new URL(issuer).origin) {
    if (['localhost', '127.0.0.1'].includes(url.hostname))
      return network(input, init);
    throw new Error('External requests disabled during testing');
  }
  if (url.pathname === '/.well-known/openid-configuration')
    return Response.json({
      issuer,
      authorization_endpoint: issuer + 'authorize',
      token_endpoint: issuer + 'oauth/token',
      jwks_uri: issuer + '.well-known/jwks.json',
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
    });
  if (url.pathname === '/.well-known/jwks.json')
    return Response.json({ keys: [key] });
  if (url.pathname !== '/oauth/token')
    return new Response(null, { status: 404 });
  const params = new URLSearchParams(init.body);
  const { challenge, nonce, scenario } = JSON.parse(
    Buffer.from(params.get('code'), 'base64url').toString(),
  );
  const hash = createHash('sha256')
    .update(params.get('code_verifier'))
    .digest('base64url');
  if (
    hash !== challenge ||
    params.get('redirect_uri') !== app + '/auth/callback'
  )
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  const sign = (claims, aud) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'local' })
      .setIssuer(issuer)
      .setSubject('auth0|fixture')
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey);
  const id_token = await sign(
    { nonce: scenario === 'nonce' ? 'wrong' : nonce, sid: 'fixture-id' },
    client,
  );
  const portal = scenario.startsWith('portal');
  const roles =
    scenario === 'portal-partner'
      ? ['partner']
      : scenario === 'portal-admin'
        ? ['system admin']
        : scenario === 'portal-staff'
          ? ['admin', 'provider', 'user']
          : scenario === 'portal-client'
            ? ['user', 'client']
            : scenario === 'portal-sub'
              ? ['user', 'subscriber']
              : ['portal-read', 'portal-other'].includes(scenario)
                ? ['user', 'client', 'subscriber', 'admin']
                : ['user', 'client', 'subscriber'];
  const permissions = [
    'read:payment-methods',
    'read:support-tickets',
    'create:support-tickets',
    'update:support-tickets',
    'consultation:read',
    'consultation:create',
    'consultation:cancel',
    'consultation:rate',
    'consultation:send-message',
    'consultation:dispute',
    ...['case', 'opinion', 'call'].flatMap((p) =>
      ['read', 'create', 'update'].map((v) => p + ':' + v),
    ),
  ];
  const work = scenario.startsWith('work');
  const desk = scenario.startsWith('desk');
  const agent = scenario.startsWith('desk-agent');
  const deskRoles = [
    'user',
    agent
      ? 'support_agent'
      : scenario === 'desk-system'
        ? 'system_admin'
        : scenario === 'desk-platform'
          ? 'platform'
          : 'admin',
  ];
  const deskGrants = [
    ...(scenario === 'desk-no-read' ? [] : ['read']),
    ...(agent
      ? scenario === 'desk-agent-read'
        ? []
        : ['update']
      : scenario === 'desk-noreport'
        ? ['manage']
        : scenario === 'desk-report'
          ? ['report']
          : ['report', 'manage', 'assign', 'delete']),
  ].map((p) => p + ':support-tickets');
  const workRoles = [
    'user',
    scenario === 'work-lawyer'
      ? 'lawyer'
      : scenario === 'work-manager'
        ? 'provider_admin'
        : 'provider',
  ];
  if (scenario === 'work-mixed') workRoles.push('subscriber', 'client');
  if (scenario === 'work-staff') workRoles.push('admin');
  const workPermissions = [
    ...permissions,
    'consultation:update',
    'consultation:complete',
    'call:schedule',
    'call:conduct',
  ].filter(
    (p) =>
      (scenario !== 'work-read' || p.endsWith(':read')) &&
      (scenario !== 'work-no-calls' || !p.startsWith('call:')),
  );
  const ops = scenario.startsWith('ops');
  const opsRoles = [
    'user',
    ...(scenario === 'ops-direct'
      ? ['platform']
      : scenario === 'ops-editor'
        ? ['admin']
        : scenario.startsWith('ops-manager')
          ? ['manager']
          : scenario === 'ops-machine'
            ? ['system']
            : ['system_admin', 'admin']),
  ];
  const opsGrants =
    scenario === 'ops-send'
      ? ['notification:send']
      : scenario === 'ops-template'
        ? ['notification:send-templated']
        : [
            ...['routing', 'template'].flatMap((k) =>
              ['read', 'create', 'update', 'activate', 'delete'].map(
                (v) => k + ':' + v,
              ),
            ),
            'template:render',
            'delete:reports',
            'routing:statistics',
            'routing:test',
            'routing:assign',
            'routing:reassign',
            'routing:workload',
            ...['call', 'case', 'consultation', 'opinion', 'service'].flatMap(
              (k) => [k + ':read', k + ':assign'],
            ),
            ...[
              'users',
              'dashboard',
              'reports',
              'financial-reports',
              'analytics',
              'invoices',
              'transactions',
              'refunds',
              'disputes',
              'memberships',
              'statistics',
            ].map((k) => 'read:' + k),
            'create:reports',
            'create:financial-reports',
            'approve:refunds',
            'update:disputes',
            'manage:sla',
            'notification:send',
            'notification:send-templated',
            'specializations:create',
            'specializations:update',
            'specializations:delete',
            'approve:provider-profile',
          ];
  const access_token = await sign(
    {
      'https://exoln.com/roles': ops
        ? opsRoles
        : desk
          ? deskRoles
          : work
            ? workRoles
            : portal
              ? roles
              : [scenario === 'reader' ? 'partner' : 'user'],
      permissions: ops
        ? opsGrants
        : desk
          ? deskGrants
          : work
            ? workPermissions
            : portal
              ? permissions.filter(
                  (p) =>
                    scenario !== 'portal-read' ||
                    p.endsWith(':read') ||
                    p.startsWith('read:'),
                )
              : [],
      jti: randomBytes(12).toString('hex'),
      scenario,
    },
    scenario === 'audience' ? 'other' : audience,
  );
  return Response.json({
    access_token: identityOnly ? 'opaque' : access_token,
    id_token,
    token_type: 'Bearer',
    expires_in: 900,
  });
};
