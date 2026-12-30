// Test-only local Cloudflare adapter. All private requests go over a pipe
// to a Docker client which performs a real mTLS exchange with Caddy.
import { createServer } from 'node:https';
import { createServer as httpServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { createHash, X509Certificate } from 'node:crypto';
import { stagingWorker } from '../staging-policy.mjs';

export const site = 'https://target-firm-staging.rwaq.app';
export const issuer = 'https://target-firm-staging.eu.auth0.com';
const gateway = 'https://sessions-staging.rwaq.app';
const hostname = new URL(site).hostname;
const waiting = new Map();
let serial = 0;
const tls = new Promise((resolve) => {
  process.on('message', (response) => {
    if (response.cert) return resolve(response);
    waiting.get(response.id)?.(response);
  });
});
async function send(message) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error('transport timeout'));
    }, 45000);
    waiting.set(id, (reply) => {
      clearTimeout(timer);
      waiting.delete(id);
      if (reply.error) reject(new Error('private connection unavailable'));
      else resolve(reply);
    });
    process.send({ ...message, id });
  });
}
export const change = (control, reviewer) => send({ control, reviewer });
export const simulation = {
  person: 'pilot',
  invalidCertificate: false,
  stopIssuer: false,
};
export const calls = new Set();
export const failures = new Set();
export const counters = {};
// The local browsers share one gateway. Leave headroom for automatic
// redirects and rotations within the server's 60 second read window.
const reads = [];
export async function paceNavigation() {
  while (reads.length && reads[0] + 61000 <= Date.now()) reads.shift();
  if (reads.length >= 70) {
    console.log('Workspace journey waiting for the shared read window');
    await new Promise((done) =>
      setTimeout(
        done,
        Math.max(0, reads[reads.length - 1] + 61000 - Date.now()),
      ),
    );
  }
}
const binding = {
  async fetch(url, init) {
    const { origin, pathname, search } = new URL(url);
    if (
      origin !== gateway ||
      (search &&
        !/^\/customer\/(consultations|opinions|cases|calls|documents|invoices|transactions|refunds|disputes|notifications|tickets)\?page=[1-9]\d{0,3}$/.test(
          pathname + search,
        )) ||
      init.redirect !== 'error' ||
      init.cache !== 'no-store'
    )
      throw new Error('invalid session request');
    const method = init.method;
    const operation =
      method + ' ' + pathname.replace(/\/[0-9a-f-]{36}(?=\/|$)/, '/:id');
    if (operation === 'GET /sessions/current') reads.push(Date.now());
    counters[operation] = (counters[operation] ?? 0) + 1;
    const reply = await send({
      method,
      path: pathname + search,
      headers: init.headers,
      body: init.body,
      invalidCertificate: simulation.invalidCertificate,
    });
    if (reply.status < 300) calls.add(operation);
    if (simulation.drop === operation && reply.status < 300) {
      simulation.drop = null;
      throw new Error('Simulated lost response after commit');
    }
    if (pathname.startsWith('/customer/') && method !== 'GET')
      console.log('7I mutation ' + method + ' ' + reply.status);
    if (
      !reply.headers['cache-control']?.includes('no-store') ||
      reply.headers['set-cookie']
    )
      failures.add('cache');
    return new Response(reply.text || null, {
      status: reply.status,
      headers: reply.headers,
    });
  },
};
function listen(server) {
  server.listen(0, '127.0.0.1');
  return once(server, 'listening').then(() => server.address().port);
}
async function forward(req, port) {
  const body = Buffer.from(await req.arrayBuffer());
  const url = new URL(req.url);
  return new Promise((resolve, reject) => {
    const headers = Object.fromEntries(req.headers);
    delete headers['transfer-encoding'];
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path: url.pathname + url.search,
        method: req.method,
        headers: {
          ...headers,
          host: hostname,
          'x-forwarded-proto': 'https',
          'accept-encoding': 'identity',
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const headers = new Headers();
          for (const [k, v] of Object.entries(res.headers))
            for (const h of [].concat(v)) headers.append(k, h);
          resolve(
            new Response(chunks.length ? Buffer.concat(chunks) : null, {
              status: res.statusCode,
              headers,
            }),
          );
        });
      },
    );
    upstream.on('error', reject);
    upstream.end(body);
  });
}

