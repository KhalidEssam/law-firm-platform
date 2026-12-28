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
  const permissions = 'create read assign update manage delete'
    .split(' ')
    .map((a) => 'opinion:' + a);
  permissions.push('documents:verify', 'documents:delete');
  const role =
    (await db.role.findUnique({ where: { name: 'provider' } })) ??
    (await db.role.create({
      data: { id: -randomInt(10000, 2000000000), name: 'provider' },
    }));
  for (const [name, roleName] of Object.entries({
    owner: 'client',
    other: 'client',
    first: 'provider',
    second: 'provider',
    inactive: 'provider',
    admin: 'admin',
    manager: 'manager',
    analytics: 'analytics',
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
  let notifications = 0,
    uploads = 0;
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
    .useValue({
      hasAvailableProvider: () => true,
      upload: async ({ objectKey }: { objectKey: string }) => {
        uploads++;
        return {
          success: true,
          fileUrl: 'https://example.test/' + randomUUID(),
          provider: 'cloudinary',
          deliveryMode: 'authenticated',
          resourceType: 'raw',
          storageVersion: '1',
          publicId: objectKey,
          assetId: randomUUID(),
        };
      },
    })
    .overrideProvider(PrismaService)
    .useValue(db)
    .overrideProvider(NotificationIntegrationService)
    .useValue({
      notifyLegalOpinionAssignedToSubscriber: notify,
      notifyLegalOpinionAssignedToLawyer: notify,
      notifyLegalOpinionCompleted: notify,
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
    const base = '/legal-opinion-requests';
    async function http(
      actor: string,
      method: 'get' | 'post' | 'put' | 'delete',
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
      status = 200,
    ) => http(actor, 'post', path, status, data);
    const put = (
      actor: string,
      path: string,
      data: object = {},
      status = 200,
    ) => http(actor, 'put', path, status, data);
    const body = {
      opinionType: 'legal_analysis',
      subject: 'Opinion about a contract',
      legalQuestion:
        'Which contract terms are applicable to the proposed changes?',
      backgroundContext:
        'The parties are discussing the terms of a proposed contract. '.repeat(
          3,
        ),
      relevantFacts:
        'The proposed contract involves a renewal and a change in delivery terms. '.repeat(
          3,
        ),
      jurisdiction: { country: 'Saudi Arabia' },
    };
    const create = (as = 'owner') => post(as, '', body, 201);
    const reason = { reason: 'Please review the proposed decision.' };
    await get('anonymous', '', 401);
    await post('owner', '', { ...body, clientId: uid('other') }, 400);
    await post('admin', '', body, 403);
    const { id } = await create();
    const path = '/' + id;
    const stored = () =>
      db.legalOpinionRequest.findUniqueOrThrow({ where: { id } });
    assert.equal((await stored()).workflowStatus, 'draft');
    assert.equal((await stored()).subscriberId, uid('owner'));
    const other = await create('other');
    const legacy = await create();
    await db.legalOpinionRequest.update({
      where: { id: legacy.id },
      data: { workflowStatus: null },
    });
    assert.equal(
      (await get('owner', '/' + legacy.id)).status,
      'reconciliation_required',
    );
    await post('owner', '/' + legacy.id + '/submit', {}, 409);
    await post(
      'admin',
      '/' + legacy.id + '/assign',
      { lawyerId: uid('first') },
      409,
    );
    await get('owner', path);
    await get('other', path, 404);
    await get('first', path, 404);
    await get('manager', path, 403);
    await get('limited', path, 403);
    await get('owner', '', 403);
    await get('manager', '', 403);
    await get('manager', '/statistics', 403);
    const mine = await get('owner', '/my-requests?clientId=' + uid('other'));
    assert.equal(mine.pagination.total, 2);
    assert.ok(
      mine.data.every((o: { clientId: string }) => o.clientId === uid('owner')),
    );
    assert.equal(
      (await get('admin', '?clientId=' + uid('other'))).pagination.total,
      1,
    );
    assert.equal((await get('admin', '/statistics')).total, 3);
    assert.equal(
      (await get('admin', '/statistics?clientId=' + uid('other'))).total,
      1,
    );
    const edit = {
      subject: 'Revised terms for a contract',
      includeCitations: false,
    };
    await put('other', path, edit, 404);
    await put('owner', path, { ...edit, userId: uid('other') }, 400);
    await put('owner', path, edit);
    assert.equal((await stored()).subject, edit.subject);
    assert.equal((await get('owner', path)).includeCitations, false);
    await post('other', path + '/submit', {}, 404);
    await post('other', path + '/cancel', reason, 404);
    await post('other', '/' + other.id + '/cancel', reason);
    assert.equal((await get('other', '/' + other.id)).status, 'cancelled');
    await post(
      'admin',
      '/' + other.id + '/assign',
      { lawyerId: uid('first') },
      409,
    );
    const assign = path + '/assign';
    await post('admin', assign, { lawyerId: uid('first') }, 409);
    await post('owner', path + '/submit');
    await post('owner', path + '/submit', {}, 409);
    await put('owner', path, edit, 409);
    assert.equal((await stored()).workflowStatus, 'submitted');
    await post('manager', assign, { lawyerId: uid('first') }, 403);
    await post('limited', assign, { lawyerId: uid('first') }, 403);
    for (const who of ['owner', 'other', 'inactive'])
      await post('admin', assign, { lawyerId: uid(who) }, 404);
    await db.providerProfile.update({
      where: { userId: uid('first') },
      data: { isActive: false },
    });
    await post('admin', assign, { lawyerId: uid('first') }, 404);
    await db.providerProfile.update({
      where: { userId: uid('first') },
      data: { isActive: true },
    });
    assert.equal(notifications, 0);
    await post('admin', assign, { lawyerId: uid('first') });
    assert.equal(notifications, 2);
    assert.equal((await stored()).assignedProviderId, uid('first'));
    await post('admin', assign, { lawyerId: uid('second') }, 409);
    assert.equal((await get('first', '/my-assignments')).data[0].id, id);
    assert.equal(
      (await get('second', '/my-assignments?assignedLawyerId=' + uid('first')))
        .pagination.total,
      0,
    );
    await post('second', path + '/start-research', {}, 404);
    await post('first', path + '/start-drafting', {}, 409);
    await post('first', path + '/start-research');
    const routing = {
      requestId: id,
      requestType: 'legal_opinion',
      newProviderId: uid('second'),
      reason: reason.reason,
    };
    await post('owner', '/admin/routing/auto-assign', routing, 403);
    await post('first', '/admin/routing/reassign', routing, 403);
    await post('admin', '/admin/routing/reassign', routing, 201);
    assert.equal((await stored()).workflowStatus, 'research_phase');
    assert.equal((await stored()).assignedProviderId, uid('second'));
    await get('first', path, 404);
    await post('first', path + '/start-drafting', {}, 404);
    assert.equal((await get('first', '/my-assignments')).pagination.total, 0);
    await db.userRole.updateMany({
      where: { userId: uid('second') },
      data: { deletedAt: new Date() },
    });
    await get('second', path, 404);
    await get('second', '/my-assignments', 404);
    await db.userRole.updateMany({
      where: { userId: uid('second') },
      data: { deletedAt: null },
    });
    await post('second', path + '/start-drafting');
    const docs = '/documents/request/legal_opinion/' + id;
    async function upload(as: string, status = 201) {
      const res = await request(app.getHttpServer())
        .post('/documents/upload/legal_opinion/' + id)
        .set('x-test-user', as)
        .field('category', 'evidence')
        .attach('file', Buffer.from('sample'), 'example.pdf');
      assert.equal(res.status, status, JSON.stringify(res.body));
      checks++;
      return res.body.id;
    }
    await upload('other', 404);
    await upload('first', 404);
    assert.equal(uploads, 0);
    const evidence = await upload('owner');
    const draft = await upload('second');
    assert.equal(uploads, 2);
    assert.equal(
      (await db.document.findUniqueOrThrow({ where: { id: draft } }))
        .opinionAudience,
      'internal',
    );
    assert.deepEqual(
      (await get('owner', docs)).data.map((f: { id: string }) => f.id),
      [evidence],
    );
    assert.equal((await get('second', docs)).data.length, 2);
    await get('other', docs, 404);
    await get('first', docs, 404);
    await get('other', '/documents/' + evidence, 404);
    await get('other', '/documents/' + draft + '/signed-url', 404);
    await get('other', '/documents?legalOpinionId=' + id, 403);
    assert.equal(
      (await get('other', '/documents?uploadedBy=' + uid('owner'))).total,
      0,
    );
    await put(
      'admin',
      '/documents/' + evidence + '/verify?legalOpinionId=' + id,
    );
    assert.equal(
      (await db.document.findUniqueOrThrow({ where: { id: evidence } }))
        .isVerified,
      true,
    );
    const reviewed = await db.document.findUniqueOrThrow({
      where: { id: evidence },
      include: { versions: { include: { reviews: true } } },
    });
    assert.equal(reviewed.category, 'evidence');
    assert.equal(reviewed.reviewStatus, 'verified');
    assert.equal(reviewed.versions[0].reviews[0].decision, 'verified');
    assert.equal(reviewed.versions[0].category, 'evidence');
    assert.ok(reviewed.versions[0].checksum);
    await http(
      'other',
      'delete',
      '/documents/' + evidence + '?legalOpinionId=' + id,
      403,
    );
    await http(
      'admin',
      'delete',
      '/documents/' + evidence + '?legalOpinionId=' + id,
      204,
    );
    assert.equal((await get('owner', docs)).data.length, 0);
    const delivered = await db.document.create({
      data: {
        legalOpinionId: id,
        opinionAudience: 'delivered',
        fileName: 'delivered.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        fileUrl: 'https://example.test/delivered',
        uploadedBy: uid('second'),
      },
    });
    await db.document.create({
      data: {
        legalOpinionId: id,
        fileName: 'unknown.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        fileUrl: 'https://example.test/unknown',
        uploadedBy: uid('second'),
      },
    });
    assert.equal((await get('owner', docs)).data.length, 0);
    await post('second', path + '/submit-for-review');
    assert.equal((await stored()).workflowStatus, 'internal_review');
    await post('second', path + '/request-revision', reason, 403);
    await post('admin', path + '/request-revision', reason);
    assert.equal((await stored()).workflowStatus, 'revision_requested');
    await post('second', path + '/start-drafting');
    assert.equal((await stored()).workflowStatus, 'revising');
    await post('second', path + '/submit-for-review');
    assert.equal((await get('admin', path)).draftVersion, 2);
    const cost = { amount: 250, currency: 'SAR' };
    const estimate = { estimatedCost: cost },
      pay = { paymentReference: randomUUID() };
    await post('manager', path + '/set-estimated-cost', estimate, 403);
    await post('admin', path + '/set-estimated-cost', estimate);
    await post('admin', path + '/complete', {}, 409);
    await post('manager', path + '/mark-as-paid', pay, 403);
    await post('admin', path + '/mark-as-paid', pay, 409);
    assert.equal((await stored()).paymentStatus, 'pending');
    await db.legalOpinionRequest.update({
      where: { id },
      data: { paymentStatus: 'paid', paymentReference: pay.paymentReference },
    });
    await post('admin', path + '/complete', {}, 409);
    await db.legalOpinionRequest.update({
      where: { id },
      data: { paymentStatus: 'pending', paymentReference: null },
    });
    // Only the test fixture plays the upstream settlement reconciler.
    await db.opinionSettlement.create({
      data: {
        opinionId: id,
        reference: pay.paymentReference,
        subscriberId: uid('other'),
        amount: 250,
        currency: 'SAR',
        verifiedAt: new Date(Date.now() - 60000),
      },
    });
    await post('admin', path + '/mark-as-paid', pay, 409);
    await db.opinionSettlement.update({
      where: { opinionId: id },
      data: { subscriberId: uid('owner'), amount: 240 },
    });
    await post('admin', path + '/mark-as-paid', pay, 409);
    await db.opinionSettlement.update({
      where: { opinionId: id },
      data: { amount: 250, currency: 'EUR' },
    });
    await post('admin', path + '/mark-as-paid', pay, 409);
    await db.opinionSettlement.update({
      where: { opinionId: id },
      data: { currency: 'SAR' },
    });
    await post(
      'admin',
      path + '/mark-as-paid',
      { ...pay, finalCost: { ...cost, amount: 10 } },
      409,
    );
    await post('admin', path + '/mark-as-paid', pay);
    assert.equal((await stored()).paymentStatus, 'paid');
    await post('admin', path + '/mark-as-paid', pay, 409);
    await db.opinionSettlement.update({
      where: { opinionId: id },
      data: { reversedAt: new Date() },
    });
    await post('admin', path + '/complete', {}, 409);
    await db.opinionSettlement.update({
      where: { opinionId: id },
      data: { reversedAt: null },
    });
    if (!local) {
      actors.missing = { ...actors.admin, userId: randomUUID() };
      const before = await db.requestStatusHistory.count({
        where: { legalOpinionId: id },
      });
      await post('missing', path + '/complete', {}, 500);
      assert.equal((await stored()).workflowStatus, 'internal_review');
      assert.equal(
        await db.requestStatusHistory.count({ where: { legalOpinionId: id } }),
        before,
      );
      assert.equal(notifications, 4);
    }
    await post('admin', path + '/complete');
    assert.equal(notifications, 5);
    assert.equal((await stored()).workflowStatus, 'completed');
    assert.deepEqual(
      (await get('owner', docs)).data.map((f: { id: string }) => f.id),
      [delivered.id],
    );
    await post('admin', path + '/complete', {}, 409);
    await post(
      'admin',
      '/admin/routing/reassign',
      { ...routing, newProviderId: uid('first') },
      409,
    );
    assert.equal((await get('admin', '/statistics?isPaid=false')).total, 2);
    const reject = await create();
    await post('owner', '/' + reject.id + '/submit');
    await post('admin', '/' + reject.id + '/reject', reason);
    assert.equal((await get('owner', '/' + reject.id)).status, 'rejected');
    await http('manager', 'delete', '/' + reject.id, 403);
    await http('limited', 'delete', '/' + reject.id, 403);
    await http('system', 'delete', '/' + reject.id, 204);
    await get('admin', '/' + reject.id, 404);
    await post(
      'admin',
      '/' + reject.id + '/assign',
      { lawyerId: uid('first') },
      404,
    );
    assert.equal((await get('admin', '/statistics')).total, 3);
    assert.equal((await get('admin', '')).pagination.total, 3);
    const history = await db.requestStatusHistory.findMany({
      where: { legalOpinionId: id },
    });
    const audit = await db.auditLog.findMany({ where: { entityId: id } });
    assert.equal(history.length, 14);
    assert.equal(audit.length, 18);
    assert.ok(
      history.some(
        (h) => h.changedBy === uid('admin') && h.toStatus === 'completed',
      ),
    );
    assert.ok(
      audit.some(
        (a) => a.action === 'opinion.reassign' && a.userId === uid('admin'),
      ),
    );
    if (!local) {
      const race = await create();
      await post('owner', '/' + race.id + '/submit');
      const results = await Promise.all(
        ['first', 'second'].map((name) =>
          request(app.getHttpServer())
            .post(base + '/' + race.id + '/assign')
            .set('x-test-user', 'admin')
            .send({ lawyerId: uid(name) }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal(
        await db.auditLog.count({
          where: { entityId: race.id, action: 'opinion.assign' },
        }),
        1,
      );
      assert.equal(notifications, 7);
      // Starting research and cancelling from assigned are individually valid, but mutually exclusive.
      const assigned = await db.legalOpinionRequest.findUniqueOrThrow({
        where: { id: race.id },
      });
      const winner =
        assigned.assignedProviderId === uid('first') ? 'first' : 'second';
      const root = base + '/' + race.id;
      const transitions = await Promise.all([
        request(app.getHttpServer())
          .post(root + '/start-research')
          .set('x-test-user', winner),
        request(app.getHttpServer())
          .post(root + '/cancel')
          .set('x-test-user', 'owner')
          .send(reason),
      ]);
      assert.deepEqual(transitions.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      const final = await db.legalOpinionRequest.findUniqueOrThrow({
        where: { id: race.id },
      });
      assert.equal(
        final.workflowStatus,
        transitions[0].status === 200 ? 'research_phase' : 'cancelled',
      );
      assert.equal(
        await db.requestStatusHistory.count({
          where: { legalOpinionId: race.id, fromStatus: 'assigned' },
        }),
        1,
      );
      assert.equal(
        await db.auditLog.count({
          where: {
            entityId: race.id,
            action: { in: ['opinion.research', 'opinion.cancel'] },
          },
        }),
        1,
      );
    }
    assert.equal(endpoints.size, 19, JSON.stringify([...endpoints]));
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
      db.opinionSettlement.count(),
      db.requestRating.count(),
      db.legalOpinionRequest.count(),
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
            await tx.legalOpinionRequest.count(),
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

test('All 19 legal opinion endpoints through Nest and PostgreSQL', async () => {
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
