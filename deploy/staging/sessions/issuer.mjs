// Synthetic issuer on the internal simulation network. No real accounts or client IDs.
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { SESSION_CLIENT_ID: client, SESSION_CLIENT_SECRET: secret } =
  process.env;
const issuer = 'https://target-firm-staging.eu.auth0.com/';
const used = new Set();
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
  if (req.url !== '/oauth/token' || req.method !== 'POST')
    return res.writeHead(404).end();
  let raw = '';
  for await (const piece of req) raw += piece;
  const params = new URLSearchParams(raw);
  const code = params.get('code') ?? '';
  const [prefix, nonce, challenge] = code.split('.');
  if (
    prefix !== 'fixture' ||
    !nonce ||
    used.has(code) ||
    params.get('grant_type') !== 'authorization_code' ||
    params.get('client_id') !== client ||
    params.get('client_secret') !== secret ||
    params.get('redirect_uri') !==
      'https://target-firm-staging.rwaq.app/session/callback' ||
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
      subject: 'auth0|pilot',
      algorithm: 'RS256',
      keyid: 'local',
      expiresIn: 3600,
    });
  const email = 'pilot@example.invalid';
  const grant = 'read:support-tickets';
  send({
    token_type: 'Bearer',
    expires_in: 3600,
    id_token: sign(client, {
      nonce,
      email,
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1000),
    }),
    access_token: sign('urn:target-firm:api', {
      azp: client,
      scope: 'openid email ' + grant,
      permissions: [grant],
      'https://exoln.com/roles': ['user'],
      'https://exoln.com/email': email,
      'https://exoln.com/email_verified': true,
    }),
  });
}).listen(8080, '0.0.0.0');
