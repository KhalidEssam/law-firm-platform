import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import type { Harness } from './authenticated-test-app';
import type { JwtPayload } from '../../src/auth/types/authenticated-user.types';
import { delegated } from './staging-plan';

// Call only after Passport has verified the exact bearer. Never print its claims.
function evidence(
  token: string,
  expected?: { subject: string; clientId: string },
) {
  const claims = new JwtService().decode<JwtPayload>(token.slice(7));
  assert.ok(claims['https://exoln.com/login_at']);
  assert.ok(claims['https://exoln.com/session_started_at']);
  if (expected) {
    assert.ok(
      claims.sub === expected.subject && claims.azp === expected.clientId,
    );
    assert.ok(claims['https://exoln.com/email_verified'] === true);
    assert.deepEqual(claims['https://exoln.com/roles'], ['user']);
    assert.deepEqual(claims.permissions, [delegated]);
    assert.ok(claims.scope?.split(' ').includes(delegated));
  }
  return claims;
}

// Both test issuers pass through the actual Nest Passport/JWKS path.
// All account activation and revocation below is confined to test databases.
export async function tenantContract(
  db: PrismaClient,
  h: Harness,
  access: string,
  refreshed: string,
  idToken: string,
  afterRevocation: () => Promise<string>,
  expected?: { subject: string; clientId: string },
  insufficient: string[] = [],
) {
  const api = request(h.app.getHttpServer() as Server);
  const get = async (path: string, bearer: string, status: number) => {
    const res = await api.get(path).set('Authorization', bearer);
    if (res.status !== status)
      throw new Error(
        'Unexpected status ' +
          res.status +
          ' for ' +
          path.split('/').slice(0, 2).join('/') +
          ' expected ' +
          status,
      );
  };
  await get('/users/me', idToken, 401);
  const before = await db.user.count();
  await get('/users/me', access, 200);
  const claims = evidence(access, expected);
  await get('/users/me', access, 200);
  assert.equal(await db.user.count(), before + 1);
  const link = await db.userIdentity.findUniqueOrThrow({
    where: {
      issuer_providerUserId: { issuer: claims.iss, providerUserId: claims.sub },
    },
    include: { user: { include: { roles: { include: { role: true } } } } },
  });
  const userId = link.userId;
  assert.equal(await db.userIdentity.count({ where: { userId } }), 1);
  assert.equal(link.user.profileStatus, 'pending');
  assert.deepEqual(
    link.user.roles.map((r) => r.role.name),
    ['user'],
  );
  await get('/users/me/identities', access, 403);
  await db.user.update({
    where: { id: userId },
    data: { profileStatus: 'active' },
  });
  await get('/users/me/identities', access, 200);
  const tickets = '/support-tickets/user/' + userId;
  await get(tickets, access, 200);
  for (const token of insufficient) await get(tickets, token, 403);
  const other = await db.user.create({
    data: {
      username: randomUUID(),
      email: randomUUID() + '@example.test',
      profileStatus: 'active',
    },
  });
  await get('/support-tickets/user/' + other.id, access, 404);
  await get(tickets, refreshed, 200);
  const refresh = evidence(refreshed, expected);
  assert.ok(refresh.sub === claims.sub && refresh.iss === claims.iss);
  for (const name of [
    'https://exoln.com/session_started_at',
    'https://exoln.com/login_at',
  ] as const)
    assert.ok(refresh[name] === claims[name]);
  await db.userRole.updateMany({
    where: { userId },
    data: { deletedAt: new Date() },
  });
  await get('/users/me/identities', access, 403);
  await get(tickets, refreshed, 403);
  const latest = await afterRevocation();
  await get(tickets, latest, 403);
  // A permission loss in a different principal must not satisfy this check.
  const revoked = evidence(latest, expected);
  assert.ok(revoked.sub === claims.sub && revoked.iss === claims.iss);
  await get('/users/me', access, 403);
  assert.equal(
    await db.userRole.count({ where: { userId, deletedAt: null } }),
    0,
  );
}

export async function localTenantContract(db: PrismaClient, h: Harness) {
  const api = request(h.app.getHttpServer() as Server);
  for (const provider of ['auth0', 'google-oauth2']) {
    const sub = provider + '|' + randomUUID();
    const seconds = Math.floor(Date.now() / 1000) - 5;
    const extra = {
      'https://exoln.com/email': randomUUID() + '@example.test',
      'https://exoln.com/email_verified': true,
      'https://exoln.com/session_started_at': seconds,
      'https://exoln.com/login_at': seconds,
    };
    // Exercise both the least-privileged hosted contract and a local excess-role fixture.
    const minimal = provider === 'google-oauth2';
    const mint = (options: Record<string, unknown>) =>
      h.sign(sub, minimal ? ['user'] : ['user', 'system_admin'], [delegated], {
        ...extra,
        ...options,
      });
    for (const options of [
      { issuer: 'https://other.invalid/' },
      { audience: 'another-api' },
      { expiresIn: -1 },
    ]) {
      await api
        .get('/users/me')
        .set(
          'Authorization',
          h.sign(sub, ['user'], [delegated], extra, options),
        )
        .expect(401);
    }
    await api
      .get('/users/me')
      .set('Authorization', mint({ azp: 'management' }))
      .expect(401);
    await tenantContract(
      db,
      h,
      mint({}),
      mint({ gty: 'refresh_token' }),
      h.sign(sub, ['user'], [], extra, { audience: 'web' }),
      () => Promise.resolve(mint({ gty: 'refresh_token', jti: randomUUID() })),
      minimal ? { subject: sub, clientId: 'web' } : undefined,
      [mint({ scope: 'openid' }), mint({ permissions: [] })],
    );
    // A newly announced kid must trigger another JWKS fetch, then reach local revocation.
    await api.get('/users/me').set('Authorization', h.rotate(sub)).expect(403);
  }
  await api
    .get('/users/me')
    .set(
      'Authorization',
      h.sign('worker@clients', [], [delegated], { azp: 'unknown' }),
    )
    .expect(401);
  console.log(
    'Auth0 local issuer, onboarding, refresh evidence, ownership, revocation and rotated signing key verified',
  );
}
