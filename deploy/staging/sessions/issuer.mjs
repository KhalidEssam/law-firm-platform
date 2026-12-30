// Synthetic issuer on the internal simulation network. No real accounts or client IDs.
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { SESSION_CLIENT_ID: client, SESSION_CLIENT_SECRET: secret } =
  process.env;
const issuer = 'https://target-firm-staging.eu.auth0.com/';
const used = new Set();
const codes = new Map();
const callback = 'https://target-firm-staging.rwaq.app/session/callback';
const grant = 'read:support-tickets';
const accountScope = 'openid email';
const baseScope = 'openid email ' + grant;
const reads = ['consultation:read', 'opinion:read', 'case:read', 'call:read'];
const workspaceScope = [baseScope, ...reads].join(' ');
const writes = ['create:support-tickets', 'update:support-tickets'];
const mutationScope = [workspaceScope, ...writes].join(' ');
const submissions = [
  'consultation:create',
  'opinion:create',
  'opinion:update',
  'case:create',
  'call:create',
];
const submissionScope = [mutationScope, ...submissions].join(' ');
// Only the internal browser harness can submit the synthetic identity selection.
const people = new Set([
  'pilot',
  'second',
  'unknown',
  'same-email',
  'newcomer',
  'approved',
  'declined',
  'staff',
  'mixed',
  'staff-no-mfa',
  'unverified',
  'linked',
  'no-mfa',
  'pending',
  'suspended',
  'revoked',
  'bad-nonce',
  'expired-grant',
  'cancel',
]);
createServer(async (req, res) => {
  const send = (data) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  };
  if (req.url === '/.well-known/jwks.json' && req.method === 'GET')
    return send({
      keys: [
        {
          ...keys.publicKey.export({ format: 'jwk' }),
          alg: 'RS256',
          use: 'sig',
          kid: 'local',
        },
      ],
    });
  if (req.url.startsWith('/authorize?') && req.method === 'GET') {
    const q = new URL(req.url, issuer).searchParams;
    const person = req.headers['x-local-person'];
    if (
      !people.has(person) ||
      q.get('client_id') !== client ||
      q.get('redirect_uri') !== callback ||
      q.get('audience') !== 'urn:target-firm:api' ||
      q.get('response_type') !== 'code' ||
      ![
        accountScope,
        baseScope,
        workspaceScope,
        mutationScope,
        submissionScope,
      ].includes(q.get('scope')) ||
      q.get('prompt') !== 'login' ||
      q.get('max_age') !== '0' ||
      q.get('code_challenge_method') !== 'S256' ||
      !['nonce', 'state', 'code_challenge'].every(
        (k) => q.getAll(k).length === 1 && /^[\w-]{43}$/.test(q.get(k)),
      )
    )
      return res.writeHead(400).end();
    const target = new URL(callback);
    target.searchParams.set('state', q.get('state'));
    if (person === 'cancel') target.searchParams.set('error', 'access_denied');
    else {
      const code = randomBytes(32).toString('base64url');
      codes.set(code, {
        person,
        scope: q.get('scope'),
        nonce: q.get('nonce'),
        challenge: q.get('code_challenge'),
        until: Date.now() + 60000,
      });
      target.searchParams.set('code', code);
    }
    return res
      .writeHead(303, { location: target.href, 'cache-control': 'no-store' })
      .end();
  }
  if (req.url !== '/oauth/token' || req.method !== 'POST')
    return res.writeHead(404).end();
  let raw = '';
  for await (const piece of req) raw += piece;
  const params = new URLSearchParams(raw);
  const code = params.get('code') ?? '';
  const issued = codes.get(code);
  codes.delete(code);
  const [prefix, fixtureNonce, fixtureChallenge] = code.split('.');
  const {
    person = 'pilot',
    nonce = fixtureNonce,
    challenge = fixtureChallenge,
  } = issued ?? {};
  if (
    (issued ? issued.until < Date.now() : prefix !== 'fixture') ||
    !nonce ||
    used.has(code) ||
    params.get('grant_type') !== 'authorization_code' ||
    params.get('client_id') !== client ||
    params.get('client_secret') !== secret ||
    params.get('redirect_uri') !== callback ||
    challenge !==
      createHash('sha256')
        .update(params.get('code_verifier') ?? '')
        .digest('base64url')
  )
    return res.writeHead(400).end();
  used.add(code);
  const sign = (audience, claims) =>
    jwt.sign(claims, keys.privateKey, {
      issuer,
      audience,
      subject: 'auth0|' + account,
      algorithm: 'RS256',
      keyid: 'local',
      expiresIn:
        person === 'expired-grant' && audience === 'urn:target-firm:api'
          ? -1
          : 3600,
    });
  const account =
    person === 'no-mfa'
      ? 'linked'
      : ['mixed', 'bad-nonce', 'expired-grant'].includes(person)
        ? 'pilot'
        : person === 'approved'
          ? 'newcomer'
          : person === 'staff-no-mfa'
            ? 'staff'
            : person;
  const email =
    (account === 'same-email' ? 'pilot' : account) + '@example.invalid';
  const accounts =
    issued?.scope === accountScope ||
    (!issued && process.env.TARGET_RELEASE_PROFILE === 'accounts');
  const customer =
    [workspaceScope, mutationScope, submissionScope].includes(issued?.scope) &&
    ['pilot', 'second'].includes(person);
  send({
    token_type: 'Bearer',
    expires_in: 3600,
    id_token: sign(client, {
      nonce: person === 'bad-nonce' ? 'wrong' : nonce,
      ...(person === 'linked' || person === 'staff'
        ? { 'https://exoln.com/mfa_at': Math.floor(Date.now() / 1000) }
        : {}),
      email,
      email_verified: person !== 'unverified',
      auth_time: Math.floor(Date.now() / 1000),
    }),
    access_token: sign('urn:target-firm:api', {
      azp: client,
      scope: accounts ? accountScope : customer ? issued.scope : baseScope,
      permissions:
        accounts || person === 'newcomer'
          ? []
          : customer
            ? [
                grant,
                ...reads,
                ...(issued.scope === submissionScope
                  ? [...writes, ...submissions]
                  : issued.scope === mutationScope
                    ? writes
                    : []),
              ]
            : [grant],
      'https://exoln.com/roles': customer
        ? ['user', 'subscriber', ...(person === 'pilot' ? ['client'] : [])]
        : person === 'newcomer'
          ? []
          : person === 'mixed'
            ? ['user', 'admin']
            : [account === 'staff' ? 'admin' : 'user'],
      'https://exoln.com/email': email,
      'https://exoln.com/email_verified': person !== 'unverified',
    }),
  });
}).listen(8080, '0.0.0.0');
