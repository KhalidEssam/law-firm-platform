import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { temporaryPostgres } from './support/temporary-postgres';
import { CallRequestModule } from '../src/infrastructure/modules/call-request.module';
import {
  addCallPermissions,
  callRolePermissions,
} from '../prisma/call-permissions';
import { PrismaService } from '../src/prisma/prisma.service';
import { RolesGuard } from '../src/auth/roles.guard';
import { PermissionsGuard } from '../src/auth/permissions.guard';
import { NotificationIntegrationService } from '../src/core/application/notification/notification-integration.service';
import type { AuthorizationActor } from '../src/core/application/auth/authorization-actor';

const local = process.argv.includes('--local-rollback');
async function verify(db: PrismaClient) {
  const actors: Record<string, AuthorizationActor> = {};
  if (!local) {
    await db.role.createMany({
      data: Object.keys(callRolePermissions).map((name) => ({ name })),
    });
    await db.$transaction(addCallPermissions);
    await db.$transaction(addCallPermissions);
  }
  const grants: Record<string, string[]> = {};
  for (const [name, expected] of Object.entries(callRolePermissions)) {
    const stored = await db.rolePermission.findMany({
      where: {
        role: { name, deletedAt: null },
        permission: { name: { startsWith: 'call:' }, deletedAt: null },
        deletedAt: null,
      },
      select: { permission: { select: { name: true } } },
    });
    grants[name.replaceAll('_', ' ')] = stored.map((r) => r.permission.name);
    assert.deepEqual(
      grants[name.replaceAll('_', ' ')].sort(),
      [...expected].sort(),
    );
  }
  const role = await db.role.findUniqueOrThrow({ where: { name: 'provider' } });
  for (const [name, roleName] of Object.entries({
    owner: 'subscriber',
    other: 'subscriber',
    first: 'provider',
    second: 'provider',
    inactive: 'provider',
    lawyer: 'lawyer',
    admin: 'admin',
    manager: 'manager',
    partner: 'partner',
    platform: 'platform',
    system: 'system admin',
    limited: 'admin',
  })) {
    const userId = randomUUID();
    await db.user.create({
      data: {
        id: userId,
        email: userId + '@example.test',
        username: userId,
        profileStatus: 'active',
      },
    });
    const permissions = grants[roleName] ?? [
      'call:read',
      'call:conduct',
      'call:assign',
    ];
    if (roleName === 'lawyer') {
      const lawyer = await db.role.findUniqueOrThrow({
        where: { name: 'lawyer' },
      });
      await db.userRole.create({ data: { userId, roleId: lawyer.id } });
    }
    actors[name] = {
      userId,
      status: 'active',
      roles: ['user', roleName],
      permissions:
        name === 'limited'
          ? []
          : name === 'admin'
            ? [...permissions, 'routing:assign', 'routing:reassign']
            : permissions,
    };
    if (roleName === 'provider') {
      await db.userRole.create({ data: { userId, roleId: role.id } });
      const profile = await db.providerProfile.create({
        data: {
          userId,
          organizationName: name,
          licenseNumber: userId,
          verificationStatus: 'approved',
          isActive: true,
        },
      });
      await db.providerUser.create({
        data: {
          providerId: profile.id,
          userId,
          role: 'lawyer',
          canAcceptRequests: name !== 'inactive',
          isActive: true,
        },
      });
    }
  }
  const uid = (name: string) => actors[name].userId;
  const messages: unknown[] = [];
  const notify = async (payload: unknown) => {
    messages.push(payload);
  };
  const module = await Test.createTestingModule({
    imports: [CallRequestModule],
  })
    .overrideProvider(PrismaService)
    .useValue(db)
    .overrideProvider(NotificationIntegrationService)
    .useValue({
      notifyCallRequestCreated: notify,
      notifyCallRequestAssignedToSubscriber: notify,
      notifyCallRequestAssignedToProvider: notify,
      notifyCallScheduled: notify,
      notifyCallRescheduled: notify,
      notifyCallCancelled: notify,
      notifyCallCompleted: notify,
      notifyCallNoShow: notify,
    })
    .compile();
  const app = module.createNestApplication({ logger: false });
  const reflector = new Reflector();
  app.useGlobalGuards(
    {
      canActivate(ctx) {
        const req = ctx.switchToHttp().getRequest();
        const actor = actors[req.headers['x-test-user']];
        if (!actor) throw new UnauthorizedException();
        req.user = actor;
        return true;
      },
    },
    new RolesGuard(reflector),
    new PermissionsGuard(reflector),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.init();
  try {
    let checks = 0;
    const endpoints = new Set<string>();
    const base = '/call-requests';
    async function http(
      actor: string,
      method: 'get' | 'post' | 'patch' | 'delete',
      path: string,
      status: number,
      data?: object,
    ) {
      const route = path.startsWith('/admin/routing/') ? path : base + path;
      const req = request(app.getHttpServer())
        [method](route)
        .set('x-test-user', actor);
      const res = await (data ? req.send(data) : req);
      assert.equal(
        res.status,
        status,
        [actor, method, path, JSON.stringify(res.body)].join(' '),
      );
      if (status < 300 && route.startsWith(base))
        endpoints.add(
          method + ' ' + path.split('?')[0].replace(/[a-f\d-]{36}/g, ':id'),
        );
      checks++;
      return res.body;
    }
    const get = (actor: string, path: string, status = 200) =>
      http(actor, 'get', path, status);
    const post = (
      actor: string,
      path: string,
      data: object = {},
      status = 200,
    ) => http(actor, 'post', path, status, data);
    const patch = (
      actor: string,
      path: string,
      data: object = {},
      status = 200,
    ) => http(actor, 'patch', path, status, data);
    const body = {
      purpose: 'Confidential tenancy dispute',
      consultationType: 'civil',
    };
    const create = async (as = 'owner') =>
      (await post(as, '', body, 201)).callRequest;
    const cancel = (as: string, path: string, status = 200) =>
      http(as, 'delete', path, status, { reason: 'Changed plans' });
    const meeting = 'https://meet.google.com/abc-defg-hij';
    const later = (minutes: number) =>
      new Date(Date.now() + minutes * 60000).toISOString();
    const slot = (minutes: number) => ({
      scheduledAt: later(minutes),
      durationMinutes: 30,
    });
    const span = '?startDate=' + later(-1440) + '&endDate=' + later(1440);
    await get('anonymous', '', 401);
    await post('owner', '', { ...body, subscriberId: uid('other') }, 400);
    await post('owner', '', { ...body, assignedProviderId: uid('first') }, 400);
    await post('owner', '', { purpose: 'short' }, 400);
    await post('admin', '', body, 403);
    const { id } = await create(),
      path = '/' + id,
      other = await create('other');
    const stored = () => db.callRequest.findUniqueOrThrow({ where: { id } });
    const detail = async (as: string) => (await get(as, path)).callRequest;
    const historyOf = (name: string) => '/subscriber/' + uid(name);
    const callsOf = (name: string) => '/provider/' + uid(name);
    const providerId = uid('first');
    assert.equal((await stored()).subscriberId, uid('owner'));
    assert.equal((await detail('owner')).purpose, body.purpose);
    assert.equal((await detail('admin')).purpose, undefined);
    await get('other', path, 404);
    await get('first', path, 404);
    await get('owner', '/invalid-id', 400);
    for (const name of ['partner', 'manager', 'limited'])
      await get(name, path, 403);
    await get('owner', '', 403);
    await get('owner', '/admin/overdue', 403);
    await get('admin', '?limit=101', 400);
    await get('admin', '?orderBy=purpose', 400);
    await get('owner', historyOf('owner') + '?offset=-1', 400);
    await get('owner', historyOf('other'), 404);
    await get('owner', historyOf('other') + '/minutes' + span, 404);
    await get(
      'owner',
      historyOf('owner') + '/minutes?startDate=2030-01-01&endDate=2025-01-01',
      400,
    );
    await get(
      'owner',
      historyOf('owner') + '/minutes?startDate=2020-01-01&endDate=2025-01-01',
      400,
    );
    const mine = await get('owner', historyOf('owner'));
    assert.deepEqual(
      mine.callRequests.map((c: { id: string }) => c.id),
      [id],
    );
    assert.equal(mine.callRequests[0].purpose, undefined);
    assert.equal(
      (await get('platform', '?subscriberId=' + uid('other'))).total,
      1,
    );
    assert.equal((await get('system', '?limit=1')).total, 2);
    await cancel('other', path, 404);
    await cancel('first', path, 403);
    await post('owner', path + '/assign', { providerId }, 403);
    await post('limited', path + '/assign', { providerId }, 403);
    for (const name of ['owner', 'other', 'inactive'])
      await post('admin', path + '/assign', { providerId: uid(name) }, 400);
    await post(
      'admin',
      path + '/assign',
      { providerId, assignedBy: uid('other') },
      400,
    );
    assert.equal(messages.length, 2);
    await post('platform', path + '/assign', { providerId });
    await post('admin', path + '/assign', { providerId: uid('second') }, 409);
    await get('second', callsOf('first'), 404);
    await get('second', callsOf('first') + '/upcoming', 404);
    await get('owner', callsOf('first'), 403);
    assert.equal((await get('first', callsOf('first'))).callRequests.length, 1);
    assert.equal((await detail('first')).purpose, body.purpose);
    const schedule = path + '/schedule',
      reschedule = path + '/reschedule',
      link = path + '/call-link',
      start = path + '/start',
      end = path + '/end',
      absent = path + '/no-show';
    const future = { ...slot(60), callLink: meeting };
    await post('admin', '/' + other.id + '/assign', { providerId });
    await post('second', schedule, future, 404);
    await post('owner', schedule, future, 403);
    await post('first', start, {}, 409);
    await post('first', schedule, slot(-2), 409);
    await post('first', schedule, { ...future, durationMinutes: 121 }, 400);
    await post(
      'first',
      schedule,
      { ...future, callLink: 'https://example.org/meeting' },
      400,
    );
    await post('first', schedule, { ...future, platform: 'zoom' }, 400);
    await post('first', schedule, future);
    assert.equal((await detail('owner')).callLink, undefined);
    await post('first', '/' + other.id + '/schedule', future, 409);
    const adjacent = new Date(
      Date.parse(future.scheduledAt) + future.durationMinutes * 60000,
    ).toISOString();
    assert.deepEqual(
      await get(
        'first',
        callsOf('first') +
          '/availability?scheduledAt=' +
          adjacent +
          '&durationMinutes=15',
      ),
      { isAvailable: true },
    );
    await post('first', start, {}, 409);
    await post('first', absent, {}, 409);
    const avail =
      '/availability?scheduledAt=' + future.scheduledAt + '&durationMinutes=30';
    await get('second', callsOf('first') + avail, 404);
    await get('owner', callsOf('first') + avail, 403);
    await get(
      'first',
      callsOf('first') + '/availability?scheduledAt=bad&durationMinutes=0',
      400,
    );
    assert.deepEqual(await get('first', callsOf('first') + avail), {
      isAvailable: false,
    });
    assert.deepEqual(await get('admin', callsOf('first') + avail), {
      isAvailable: false,
    });
    const upcoming = await get('first', callsOf('first') + '/upcoming');
    assert.equal(upcoming.callRequests.length, 1);
    assert.equal(upcoming.callRequests[0].callLink, undefined);
    assert.equal(
      (await get('platform', '/admin/scheduled' + span)).callRequests.length,
      1,
    );
    await post('other', reschedule, slot(5), 404);
    await post('second', reschedule, slot(5), 404);
    await post('owner', reschedule, slot(5));
    assert.equal((await stored()).status, 'rescheduled');
    assert.equal((await stored()).callLink, null);
    await patch('second', link, { callLink: meeting }, 404);
    await patch('owner', link, { callLink: meeting }, 403);
    await patch(
      'first',
      link,
      { callLink: 'http://meet.google.com/test' },
      400,
    );
    await patch('first', link, { callLink: meeting });
    assert.equal((await detail('owner')).callLink, meeting);
    assert.equal((await detail('first')).callLink, meeting);
    assert.equal((await detail('platform')).callLink, undefined);
    assert.equal(
      (await get('first', callsOf('first') + '/upcoming')).callRequests[0]
        .status,
      'rescheduled',
    );
    const routing = {
      requestId: id,
      requestType: 'call',
      newProviderId: uid('second'),
      reason: 'Different professional requested',
    };
    await post('owner', '/admin/routing/auto-assign', routing, 403);
    await post('first', '/admin/routing/reassign', routing, 403);
    await post(
      'admin',
      '/admin/routing/reassign',
      { ...routing, newProviderId: uid('inactive') },
      400,
    );
    assert.equal((await stored()).callLink, meeting);
    await post('admin', '/admin/routing/reassign', routing, 201);
    assert.equal((await stored()).assignedProviderId, uid('second'));
    assert.equal((await stored()).callLink, null);
    assert.equal((await stored()).callLinkProviderId, null);
    assert.equal((await stored()).scheduledAt, null);
    await get('first', path, 404);
    await post('first', start, {}, 404);
    assert.deepEqual(
      (await get('first', callsOf('first'))).callRequests.map(
        (c: { id: string }) => c.id,
      ),
      [other.id],
    );
    await db.userRole.updateMany({
      where: { userId: uid('second') },
      data: { deletedAt: new Date() },
    });
    await get('second', path, 404);
    await get('second', callsOf('second'), 404);
    await post('second', schedule, slot(1), 404);
    await db.userRole.updateMany({
      where: { userId: uid('second') },
      data: { deletedAt: null },
    });
    await post('admin', schedule, { ...slot(3), callLink: meeting });
    await db.providerUser.updateMany({
      where: { userId: uid('second') },
      data: { isActive: false },
    });
    await get('second', path, 404);
    await post('second', start, {}, 404);
    assert.equal((await detail('owner')).callLink, undefined);
    await db.providerUser.updateMany({
      where: { userId: uid('second') },
      data: { isActive: true },
    });
    await post('second', reschedule, slot(4));
    await patch('admin', link, { callLink: meeting });
    await post('admin', start, {}, 403);
    await post('owner', start, {}, 403);
    await post('second', start, { providerId }, 400);
    await post('second', start);
    await post('second', start, {}, 409);
    await post('second', absent, {}, 409);
    await cancel('owner', path, 409);
    await post(
      'admin',
      '/admin/routing/reassign',
      { ...routing, newProviderId: providerId },
      409,
    );
    await patch('second', link, { callLink: meeting }, 409);
    await post('first', end, {}, 404);
    await post('admin', end, {}, 403);
    const recordingUrl = 'https://recordings.example.test/' + randomUUID();
    await post('second', end, { actualDuration: 999 }, 400);
    await post('second', end, { recordingUrl }, 409);
    await db.callRequest.update({
      where: { id },
      data: { callStartedAt: new Date(Date.now() - 17 * 60000) },
    });
    await db.callRecordingEvidence.create({
      data: {
        callRequestId: id,
        providerId,
        subscriberId: uid('owner'),
        recordingUrl,
        verifiedAt: new Date(),
      },
    });
    await post('second', end, { recordingUrl }, 409);
    await db.callRecordingEvidence.update({
      where: { callRequestId: id },
      data: { providerId: uid('second') },
    });
    const oldPermissions = actors.second.permissions;
    actors.second = { ...actors.second, permissions: ['call:conduct'] };
    await post('second', end, { recordingUrl }, 403);
    actors.second = { ...actors.second, permissions: oldPermissions };
    await post(
      'second',
      end,
      { recordingUrl: 'https://recordings.example.test/other' },
      409,
    );
    await db.callRecordingEvidence.update({
      where: { callRequestId: id },
      data: { subscriberId: uid('other') },
    });
    await post('second', end, { recordingUrl }, 409);
    await db.callRecordingEvidence.update({
      where: { callRequestId: id },
      data: { subscriberId: uid('owner'), revokedAt: new Date() },
    });
    await post('second', end, { recordingUrl }, 409);
    await db.callRecordingEvidence.update({
      where: { callRequestId: id },
      data: { revokedAt: null },
    });
    const beforeEnd = messages.length;
    const ended = await post('second', end, { recordingUrl });
    assert.equal(ended.callRequest.actualDuration, 17);
    await post('second', end, {}, 409);
    assert.equal(messages.length, beforeEnd + 1);
    assert.equal((await stored()).recordingUrl, recordingUrl);
    assert.equal((await detail('owner')).recordingAvailable, true);
    assert.equal((await detail('second')).recordingUrl, undefined);
    assert.equal((await detail('owner')).callLink, undefined);
    assert.equal((await detail('admin')).recordingAvailable, undefined);
    assert.equal(
      (await get('owner', historyOf('owner') + '/minutes' + span)).summary
        .totalMinutes,
      17,
    );
    assert.equal(
      (await get('other', historyOf('other') + '/minutes' + span)).summary
        .totalMinutes,
      0,
    );
    await db.callRecordingEvidence.update({
      where: { callRequestId: id },
      data: { revokedAt: new Date() },
    });
    assert.equal((await detail('owner')).recordingAvailable, false);
    const history = await db.requestStatusHistory.findMany({
      where: { callRequestId: id },
    });
    const audit = await db.auditLog.findMany({ where: { entityId: id } });
    assert.equal(history.length, 11);
    assert.equal(audit.length, history.length);
    assert.ok(history.every((h) => h.changedBy));
    assert.ok(
      audit.some(
        (a) => a.action === 'call.reassign' && a.userId === uid('admin'),
      ),
    );
    assert.ok(
      audit.some((a) => a.action === 'call.end' && a.userId === uid('second')),
    );
    for (const secret of [body.purpose, meeting, recordingUrl])
      assert.ok(!JSON.stringify([messages, audit]).includes(secret));
    await post(
      'admin',
      '/admin/routing/reassign',
      { ...routing, newProviderId: providerId },
      409,
    );
    await cancel('other', '/' + other.id);
    await cancel('other', '/' + other.id, 409);
    const missed = await create();
    const m = '/' + missed.id;
    await post('admin', m + '/assign', { providerId: uid('lawyer') });
    await post('lawyer', m + '/schedule', slot(10));
    await db.callRequest.update({
      where: { id: missed.id },
      data: {
        scheduledAt: new Date(Date.now() - 60000),
        callLink: meeting,
        callLinkProviderId: null,
      },
    });
    assert.equal((await get('owner', m)).callRequest.callLink, undefined);
    assert.equal((await get('admin', '/admin/overdue')).callRequests.length, 1);
    await post('second', m + '/no-show', {}, 404);
    await post('lawyer', m + '/no-show');
    assert.equal((await get('owner', m)).callRequest.status, 'no_show');
    await post('lawyer', m + '/no-show', {}, 409);
    await post('owner', m + '/reschedule', slot(6));
    await post('lawyer', m + '/start');
    await post('lawyer', m + '/end');
    const deleted = await create();
    await cancel('system', '/' + deleted.id);
    await db.callRequest.updateMany({
      where: { id: { in: [id, deleted.id] } },
      data: { deletedAt: new Date() },
    });
    await get('owner', path, 404);
    await get('admin', path, 404);
    await post('admin', path + '/assign', { providerId }, 404);
    assert.equal(
      (await get('owner', historyOf('owner') + '/minutes' + span)).summary
        .totalMinutes,
      0,
    );
    assert.equal(
      (await get('owner', historyOf('owner'))).callRequests.length,
      1,
    );
    assert.equal((await get('admin', '')).total, 2);
    if (!local) {
      const race = await create();
      actors.missing = { ...actors.admin, userId: randomUUID() };
      const sent = messages.length;
      await post('missing', '/' + race.id + '/assign', { providerId }, 500);
      assert.equal(messages.length, sent);
      assert.equal(
        await db.requestStatusHistory.count({
          where: { callRequestId: race.id },
        }),
        1,
      );
      assert.equal(
        (await db.callRequest.findUniqueOrThrow({ where: { id: race.id } }))
          .assignedProviderId,
        null,
      );
      const compete = (as: string, action: string, input: object) =>
        request(app.getHttpServer())
          .post(base + '/' + race.id + '/' + action)
          .set('x-test-user', as)
          .send(input);
      const results = await Promise.all(
        ['first', 'second'].map((name) =>
          compete('admin', 'assign', { providerId: uid(name) }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal(messages.length, sent + 2);
      const winner =
        (await db.callRequest.findUniqueOrThrow({ where: { id: race.id } }))
          .assignedProviderId === providerId
          ? 'first'
          : 'second';
      await post(winner, '/' + race.id + '/schedule', slot(2));
      await post(winner, '/' + race.id + '/start');
      const count = messages.length;
      const completed = await Promise.all([
        compete(winner, 'end', {}),
        compete(winner, 'end', {}),
      ]);
      assert.deepEqual(completed.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal(messages.length, count + 1);
      assert.equal(
        await db.auditLog.count({
          where: { entityId: race.id, action: 'call.end' },
        }),
        1,
      );
    }

    assert.equal(endpoints.size, 18, JSON.stringify([...endpoints]));
    console.log({
      checks,
      endpoints: [...endpoints],
      history: history.length,
      audit: audit.length,
    });
  } finally {
    await app.close();
  }
}

async function rollbackOnly() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '5432');
  assert.equal(url.pathname, '/exoln_lex_local');
  assert.equal(url.searchParams.has('host'), false);
  assert.equal(url.searchParams.has('port'), false);
  assert.equal(url.searchParams.has('database'), false);
  const db = new PrismaService();
  const counts = () =>
    Promise.all([
      db.user.count(),
      db.role.count(),
      db.userRole.count(),
      db.providerProfile.count(),
      db.providerUser.count(),
      db.permission.count(),
      db.rolePermission.count(),
      db.callRecordingEvidence.count(),
      db.callRequest.count(),
      db.requestStatusHistory.count(),
      db.auditLog.count(),
    ]);
  try {
    const before = await counts();
    const rollback = new Error('Rollback test fixtures');
    await assert.rejects(
      db.$transaction(
        async (tx) => {
          assert.equal(
            await tx.callRequest.count(),
            0,
            'Run the local check only on a fresh database',
          );
          const scoped = new Proxy(tx, {
            get(target, key) {
              if (key === 'onModuleInit' || key === 'onModuleDestroy')
                return undefined;
              if (key === '$transaction')
                return (
                  work: (client: Prisma.TransactionClient) => Promise<unknown>,
                ) => work(tx);
              return Reflect.get(target, key);
            },
          });
          await verify(scoped as PrismaClient);
          throw rollback;
        },
        { timeout: 60000, isolationLevel: 'Serializable' },
      ),
      (error) => error === rollback,
    );
    assert.deepEqual(await counts(), before);
    console.log(
      'Rollback verified on exoln_lex_local across',
      before.length,
      'tables',
    );
  } finally {
    await db.$disconnect();
  }
}

test('All 18 call request endpoints through Nest and PostgreSQL', async () => {
  if (local) return rollbackOnly();
  process.env.DATABASE_URL = 'postgresql://unavailable@127.0.0.1:1/forbidden';
  const cluster = await temporaryPostgres();
  try {
    const connection = new Client(cluster.config);
    await connection.connect();
    try {
      const root = join(__dirname, '../prisma/migrations');
      for (const name of readdirSync(root)
        .filter((name) => /^\d/.test(name))
        .sort()) {
        await connection.query(
          readFileSync(join(root, name, 'migration.sql'), 'utf8'),
        );
      }
    } finally {
      await connection.end();
    }
    const db = new PrismaClient({ adapter: new PrismaPg(cluster.config) });
    try {
      await verify(db);
    } finally {
      await db.$disconnect();
    }
  } finally {
    cluster.close();
  }
});
