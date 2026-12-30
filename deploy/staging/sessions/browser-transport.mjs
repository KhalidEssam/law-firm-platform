// Disposable Docker stdin/stdout transport. No listening socket or external route.
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import https from 'node:https';
import http from 'node:http';

const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const read = (name) => readFileSync('/worker/' + name);
const ca = read('servers.crt');
const key = read('worker.key'),
  cert = read('worker.crt');
// The browser gets its own short-lived self-signed TLS endpoint. Never export
// the mTLS credentials or private CA. The web process pins this endpoint's SPKI.
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-keyout',
    '/tmp/local.key',
    '-out',
    '/tmp/local.crt',
    '-subj',
    '/CN=local-session-test',
    '-addext',
    'subjectAltName=DNS:target-firm-staging.rwaq.app,DNS:target-firm-staging.eu.auth0.com',
  ],
  { stdio: 'ignore' },
);
send({
  cert: readFileSync('/tmp/local.crt', 'utf8'),
  key: readFileSync('/tmp/local.key', 'utf8'),
});

function request({
  id,
  path,
  method,
  headers,
  body,
  person,
  invalidCertificate,
}) {
  const authorize = person !== undefined;
  const fail = () => send({ id, error: true });
  if (
    !Number.isSafeInteger(id) ||
    typeof path !== 'string' ||
    !(authorize
      ? path.startsWith('/authorize?')
      : /^\/(sessions|onboarding|customer)(\/|$)/.test(path))
  )
    return fail();
  const options = authorize
    ? {
        host: 'issuer',
        port: 8080,
        method: 'GET',
        headers: { 'x-local-person': person },
      }
    : {
        host: 'sessions-staging.rwaq.app',
        method,
        headers,
        ca,
        ...(!invalidCertificate && { key, cert }),
      };
  const client = authorize ? http : https;
  const req = client.request(
    { ...options, agent: false, path, timeout: 12000 },
    (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () =>
        send({ id, status: res.statusCode, headers: res.headers, text }),
      );
      res.on('error', fail);
    },
  );
  req.on('timeout', () => req.destroy());
  req.on('error', fail);
  req.end(authorize ? undefined : body);
}
for await (const line of createInterface({ input: process.stdin }))
  request(JSON.parse(line));
