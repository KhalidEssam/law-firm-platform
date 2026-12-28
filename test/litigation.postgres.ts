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
  // Mirror case grants for normal actors. Only document tests add synthetic grants.
  const grants: Record<string, string[]> = {
    subscriber: ['create', 'read', 'update'],
    provider: ['read', 'update'],
    lawyer: ['read', 'update'],
    platform: ['read', 'assign', 'manage'],
    admin: ['read', 'update', 'assign', 'manage', 'create'],
    manager: ['assign', 'read'],
    partner: ['update', 'read'],
    'system admin': ['delete'],
  };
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
    const permissions = grants[roleName].map((p) => 'case:' + p);
    if (name === 'admin' || name === 'other')
      permissions.push('documents:delete', 'documents:verify');
    if (roleName === 'lawyer') {
      const lawyer =
        (await db.role.findUnique({ where: { name: 'lawyer' } })) ??
        (await db.role.create({
          data: { id: -randomInt(10000, 2000000000), name: 'lawyer' },
        }));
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
      notifyLitigationCaseCreated: notify,
      notifyLitigationCaseAssignedToSubscriber: notify,
      notifyLitigationCaseAssignedToProvider: notify,
      notifyLitigationQuoteSent: notify,
      notifyLitigationQuoteAccepted: notify,
      notifyLitigationPaymentReceived: notify,
      notifyLitigationCaseActivated: notify,
      notifyLitigationCaseClosed: notify,
      notifyLitigationCaseCancelled: notify,
      notifyLitigationRefundProcessed: notify,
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
    const base = '/litigation-cases';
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
      caseType: 'civil',
      title: 'Contract litigation case',
      description:
        'Detailed background for the contract dispute and requested remedy.',
      caseDetails: {
        courtFileNumber: 'private',
        plaintiff: { name: 'A', type: 'individual' },
      },
    };
    const create = (as = 'owner') => post(as, '', body, 201);
    const quote = {
      amount: 250.35,
      currency: 'SAR',
      validUntil: new Date(Date.now() + 3600000).toISOString(),
      quoteDetails: { baseAmount: 250.35 },
    };
    const providerId = uid('first');
    await get('unknown', '', 401);
    await post('admin', '', body, 403);
    await post('owner', '', { ...body, subscriberId: uid('other') }, 400);
    await post(
      'owner',
      '',
      {
        ...body,
        caseDetails: {
          plaintiff: { name: 'A', type: 'company', assignedBy: 'forged' },
        },
      },
      400,
    );
    await post('owner', '', { ...body, title: 'short' }, 400);
    const { id } = await create();
    const path = '/' + id;
    const stored = () => db.litigationCase.findUniqueOrThrow({ where: { id } });
    const other = await create('other');
    assert.equal((await stored()).subscriberId, uid('owner'));
    for (const who of ['manager', 'limited', 'partner'])
      await get(who, path, 403);
    await get('other', path, 404);
    await get('first', path, 404);
    await get('owner', '', 403);
    await get('first', '/statistics', 403);
    await get('admin', '?sortBy=description', 400);
    await get('admin', '?limit=101', 400);
    await get('owner', '/my-cases?deletedAt=true', 400);
    const mine = await get('owner', '/my-cases?subscriberId=' + uid('other'));
    assert.equal(mine.pagination.total, 1);
    assert.equal(mine.data[0].id, id);
    assert.equal(mine.data[0].caseDetails, undefined);
    assert.equal(mine.data[0].description, undefined);
    assert.equal((await get('platform', '?limit=1')).pagination.total, 2);
    assert.equal(
      (await get('admin', '/statistics?subscriberId=' + uid('other'))).total,
      1,
    );
    await put('other', path, { title: body.title }, 404);
    await put('admin', path, { title: body.title }, 403);
    await put('owner', path, { caseId: other.id, userId: uid('other') }, 400);
    await put('owner', path, {}, 400);
    await put('owner', path, { courtName: 'Civil Court' });
    await post('other', path + '/cancel', {}, 404);
    await post('limited', path + '/cancel', {}, 403);
    await post('owner', path + '/assign', { providerId }, 403);
    await post('admin', path + '/assign', { providerId: uid('owner') }, 400);
    await post('admin', path + '/assign', { providerId: uid('inactive') }, 400);
    await post('admin', path + '/assign', { providerId: uid('other') }, 400);
    await post(
      'admin',
      path + '/assign',
      { providerId, assignedBy: uid('other') },
      400,
    );
    assert.equal(notifications, 2);
    await post('platform', path + '/assign', { providerId });
    await post('admin', path + '/assign', { providerId: uid('second') }, 409);
    assert.equal(
      (
        await get(
          'first',
          '/my-assignments?assignedProviderId=' + uid('second'),
        )
      ).pagination.total,
      1,
    );
    await post('second', path + '/send-quote', quote, 404);
    await post('partner', path + '/send-quote', quote, 403);
    await post('first', path + '/send-quote', { ...quote, providerId }, 400);
    await post('first', path + '/send-quote', { ...quote, amount: 1.234 }, 400);
    await post('first', path + '/send-quote', { ...quote, amount: 0 }, 400);
    await post(
      'first',
      path + '/send-quote',
      { ...quote, validUntil: new Date(0).toISOString() },
      409,
    );
    await post('first', path + '/send-quote', quote);
    await post('other', path + '/accept-quote', { quoteVersion: 1 }, 404);
    await post('owner', path + '/accept-quote', {}, 400);
    await put('owner', path, { title: 'Updated contract dispute' });
    assert.equal((await stored()).quoteInvalidationReason, 'edited');
    await post('owner', path + '/accept-quote', { quoteVersion: 1 }, 409);
    await post('first', path + '/send-quote', quote);
    const routing = {
      requestId: id,
      requestType: 'litigation',
      newProviderId: uid('second'),
      reason: 'Change handling professional',
    };
    await post('owner', '/admin/routing/auto-assign', routing, 403);
    await post('first', '/admin/routing/reassign', routing, 403);
    await post('admin', '/admin/routing/reassign', routing, 201);
    assert.equal((await stored()).quoteInvalidationReason, 'reassigned');
    assert.equal((await stored()).quoteAmount, null);
    assert.equal((await stored()).assignedProviderId, uid('second'));
    await get('first', path, 404);
    await post('first', path + '/send-quote', quote, 404);
    assert.equal((await get('first', '/my-assignments')).pagination.total, 0);
    await post('owner', path + '/accept-quote', { quoteVersion: 2 }, 409);
    await post('second', path + '/send-quote', quote);
    const version = { quoteVersion: 3 };
    assert.equal((await get('owner', path)).quoteVersion, 3);
    await post('owner', path + '/accept-quote', { quoteVersion: 2 }, 409);
    await db.userRole.updateMany({
      where: { userId: uid('second') },
      data: { deletedAt: new Date() },
    });
    await get('second', path, 404);
    await get('second', '/my-assignments', 404);
    await post('owner', path + '/accept-quote', version, 409);
    await db.userRole.updateMany({
      where: { userId: uid('second') },
      data: { deletedAt: null },
    });
    await db.providerUser.updateMany({
      where: { userId: uid('second') },
      data: { isActive: false },
    });
    await get('second', path, 404);
    await post('second', path + '/send-quote', quote, 404);
    await db.providerUser.updateMany({
      where: { userId: uid('second') },
      data: { isActive: true },
    });

    const docs = '/documents/request/litigation_case/' + id;
    async function upload(as: string, status = 201) {
      const res = await request(app.getHttpServer())
        .post('/documents/upload/litigation_case/' + id)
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
        .litigationAudience,
      'internal',
    );
    assert.deepEqual(
      (await get('owner', docs)).data.map((f: { id: string }) => f.id),
      [evidence],
    );
    assert.equal((await get('second', docs)).data.length, 2);
    await get('other', docs, 404);
    await get('first', docs, 404);
    await get('owner', '/documents/' + draft + '/signed-url', 404);
    await put(
      'admin',
      '/documents/' + evidence + '/verify?litigationCaseId=' + other.id,
      {},
      404,
    );
    await http(
      'admin',
      'delete',
      '/documents/' + evidence + '?litigationCaseId=' + id + '&hardDelete=true',
      400,
    );
    await get('other', '/documents/' + evidence, 404);
    await get('other', '/documents/' + draft + '/signed-url', 404);
    await get('other', '/documents?litigationCaseId=' + id, 403);
    assert.equal(
      (await get('other', '/documents?uploadedBy=' + uid('owner'))).total,
      0,
    );
    await put(
      'admin',
      '/documents/' + evidence + '/verify?litigationCaseId=' + id,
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
      '/documents/' + evidence + '?litigationCaseId=' + id,
      403,
    );
    await http(
      'admin',
      'delete',
      '/documents/' + evidence + '?litigationCaseId=' + id,
      204,
    );
    assert.equal((await get('owner', docs)).data.length, 0);
    const delivered = await db.document.create({
      data: {
        litigationCaseId: id,
        litigationAudience: 'delivered',
        fileName: 'delivered.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        fileUrl: 'https://example.test/delivered',
        uploadedBy: uid('second'),
      },
    });
    await db.document.create({
      data: {
        litigationCaseId: id,
        fileName: 'unknown.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        fileUrl: 'https://example.test/unknown',
        uploadedBy: uid('second'),
      },
    });
    assert.equal((await get('owner', docs)).data[0].id, delivered.id);
    assert.equal((await get('admin', docs)).data.length, 2);
    await db.caseHearing.create({
      data: {
        caseId: id,
        hearingDate: new Date(),
        notes: 'private hearing',
        outcome: 'unreleased',
      },
    });
    assert.equal((await get('owner', path)).hearings, undefined);
    await post('owner', path + '/accept-quote', version);
    assert.equal((await stored()).quoteAcceptedBy, uid('owner'));
    await post('owner', path + '/accept-quote', version, 409);
    await put('owner', path, { title: body.title }, 409);
    await post('second', path + '/send-quote', quote, 409);
    await post(
      'admin',
      '/admin/routing/reassign',
      { ...routing, newProviderId: providerId },
      409,
    );
    const paymentReference = randomUUID(),
      refundReference = randomUUID();
    const payment = { paymentReference },
      refund = { refundReference };
    const pay = path + '/mark-as-paid',
      activate = path + '/activate',
      close = path + '/close',
      refundPath = path + '/refund';
    await post('owner', pay, payment, 403);
    await post('limited', pay, payment, 403);
    await post('admin', pay, payment, 409);
    await post('admin', activate, {}, 409);
    await post('admin', close, {}, 409);
    await post('admin', refundPath, refund, 409);
    const evidenceData = {
      caseId: id,
      subscriberId: uid('owner'),
      providerId: uid('second'),
      quoteVersion: 3,
      paymentReference,
      amount: quote.amount,
      currency: 'SAR' as const,
      verifiedAt: new Date(),
    };
    await db.litigationSettlement.create({ data: evidenceData });
    const changeEvidence = (
      data: Prisma.LitigationSettlementUncheckedUpdateInput,
    ) => db.litigationSettlement.update({ where: { caseId: id }, data });
    for (const change of [
      { subscriberId: uid('other') },
      { providerId },
      { quoteVersion: 2 },
      { amount: 10 },
      { currency: 'USD' as const },
      { reversedAt: new Date() },
      { verifiedAt: new Date(0) },
      { verifiedAt: new Date(Date.now() + 3600000) },
    ]) {
      await changeEvidence(change);
      await post('admin', pay, payment, 409);
      await changeEvidence({ ...evidenceData, reversedAt: null });
    }
    await post('admin', pay, { paymentReference: 'other' }, 409);
    await post('admin', pay, { ...payment, amount: 1 }, 409);
    await post('admin', pay, { ...payment, currency: 'USD' }, 409);
    await post('owner', path + '/cancel', {}, 409);
    await post('platform', pay, {
      ...payment,
      amount: quote.amount,
      currency: 'SAR',
    });
    await post('platform', pay, payment, 409);
    await post('owner', path + '/cancel', {}, 409);
    await post('admin', refundPath, refund, 409);
    assert.equal((await get('owner', path)).paymentReference, undefined);
    await changeEvidence({ reversedAt: new Date() });
    await post('admin', activate, {}, 409);
    await changeEvidence({ reversedAt: null });
    await post('admin', activate, { activatedBy: uid('owner') }, 400);
    await post('admin', activate);
    await post('admin', activate, {}, 409);
    assert.equal(
      (await get('admin', '/statistics?status=active')).totalRevenue,
      quote.amount,
    );
    await http('system', 'delete', path, 409);
    await post('admin', close, { reason: 'Resolved by court' });
    await post('admin', close, {}, 409);
    await upload('owner', 409);
    await changeEvidence({
      refundReference,
      refundAmount: 1,
      refundedAt: new Date(),
    });
    await post('admin', refundPath, refund, 409);
    await changeEvidence({ refundAmount: quote.amount });
    await post('admin', refundPath, { refundReference: 'wrong' }, 409);
    await post('admin', refundPath, refund);
    await post('admin', refundPath, refund, 409);
    assert.equal((await stored()).refundReference, refundReference);
    assert.equal((await stored()).paymentStatus, 'refunded');
    assert.equal((await get('admin', '/statistics')).totalRevenue, 0);
    await post('owner', '/' + other.id + '/cancel', {}, 404);
    await post('other', '/' + other.id + '/cancel');
    await post('other', '/' + other.id + '/cancel', {}, 409);
    await post('admin', '/' + other.id + '/assign', { providerId }, 409);
    await http('owner', 'delete', path, 403);
    await http('system', 'delete', path, 204);
    await http('system', 'delete', path, 404);
    await get('owner', path, 404);
    await get('second', path, 404);
    await get('admin', path, 404);
    await get('admin', docs, 404);
    await post('admin', path + '/assign', { providerId }, 404);
    assert.equal((await get('owner', '/my-cases')).pagination.total, 0);
    assert.equal((await get('admin', '')).pagination.total, 1);
    assert.equal((await get('admin', '/statistics')).total, 1);
    const history = await db.requestStatusHistory.findMany({
      where: { litigationCaseId: id },
    });
    const audit = await db.auditLog.findMany({ where: { entityId: id } });
    assert.equal(history.length, 14);
    assert.equal(audit.length, history.length + 4);
    assert.ok(history.every((h) => !!h.changedBy));
    assert.ok(
      history.some(
        (h) => h.changedBy === uid('admin') && h.toStatus === 'closed',
      ),
    );
    assert.ok(
      audit.some(
        (a) => a.action === 'litigation.reassign' && a.userId === uid('admin'),
      ),
    );
    assert.ok(!JSON.stringify(audit).includes(paymentReference));
    assert.ok(!JSON.stringify(audit).includes(refundReference));
    // A full refund before activation releases the cancellation hold exactly once.
    const pre = await create();
    const prePath = '/' + pre.id;
    await post('admin', prePath + '/assign', { providerId: uid('lawyer') });
    await get('lawyer', prePath);
    await post('lawyer', prePath + '/send-quote', quote);
    await post('lawyer', prePath + '/send-quote', { ...quote, amount: 120 });
    await post('owner', prePath + '/accept-quote', { quoteVersion: 1 }, 409);
    await post('owner', prePath + '/accept-quote', { quoteVersion: 2 });
    const preRef = randomUUID(),
      preRefund = randomUUID();
    await db.litigationSettlement.create({
      data: {
        ...evidenceData,
        caseId: pre.id,
        paymentReference: preRef,
        verifiedAt: new Date(),
        quoteVersion: 2,
        providerId: uid('lawyer'),
        amount: 120,
      },
    });
    await post('admin', prePath + '/mark-as-paid', {
      paymentReference: preRef,
    });
    await post('owner', prePath + '/cancel', {}, 409);
    await db.litigationSettlement.update({
      where: { caseId: pre.id },
      data: {
        refundedAt: new Date(),
        refundAmount: 120,
        refundReference: preRefund,
      },
    });
    await post('platform', prePath + '/refund', { refundReference: preRefund });
    await post('admin', prePath + '/activate', {}, 409);
    await post('owner', prePath + '/cancel');
    await post('owner', prePath + '/cancel', {}, 409);
    const legacy = await create();
    const legacyPath = '/' + legacy.id;
    await db.litigationCase.update({
      where: { id: legacy.id },
      data: { paymentStatus: 'partially_refunded' },
    });
    assert.equal(
      (await get('owner', legacyPath)).paymentStatus,
      'reconciliation_required',
    );
    await post('admin', legacyPath + '/cancel', {}, 409);
    await db.litigationCase.update({
      where: { id: legacy.id },
      data: {
        paymentStatus: 'pending',
        status: 'quote_sent',
        assignedProviderId: providerId,
        quoteValidUntil: new Date(quote.validUntil),
        quoteAmount: quote.amount,
      },
    });
    await post('owner', legacyPath + '/accept-quote', { quoteVersion: 1 }, 409);
    await post('first', legacyPath + '/send-quote', quote, 409);
    const exp = await create();
    await post('admin', '/' + exp.id + '/assign', { providerId });
    await post('first', '/' + exp.id + '/send-quote', quote);
    await db.litigationCase.update({
      where: { id: exp.id },
      data: { quoteIssuedAt: new Date(0), quoteValidUntil: new Date(1) },
    });
    await post(
      'owner',
      '/' + exp.id + '/accept-quote',
      { quoteVersion: 1 },
      409,
    );
    await post('platform', '/' + exp.id + '/cancel');
    if (!local) {
      const race = await create();
      actors.missing = { ...actors.admin, userId: randomUUID() };
      const sent = notifications;
      await post('missing', '/' + race.id + '/assign', { providerId }, 500);
      assert.equal(notifications, sent);
      assert.equal(
        await db.requestStatusHistory.count({
          where: { litigationCaseId: race.id },
        }),
        1,
      );
      assert.equal(
        (await db.litigationCase.findUniqueOrThrow({ where: { id: race.id } }))
          .assignedProviderId,
        null,
      );
      const results = await Promise.all(
        ['first', 'second'].map((name) =>
          request(app.getHttpServer())
            .post(base + '/' + race.id + '/assign')
            .set('x-test-user', 'admin')
            .send({ providerId: uid(name) }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal(notifications, sent + 2);
      const winner =
        (await db.litigationCase.findUniqueOrThrow({ where: { id: race.id } }))
          .assignedProviderId === providerId
          ? 'first'
          : 'second';
      await post(winner, '/' + race.id + '/send-quote', quote);
      const competing = await Promise.all(
        [1, 2].map(() =>
          request(app.getHttpServer())
            .post(base + '/' + race.id + '/accept-quote')
            .set('x-test-user', 'owner')
            .send({ quoteVersion: 1 }),
        ),
      );
      assert.deepEqual(competing.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal(
        await db.auditLog.count({
          where: { entityId: race.id, action: 'litigation.accept' },
        }),
        1,
      );
    }

    assert.equal(endpoints.size, 16, JSON.stringify([...endpoints]));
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
      db.document.count(),
      db.litigationSettlement.count(),
      db.caseHearing.count(),
      db.litigationCase.count(),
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
            await tx.litigationCase.count(),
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

test('All 16 litigation endpoints through Nest and PostgreSQL', async () => {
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
