import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, randomInt } from 'node:crypto';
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
import { DocumentModule } from '../src/infrastructure/modules/document.module';
import {
  CLOUDINARY_PROVIDER,
  S3_PROVIDER,
  DocumentStorageService,
} from '../src/core/application/document/services/storage';
import { RoutingModule } from '../src/infrastructure/modules/routing.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RolesGuard } from '../src/auth/roles.guard';
import { PermissionsGuard } from '../src/auth/permissions.guard';
import { NotificationIntegrationService } from '../src/core/application/notification/notification-integration.service';
import type { AuthorizationActor } from '../src/core/application/auth/authorization-actor';

const local = process.argv.includes('--local-rollback');
async function verify(db: PrismaClient) {
  const actors: Record<string, AuthorizationActor> = {};
  const permissions =
    'create read assign update complete cancel dispute upload-document send-message rate view-statistics update-sla'
      .split(' ')
      .map((a) => 'consultation:' + a);
  const role =
    (await db.role.findUnique({ where: { name: 'provider' } })) ??
    (await db.role.create({
      data: { id: -randomInt(10000, 2000000000), name: 'provider' },
    }));
  for (const [name, roleName] of Object.entries({
    owner: 'subscriber',
    other: 'subscriber',
    first: 'provider',
    second: 'provider',
    inactive: 'provider',
    admin: 'admin',
    manager: 'manager',
    analytics: 'analytics',
    system: 'system',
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
  let notifications = 0;
  const notify = async () => {
    notifications++;
  };
  const module = await Test.createTestingModule({
    imports: [RoutingModule, DocumentModule],
  })
    .overrideProvider(CLOUDINARY_PROVIDER)
    .useValue({})
    .overrideProvider(S3_PROVIDER)
    .useValue({})
    .overrideProvider(DocumentStorageService)
    .useValue({})
    .overrideProvider(PrismaService)
    .useValue(db)
    .overrideProvider(NotificationIntegrationService)
    .useValue({
      notifyConsultationAssignedToSubscriber: notify,
      notifyConsultationAssignedToProvider: notify,
      notifyConsultationCompleted: notify,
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
    const base = '/consultation-requests';
    async function http(
      actor: string,
      method: 'get' | 'post' | 'put',
      path: string,
      status: number,
      data?: object,
    ) {
      const route =
        path.startsWith('/admin/') || path.startsWith('/documents')
          ? path
          : base + path;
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
          method + ' ' + path.split('?')[0].replace(/^\/[a-f\d-]{36}/, '/:id'),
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
      status = 201,
    ) => http(actor, 'post', path, status, data);
    const put = (
      actor: string,
      path: string,
      data: object = {},
      status = 200,
    ) => http(actor, 'put', path, status, data);
    const body = {
      consultationType: 'legal_advice',
      subject: 'Contract review',
      description: 'Please review this sample contract.',
    };
    await get('anonymous', '', 401);
    await post('owner', '', { ...body, subscriberId: uid('other') }, 400);
    await post('admin', '', body, 403);
    const { id } = await post('owner', '', body);
    const path = '/' + id;
    const saved = () =>
      db.consultationRequest.findUniqueOrThrow({ where: { id } });
    assert.equal((await saved()).subscriberId, uid('owner'));
    const other = await post('other', '', body);
    const deleted = await post('owner', '', body);
    await db.consultationRequest.update({
      where: { id: deleted.id },
      data: { deletedAt: new Date() },
    });
    await get('admin', '/' + deleted.id, 404);
    await put(
      'admin',
      '/' + deleted.id + '/assign',
      { providerId: uid('first') },
      404,
    );
    for (const list of ['', '/my/consultations']) {
      const result = await get('owner', list + '?subscriberId=' + uid('other'));
      assert.deepEqual(
        result.data.map((x: { id: string }) => x.id),
        [id],
      );
      assert.equal(result.pagination.total, 1);
    }
    assert.equal((await get('owner', path)).id, id);
    await get('other', path, 404);
    await get('first', path, 404);
    await get('limited', path, 403);
    await get('manager', '/statistics/overview', 403);
    await get('first', '/statistics/overview', 403);
    assert.equal((await get('analytics', '/statistics/overview')).total, 2);
    await post('owner', '/sla/update', {}, 403);
    await db.consultationRequest.update({
      where: { id },
      data: {
        slaDeadline: new Date(Date.now() - 60000),
        slaStatus: 'on_track',
      },
    });
    assert.ok((await post('system', '/sla/update')).updatedIds.includes(id));
    assert.equal((await saved()).slaStatus, 'breached');
    assert.deepEqual((await post('system', '/sla/update')).updatedIds, []);
    await put('other', path + '/cancel', {}, 404);
    await put('other', '/' + other.id + '/cancel', {
      reason: 'No longer needed',
    });
    assert.equal(
      (
        await db.consultationRequest.findUniqueOrThrow({
          where: { id: other.id },
        })
      ).status,
      'cancelled',
    );
    const assign = path + '/assign';
    await put('manager', assign, { providerId: uid('first') }, 403);
    await put('limited', assign, { providerId: uid('first') }, 403);
    for (const name of ['owner', 'other', 'inactive'])
      await put('admin', assign, { providerId: uid(name) }, 404);
    const firstUser = uid('first');
    await db.providerProfile.updateMany({
      where: { userId: firstUser },
      data: { isActive: false },
    });
    await put('admin', assign, { providerId: firstUser }, 404);
    await db.providerProfile.updateMany({
      where: { userId: firstUser },
      data: { isActive: true },
    });
    await db.userRole.updateMany({
      where: { userId: firstUser },
      data: { deletedAt: new Date() },
    });
    await put('admin', assign, { providerId: firstUser }, 404);
    await db.userRole.updateMany({
      where: { userId: firstUser },
      data: { deletedAt: null },
    });
    assert.equal((await saved()).assignedProviderId, null);
    assert.equal(notifications, 0);
    await put('admin', assign, { providerId: uid('first') });
    assert.equal((await saved()).assignedProviderId, uid('first'));
    assert.equal(notifications, 2);
    await put('admin', assign, { providerId: uid('second') }, 409);
    assert.equal((await get('first', '/assigned/me')).data[0].id, id);
    assert.equal(
      (await get('second', '?assignedProviderId=' + uid('first'))).pagination
        .total,
      0,
    );
    await put('second', path + '/in-progress', {}, 404);
    await put('first', path + '/in-progress');
    assert.equal((await saved()).status, 'in_progress');
    const routing = {
      requestId: id,
      requestType: 'consultation',
      newProviderId: uid('second'),
      reason: 'Provider handover',
    };
    await post('first', '/admin/routing/reassign', routing, 403);
    await post('owner', '/admin/routing/auto-assign', routing, 403);
    await post('admin', '/admin/routing/reassign', routing);
    assert.equal((await saved()).assignedProviderId, uid('second'));
    await get('first', path, 404);
    await post(
      'first',
      path + '/messages',
      { message: 'After reassignment' },
      404,
    );
    assert.equal((await get('first', '/assigned/me')).pagination.total, 0);
    await put('first', path + '/complete', {}, 404);
    await db.providerUser.updateMany({
      where: { userId: uid('second') },
      data: { isActive: false },
    });
    await get('second', path, 404);
    await get('second', '/assigned/me', 404);
    await db.providerUser.updateMany({
      where: { userId: uid('second') },
      data: { isActive: true },
    });
    const message = { message: 'Please review the attachment.' };
    await post('other', path + '/messages', message, 404);
    await post(
      'owner',
      path + '/messages',
      { ...message, senderId: uid('other') },
      400,
    );
    await post(
      'owner',
      path + '/messages',
      { ...message, messageType: 'system' },
      400,
    );
    const sent = await post('second', path + '/messages', message);
    assert.equal(
      (await db.requestMessage.findUniqueOrThrow({ where: { id: sent.id } }))
        .senderId,
      uid('second'),
    );
    const doc = await db.document.create({
      data: {
        uploadedBy: uid('owner'),
        fileName: 'test.pdf',
        fileType: 'application/pdf',
        fileUrl: 'https://example.test/test.pdf',
        fileSize: 100,
      },
    });
    const attachment = { documentId: doc.id };
    const file = '/documents/' + doc.id;
    await get('owner', file);
    await get('other', file, 404);
    await get('other', file + '/signed-url', 404);
    assert.equal(
      (await get('other', '/documents?uploadedBy=' + uid('owner'))).total,
      0,
    );
    assert.equal(
      (await get('owner', '/documents?uploadedBy=' + uid('owner'))).total,
      1,
    );
    await get('other', '/documents/request/unknown/' + id, 400);
    await post('other', path + '/documents', attachment, 404);
    await post('second', path + '/documents', attachment, 404);
    await post(
      'owner',
      path + '/documents',
      { ...attachment, fileUrl: 'https://example.test/other' },
      400,
    );
    await post('owner', path + '/documents', attachment);
    await post('owner', path + '/documents', attachment, 404);
    assert.equal(
      (await db.document.findUniqueOrThrow({ where: { id: doc.id } }))
        .consultationId,
      id,
    );
    await get('owner', file, 404);
    await get('second', file + '/signed-url', 404);
    await get('other', '/documents/request/consultation/' + id, 404);
    assert.equal(
      (await get('owner', '/documents?uploadedBy=' + uid('owner'))).total,
      0,
    );
    await post('owner', path + '/rating', { rating: 5 }, 409);
    if (!local) {
      // Missing audit actor forces a foreign-key failure. All writes must roll back.
      actors.missing = { ...actors.admin, userId: randomUUID() };
      await put('missing', path + '/complete', {}, 500);
      assert.equal((await saved()).status, 'in_progress');
      assert.equal(notifications, 4);
    }
    await put('second', path + '/complete');
    assert.equal((await saved()).status, 'completed');
    assert.equal(notifications, 5);
    await put('second', path + '/complete', {}, 409);
    await post('other', path + '/rating', { rating: 5 }, 404);
    await post('admin', path + '/rating', { rating: 5 }, 403);
    if (local) await post('owner', path + '/rating', { rating: 5 });
    else {
      const rates = await Promise.all(
        [1, 2].map(() =>
          request(app.getHttpServer())
            .post(base + path + '/rating')
            .set('x-test-user', 'owner')
            .send({ rating: 5 }),
        ),
      );
      assert.deepEqual(rates.map((x) => x.status).sort(), [201, 409]);
      endpoints.add('post /:id/rating');
      checks += 2;
    }
    await post('owner', path + '/rating', { rating: 1 }, 409);
    const rating = await db.requestRating.findUniqueOrThrow({
      where: { consultationId: id },
    });
    assert.equal(rating.rating, 5);
    assert.equal(rating.subscriberId, uid('owner'));
    const reason = { reason: 'Please review the completion decision.' };
    await post('other', path + '/dispute', reason, 404);
    const completedAt = (await saved()).completedAt;
    await db.consultationRequest.update({
      where: { id },
      data: { completedAt: new Date(Date.now() - 49 * 3600000) },
    });
    await post('owner', path + '/dispute', reason, 409);
    await db.consultationRequest.update({
      where: { id },
      data: { completedAt },
    });
    await post('owner', path + '/dispute', reason);
    assert.equal((await saved()).status, 'disputed');
    await put('owner', path + '/cancel', {}, 409);
    const history = await db.requestStatusHistory.findMany({
      where: { consultationId: id },
    });
    assert.equal(history.length, 6);
    assert.ok(
      history.some(
        (h) => h.toStatus === 'completed' && h.changedBy === uid('second'),
      ),
    );
    const audit = await db.auditLog.findMany({ where: { entityId: id } });
    assert.equal(audit.length, 10);
    assert.ok(
      audit.some(
        (a) =>
          a.action === 'consultation.reassign' && a.userId === uid('admin'),
      ),
    );
    if (!local) {
      const race = await post('owner', '', body);
      const results = await Promise.all(
        ['first', 'second'].map((name) =>
          request(app.getHttpServer())
            .put(base + '/' + race.id + '/assign')
            .set('x-test-user', 'admin')
            .send({ providerId: uid(name) }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal(
        await db.requestStatusHistory.count({
          where: { consultationId: race.id, toStatus: 'assigned' },
        }),
        1,
      );
      assert.equal(
        await db.auditLog.count({
          where: { entityId: race.id, action: 'consultation.assign' },
        }),
        1,
      );
      assert.equal(notifications, 7);
    }
    assert.equal(endpoints.size, 15, JSON.stringify([...endpoints]));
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
  const db = new PrismaService();
  const counts = () =>
    Promise.all([
      db.user.count(),
      db.role.count(),
      db.userRole.count(),
      db.providerProfile.count(),
      db.providerUser.count(),
      db.document.count(),
      db.requestMessage.count(),
      db.requestRating.count(),
      db.consultationRequest.count(),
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
            await tx.consultationRequest.count(),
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

test('All 15 consultation endpoints through Nest and PostgreSQL', async () => {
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