export async function startEdge() {
  if (!process.send || !process.env.SESSION_BFF_KEY)
    throw new Error('Requires disposable runner');
  Object.assign(process.env, {
    TARGET_SESSION_MODE: 'isolated',
    TARGET_DEPLOYMENT_MODE: 'local-isolated',
    AUTH0_MODE: 'disabled',
    PUBLIC_CATALOG_PREVIEW: 'false',
    APP_BASE_URL: site,
    API_ORIGIN: 'https://api-staging.rwaq.app',
    SESSION_API_ORIGIN: gateway,
    DISABLE_LOCAL_API_FALLBACK: 'true',
  });
  const env = { ...process.env, SESSION_MTLS: binding };
  globalThis[Symbol.for('__cloudflare-context__')] = { env };
  // The test disallows ordinary API fetches, even when the certificate is missing.
  globalThis.fetch = async () => {
    failures.add('unbound');
    throw new Error('unbound fetch');
  };
  const { default: next } = await import('next');
  const app = next({ dev: false, dir: process.cwd(), hostname, port: 443 });
  await app.prepare();
  const local = httpServer(app.getRequestHandler());
  const nextPort = await listen(local);
  const worker = stagingWorker({ fetch: (req) => forward(req, nextPort) });
  const options = await tls;
  const edge = createServer(options, async (req, res) => {
    try {
      const origin = 'https://' + req.headers.host;
      if (
        origin === issuer &&
        req.method === 'GET' &&
        req.url.startsWith('/authorize?')
      ) {
        if (req.headers.cookie || req.headers.authorization)
          failures.add('cross-origin');
        const auth = await send({ path: req.url, person: simulation.person });
        if (
          auth.status !== 303 ||
          !auth.headers.location.startsWith(site + '/session/callback?')
        )
          throw new Error('authorize');
        if (simulation.stopIssuer) await change('issuerDown');
        return res
          .writeHead(303, {
            location: auth.headers.location,
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
          })
          .end();
      }
      if (
        origin !== site ||
        !req.url.startsWith('/') ||
        req.url.startsWith('//')
      )
        return res.writeHead(404).end();
      const headers = new Headers(req.headers);
      headers.set('cf-connecting-ip', '192.0.2.1');
      const pieces = [];
      for await (const b of req) pieces.push(b);
      const response = await worker.fetch(
        new Request(site + req.url, {
          method: req.method,
          headers,
          body: pieces.length ? Buffer.concat(pieces) : undefined,
        }),
        env,
      );
      const out = Object.fromEntries(response.headers);
      if (
        req.method === 'POST' &&
        req.url.startsWith('/session/') &&
        req.headers.origin !== site
      )
        failures.add('origin');
      if (
        req.url.startsWith('/session/callback?') &&
        out['referrer-policy'] !== 'no-referrer'
      )
        failures.add('callback policy');
      delete out['transfer-encoding'];
      delete out.connection;
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out['set-cookie'] = cookies;
      const data = Buffer.from(await response.arrayBuffer());
      if (req.url.startsWith('/session')) {
        if (!out['cache-control']?.includes('no-store'))
          failures.add('browser cache');
        if (
          data.includes(env.SESSION_BFF_KEY) ||
          /ob1_|tf1_|PRIVATE-BODY|PRIVATE-SUBJECT|@example.invalid|eyJ[a-zA-Z0-9_-]+\.eyJ/.test(
            data.toString(),
          )
        )
          failures.add('payload');
      }
      res.writeHead(response.status, out).end(data);
    } catch (error) {
      console.log('7F edge failure ' + error.name);
      failures.add('edge');
      res.writeHead(502).end();
    }
  });
  const port = await listen(edge);
  const pin = createHash('sha256')
    .update(
      new X509Certificate(options.cert).publicKey.export({
        format: 'der',
        type: 'spki',
      }),
    )
    .digest('base64');
  return {
    args: [
      '--no-proxy-server',
      '--ignore-certificate-errors-spki-list=' + pin,
      '--host-resolver-rules=MAP ' +
        hostname +
        ' 127.0.0.1:' +
        port +
        ',MAP ' +
        new URL(issuer).hostname +
        ' 127.0.0.1:' +
        port +
        ',MAP * ~NOTFOUND',
    ],
    async close() {
      edge.close();
      edge.closeAllConnections();
      local.close();
      local.closeAllConnections();
      await app.close();
    },
  };
}
