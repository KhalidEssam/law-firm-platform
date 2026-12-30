// A separate process is essential. The flag controls Nest's module graph at import time.
process.env.TARGET_SESSION_MODE = 'isolated';
process.env.TARGET_DEPLOYMENT_MODE = 'local-isolated';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { database } from './support/ownership-fixtures';
import { startApp } from './support/authenticated-test-app';
import { auth0Config } from '../src/config/auth0';
import { FeaturePolicy } from '../src/features/feature.module';
import { SessionOidc } from '../src/auth/sessions/session-oidc';
import {
  limits,
  secret,
  sessionConfig,
  sessionMode,
  digest,
  callback,
} from '../src/auth/sessions/session.config';
import { IdentitySessionRevoker } from '../src/core/application/auth/ports/identity-challenge.port';
import { LocalRevoker } from '../src/auth/sessions/local-revoker';

class LocalOidc extends SessionOidc {
  protected async client() {
    const client = await super.client();
    client.oidc.allowInsecureRequests(client.config);
    return client;
  }
}
test(
  'SESSION-01 local signed code exchange, rotation, security transitions and isolation',
  { timeout: 120000 },
  async () => {
    assert.equal(sessionMode, true);
    const clientId = 'x'.repeat(32),
      clientSecret = secret(),
      bffKey = secret();
    const sub = 'auth0|' + randomUUID();
    const email = randomUUID() + '@example.invalid';
    const audience = 'urn:target-firm:api',
      permission = 'read:support-tickets';
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwt = new JwtService({ privateKey: key.privateKey });
    const pending = new Map<string, URL>();
    let issuer = '',
      issued = '',
      scenario = 'ok';
    const provider = createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/.well-known/jwks.json') {
        res.end(
          JSON.stringify({
            keys: [
              {
                ...key.publicKey.export({ format: 'jwk' }),
                alg: 'RS256',
                use: 'sig',
                kid: 'local',
              },
            ],
          }),
        );
        return;
      }
      if (req.url !== '/oauth/token' || req.method !== 'POST') {
        res.writeHead(404).end();
        return;
      }
      let raw = '';
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => {
        raw += chunk;
      });
      req.on('end', () => {
        const params = new URLSearchParams(raw);
        const code = params.get('code') ?? '';
        const start = pending.get(code);
        const pkce = createHash('sha256')
          .update(params.get('code_verifier') ?? '')
          .digest('base64url');
        if (
          !start ||
          pkce !== start.searchParams.get('code_challenge') ||
          params.get('redirect_uri') !== callback ||
          params.get('client_secret') !== clientSecret ||
          params.get('client_id') !== clientId
        ) {
          res.writeHead(400).end('{"error":"invalid_grant"}');
          return;
        }
        pending.delete(code);
        const now = Math.floor(Date.now() / 1000);
        const options = {
          issuer,
          algorithm: 'RS256' as const,
          keyid: 'local',
          expiresIn: 3600,
        };
        const who = scenario === 'unlinked' ? 'auth0|other' : sub;
        const id = jwt.sign(
          {
            sub: who,
            nonce:
              scenario === 'nonce'
                ? 'incorrect'
                : start.searchParams.get('nonce'),
            auth_time: scenario === 'stale' ? now - 600 : now,
            email,
            email_verified: true,
            'https://exoln.com/mfa_at': scenario === 'no-mfa' ? undefined : now,
          },
          { ...options, audience: clientId },
        );
        issued = jwt.sign(
          {
            sub: scenario === 'mismatch' ? 'auth0|different' : who,
            azp: scenario === 'wrong-client' ? 'other' : clientId,
            scope:
              scenario === 'no-scope'
                ? 'openid email'
                : 'openid email ' + permission,
            permissions: scenario === 'no-permission' ? [] : [permission],
            'https://exoln.com/roles': ['user'],
            'https://exoln.com/email': email,
            'https://exoln.com/email_verified': true,
          },
          {
            ...options,
            audience: scenario === 'audience' ? 'other' : audience,
          },
        );
        if (scenario === 'signature')
          issued = issued.split('.').slice(0, 2).join('.') + '.invalid';
        res.end(
          JSON.stringify({
            access_token: issued,
            id_token: id,
            token_type: 'Bearer',
            expires_in: 3600,
          }),
        );
      });
    });
    provider.listen(0, '127.0.0.1');
    await once(provider, 'listening');
    try {
      const domain =
        'http://127.0.0.1:' + (provider.address() as AddressInfo).port;
      issuer = domain + '/';
      const config = {
        tenant: auth0Config({
          AUTH0_DOMAIN: domain,
          AUTH0_ALLOWED_CLIENT_IDS: clientId,
          AUTH0_AUDIENCE: audience,
          NODE_ENV: 'test',
        }),
        clientId,
        clientSecret,
        bffKey,
      };
      const exercise: Parameters<typeof database>[1] = async (db) => {
        const h = await startApp(
          db,
          { domain, clientId },
          { config, oidc: new LocalOidc(config, new FeaturePolicy()) },
        );
        try {
          assert.throws(() => sessionConfig());
          assert.ok(h.app.get(IdentitySessionRevoker) instanceof LocalRevoker);
          assert.equal(limits(['admin']).devices, 3);
          const role = await db.role.findUniqueOrThrow({
            where: { name: 'user' },
          });
          const user = await db.user.create({
            data: {
              email,
              username: randomUUID(),
              profileStatus: 'active',
              roles: { create: { roleId: role.id } },
              identities: {
                create: {
                  issuer,
                  provider: 'auth0',
                  providerUserId: sub,
                  isPrimary: true,
                },
              },
            },
            include: { identities: true },
          });
          const id = user.identities[0].id;
          const api = request(h.app.getHttpServer() as Server);
          const bff = {
            'x-session-bff': bffKey,
            'x-session-client': digest('loopback'),
          };
          const headers = (token: string) => ({
            ...bff,
            Authorization: 'Bearer ' + token,
          });
          const begin = async () => {
            const r = await api.post('/sessions/start').set(bff).expect(201);
            const { browser, location } = r.body as {
              browser: string;
              location: string;
            };
            const url = new URL(location);
            assert.equal(url.origin, domain);
            assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
            assert.equal(url.searchParams.get('max_age'), '0');
            assert.ok(
              !url.searchParams.get('scope')?.includes('offline_access'),
            );
            const code = secret();
            pending.set(code, url);
            return { browser, state: url.searchParams.get('state')!, code };
          };
          const finish = (body: object) =>
            api.post('/sessions/callback').set(bff).send(body);
          const login = async () => {
            const r = await finish(await begin()).expect(201);
            return (r.body as { token: string }).token;
          };
          const list = (t: string) => api.get('/sessions').set(headers(t));
          const rotate = (t: string) =>
            api.post('/sessions/rotate').set(headers(t));
          await api.post('/sessions/start').expect(401);
          await api
            .post('/sessions/start')
            .set('x-session-bff', 'wrong')
            .expect(401);
          await finish({ access_token: 'no-exchange' }).expect(400);
          for (scenario of [
            'nonce',
            'wrong-client',
            'mismatch',
            'stale',
            'signature',
            'audience',
            'unlinked',
          ]) {
            const attempt = await begin();
            await finish(attempt).expect(scenario === 'unlinked' ? 403 : 401);
            await finish(attempt).expect(401);
          }
          scenario = 'ok';
          assert.equal(await db.applicationSession.count(), 0);
          const expired = await begin();
          await db.loginTransaction.update({
            where: { stateHash: digest(expired.state) },
            data: { expiresAt: new Date(0) },
          });
          await finish(expired).expect(401);
          const attempt = await begin();
          await finish({ ...attempt, browser: secret() }).expect(401);
          const pair = await Promise.all([finish(attempt), finish(attempt)]);
          assert.deepEqual(pair.map((r) => r.status).sort(), [201, 401]);
          const token = (
            pair.find((r) => r.status === 201)!.body as { token: string }
          ).token;
          assert.ok(/^tf1_/.test(token));
          assert.ok(
            await db.sessionCredential.findUnique({
              where: { digest: digest(token) },
            }),
          );
          await api.get('/users/me').set(headers(issued)).expect(401);
          const current = (t: string) =>
            api.get('/sessions/current').set(headers(t));
          const tickets = (t: string) =>
            api.get('/sessions/current/tickets').set(headers(t));
          for (const path of [
            '/sessions/current',
            '/sessions/current/tickets',
          ]) {
            await api
              .get(path)
              .set('Authorization', 'Bearer ' + token)
              .expect(401);
            await api.get(path).set(headers(issued)).expect(401);
          }
          const users = await db.user.count();
          const summary = await current(token)
            .expect(200)
            .expect('Cache-Control', /no-store/);
          const capabilities = {
            ownTickets: true,
            account: false,
            portal: false,
            work: false,
            admin: false,
          };
          assert.deepEqual(summary.body, {
            status: 'active',
            roles: ['user'],
            permissions: [permission],
            capabilities,
          });
          assert.equal(await db.user.count(), users);
          await tickets(token).expect(200, []);
          const other = await db.user.create({
            data: {
              email: randomUUID() + '@example.invalid',
              username: randomUUID(),
              profileStatus: 'active',
            },
          });
          const createdAt = new Date();
          const ticket = {
            subject: 'Confidential subject',
            description: 'Confidential description',
            category: 'general' as const,
            createdAt,
          };
          await db.supportTicket.createMany({
            data: [
              { ...ticket, subscriberId: user.id, ticketNumber: 'TKT-101' },
              { ...ticket, subscriberId: other.id, ticketNumber: 'TKT-102' },
              {
                ...ticket,
                subscriberId: user.id,
                ticketNumber: 'TKT-103',
                deletedAt: new Date(),
              },
            ],
          });
          const expected = [
            {
              ticketNumber: 'TKT-101',
              status: 'open',
              createdAt: createdAt.toISOString(),
            },
          ];
          await tickets(token)
            .expect(200, expected)
            .expect('Cache-Control', /no-store/);
          await tickets(token)
            .query({ userId: other.id })
            .expect(200, expected);
          const grant = { roleId: role.id, permission: { name: permission } };
          assert.equal(
            (
              await db.rolePermission.updateMany({
                where: grant,
                data: { deletedAt: new Date() },
              })
            ).count,
            1,
          );
          await current(token).expect(200, {
            status: 'active',
            roles: ['user'],
            permissions: [],
            capabilities: { ...capabilities, ownTickets: false },
          });
          await tickets(token).expect(403);
          await db.rolePermission.updateMany({
            where: grant,
            data: { deletedAt: null },
          });
          await tickets(token).expect(200, expected);
          for (scenario of ['no-scope', 'no-permission']) {
            const restricted = await login();
            await current(restricted).expect(200, {
              status: 'active',
              roles: ['user'],
              permissions: [],
              capabilities: { ...capabilities, ownTickets: false },
            });
            await tickets(restricted).expect(403);
            await api
              .delete('/sessions/current')
              .set(headers(restricted))
              .expect(204);
          }
          scenario = 'ok';
          await api
            .get('/users/me')
            .set('Authorization', 'Bearer ' + token)
            .expect(401);
          await api.get('/users/me').set(headers(token)).expect(200);
          await api
            .post(
              '/users/me/identity-challenges/' +
                randomUUID() +
                '/confirm-relink',
            )
            .set(headers(token))
            .send({ intent: 'relink', sessionScope: 'all_apps' })
            .expect(400);
          await api
            .get('/support-tickets/user/' + user.id)
            .set(headers(token))
            .expect(200);
          await api
            .get('/support-tickets/user/' + randomUUID())
            .set(headers(token))
            .expect(404);
          const devices = await list(token).expect(200);
          assert.doesNotMatch(
            devices.text,
            /digest|token|issuer|subject|tf1_/i,
          );
          await api
            .delete('/sessions/' + randomUUID())
            .set(headers(token))
            .expect(404);
          const results = await Promise.all([rotate(token), rotate(token)]);
          assert.deepEqual(results.map((r) => r.status).sort(), [201, 401]);
          await list(
            (results.find((r) => r.status === 201)!.body as { token: string })
              .token,
          ).expect(401);
          assert.equal(
            await db.sessionEvent.count({ where: { kind: 'reuse' } }),
            1,
          );
          const fresh = await login();
          const next = (await rotate(fresh).expect(201)).body as {
            token: string;
          };
          await list(next.token).expect(200);
          const activeId = (
            await db.sessionCredential.findUniqueOrThrow({
              where: { digest: digest(next.token) },
            })
          ).sessionId;
          await db.applicationSession.update({
            where: { id: activeId },
            data: { authenticatedAt: new Date(Date.now() - 301000) },
          });
          await api
            .delete('/sessions/all')
            .set(headers(next.token))
            .expect(403);
          await api
            .delete('/sessions/current')
            .set(headers(next.token))
            .expect(204);
          await list(next.token).expect(401);
          await current(next.token).expect(401);
          await tickets(next.token).expect(401);
          const old = await login();
          let recent = old;
          for (let i = 0; i < 5; i++) recent = await login();
          await list(old).expect(401);
          const active = (await list(recent)).body as {
            id: string;
            current: boolean;
          }[];
          assert.equal(active.length, 5);
          await api
            .delete('/sessions/' + active.find((r) => !r.current)!.id)
            .set(headers(recent))
            .expect(204);
          const outstanding = await begin();
          await api.delete('/sessions/all').set(headers(recent)).expect(204);
          await list(recent).expect(401);
          await finish(outstanding).expect(401);
          await new Promise((resolve) => setTimeout(resolve, 1100));
          const idle = await login();
          await db.applicationSession.updateMany({
            where: { revokedAt: null },
            data: { idleExpiresAt: new Date(0) },
          });
          await list(idle).expect(401);
          await current(idle).expect(401);
          const exp = await login();
          await db.applicationSession.updateMany({
            where: { revokedAt: null },
            data: {
              idleExpiresAt: new Date(0),
              absoluteExpiresAt: new Date(0),
            },
          });
          await list(exp).expect(401);
          await tickets(exp).expect(401);
          const removed = await login();
          const waiting = await begin();
          await db.userIdentity.update({
            where: { id },
            data: { deletedAt: new Date(), isPrimary: false },
          });
          await list(removed).expect(401);
          await h.app.get(IdentitySessionRevoker).revoke(issuer, sub);
          const restoredAt = new Date();
          await db.userIdentity.update({
            where: { id },
            data: { deletedAt: null, linkedAt: restoredAt, restoredAt },
          });
          await finish(waiting).expect(401);
          await list(removed).expect(401);
          assert.equal(
            (
              await db.sessionEpoch.findUniqueOrThrow({
                where: { key: 'identity:' + id },
              })
            ).version,
            2,
          );
          await new Promise((resolve) => setTimeout(resolve, 6200));
          scenario = 'no-mfa';
          await finish(await begin()).expect(403);
          scenario = 'ok';
          const restored = await login();
          await list(restored).expect(200);
          await db.userRole.updateMany({
            where: { userId: user.id },
            data: { deletedAt: new Date() },
          });
          await list(restored).expect(403);
          await current(restored).expect(403);
          await tickets(restored).expect(403);
          await db.user.update({
            where: { id: user.id },
            data: { profileStatus: 'suspended' },
          });
          await list(restored).expect(401);
          await current(restored).expect(401);
          assert.equal(await db.session.count(), 0);
        } finally {
          await h.close();
        }
      };
      await database(false, exercise, async (client) => {
        await client.query(
          readFileSync('deploy/staging/sessions/permissions.sql', 'utf8'),
        );
      });
    } finally {
      provider.close();
      provider.closeAllConnections();
    }
  },
);
