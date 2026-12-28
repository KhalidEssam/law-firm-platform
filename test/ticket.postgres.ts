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
import { SupportTicketModule } from '../src/infrastructure/modules/support-ticket.module';
import {
  addSupportPermissions,
  supportRolePermissions,
} from '../prisma/support-permissions';
import { DocumentModule } from '../src/infrastructure/modules/document.module';
import {
  CLOUDINARY_PROVIDER,
  S3_PROVIDER,
  DocumentStorageService,
} from '../src/core/application/document/services/storage';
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
      data: Object.keys(supportRolePermissions)
        .filter((n) => n !== 'support_agent')
        .map((name) => ({ name })),
    });
    await db.$transaction(addSupportPermissions);
    await db.$transaction(addSupportPermissions);
  }
  const grants: Record<string, string[]> = {};
  for (const [name, expected] of Object.entries(supportRolePermissions)) {
    const stored = await db.rolePermission.findMany({
      where: {
        role: { name, deletedAt: null },
        permission: { name: { endsWith: ':support-tickets' }, deletedAt: null },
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

  const roles = await db.role.findMany();
  const roleId = (name: string) => roles.find((r) => r.name === name)!.id;
  // Exercise the additional document scopes only in test fixtures, without advancing sequences locally.
  const extra = ['documents:verify', 'documents:delete', 'documents:restore'];
  for (const [index, name] of extra.entries()) {
    const id = -1 - index;
    await db.permission.create({ data: { id, name } });
    await db.rolePermission.create({
      data: { permissionId: id, roleId: roleId('admin') },
    });
  }
  for (const [name, role] of Object.entries({
    owner: 'user',
    other: 'user',
    first: 'support_agent',
    second: 'support_agent',
    inactive: 'support_agent',
    admin: 'admin',
    limited: 'admin',
    platform: 'platform',
    system: 'system_admin',
    partner: 'user',
    stale: 'user',
  })) {
    const userId = randomUUID();
    const localRoles = [...new Set(['user', role])];
    await db.user.create({
      data: {
        id: userId,
        email: userId + '@example.test',
        username: userId,
        profileStatus: name === 'inactive' ? 'pending' : 'active',
        roles: { create: localRoles.map((n) => ({ roleId: roleId(n) })) },
      },
    });
    const claims = localRoles.map((n) => n.replaceAll('_', ' '));
    actors[name] = {
      userId,
      status: 'active',
      roles: claims,
      permissions: name === 'limited' ? [] : claims.flatMap((n) => grants[n]),
    };
  }

  actors.admin = {
    ...actors.admin,
    permissions: [...actors.admin.permissions, ...extra],
  };
  actors.partner = { ...actors.partner, roles: ['user', 'partner'] };
  actors.stale = {
    ...actors.stale,
    roles: ['user', 'support agent', 'admin'],
    permissions: [...grants.user, ...grants.admin, ...grants['support agent']],
  };
  const uid = (name: string) => actors[name].userId;
  let uploads = 0;
  const module = await Test.createTestingModule({
    imports: [SupportTicketModule, DocumentModule],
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
    .useValue({})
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
    const base = '/support-tickets';
    async function http(
      actor: string,
      method: 'get' | 'post' | 'patch' | 'delete' | 'put',
      path: string,
      status: number,
      data?: object,
    ) {
      const route = path.startsWith('/documents') ? path : base + path;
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
          method +
            ' ' +
            path
              .split('?')[0]
              .replace(/[a-f\d-]{36}/g, ':id')
              .replace(/TKT-.+/, ':number'),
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
      subject: 'Sensitive billing issue',
      description: 'Do not log this private complaint',
      category: 'complaint',
    };
    const create = async (as = 'owner') =>
      (await post(as, '', body, 201)).ticket;
    await get('anonymous', '', 401);
    for (const field of [
      { subscriberId: uid('other') },
      { priority: 'urgent' },
      { status: 'closed' },
      { assignedTo: uid('first') },
      { subject: 123456 },
      { subject: '       ' },
      { category: 'other' },
      { description: 'short' },
    ]) {
      await post('owner', '', { ...body, ...field }, 400);
    }
    await post('inactive', '', body, 403);
    await post('limited', '', body, 403);
    const { id, ticketNumber } = await create();
    const path = '/' + id,
      number = '/number/' + ticketNumber,
      customer = '/user/' + uid('owner');
    const other = await create('other');
    const ownAgent = await create('first');
    const supervisorOwn = await create('admin');
    const stored = () => db.supportTicket.findUniqueOrThrow({ where: { id } });
    assert.equal((await stored()).subscriberId, uid('owner'));
    assert.equal((await stored()).priority, 'high');
    assert.equal(
      (await post('partner', '', { ...body, category: 'technical' }, 201))
        .ticket.priority,
      'normal',
    );
    for (const url of [path, number]) {
      assert.equal(
        (await get('owner', url)).ticket.description,
        body.description,
      );
      await get('admin', url);
      for (const who of ['other', 'partner', 'first', 'stale'])
        await get(who, url, 404);
      await get('limited', url, 403);
    }
    await get('owner', '/invalid', 400);
    await get('owner', '/number/invalid', 400);
    await get('owner', customer + '?limit=101', 400);
    await get('other', customer, 404);
    await get('platform', customer);
    const owned = (await get('owner', customer)).tickets;
    assert.equal(owned.length, 1);
    assert.equal(owned[0].description, undefined);
    for (const url of [
      '',
      '/open',
      '/active',
      '/unassigned',
      '/high-priority',
      '/overdue?maxAgeDays=2',
      '/requiring-attention',
      '/category/complaint',
      '/statistics',
    ]) {
      await get('owner', url, 403);
      await get('first', url, 403);
      await get('stale', url, 403);
      const list = await get('platform', url);
      if (list.tickets)
        assert.ok(list.tickets.every((t: object) => !('description' in t)));
    }
    for (const url of [
      '?isUnassigned=maybe',
      '?limit=0',
      '?offset=1.5',
      '?orderBy=description',
      '?subscriberId=1',
      '?assignedTo=' + uid('first') + '&isUnassigned=true',
      '/overdue?maxAgeDays=0',
      '/category/invalid',
      '/statistics?fromDate=2026-02-31',
      '?fromDate=2026-05-01&toDate=2026-01-01',
      '/statistics?fromDate=2024-01-01&toDate=2026-01-01',
    ]) {
      await get('admin', url, 400);
    }
    assert.equal((await get('admin', '?isUnassigned=false')).total, 0);
    assert.equal((await get('admin', '?isUnassigned=true&limit=1')).total, 5);
    assert.equal(
      (await get('admin', '?subscriberId=' + uid('owner'))).total,
      1,
    );
    await patch('owner', path, {}, 400);
    await patch('owner', path, { description: null }, 400);
    await patch('owner', path, { subscriberId: uid('other') }, 400);
    await patch('other', path, body, 400);
    await patch('admin', path, { subject: 'Changed subject' }, 404);
    await patch('other', path, { description: body.description }, 404);
    await patch('owner', path, {
      subject: 'Corrected billing issue',
      description: 'Corrected private complaint details',
    });
    await patch('owner', path + '/priority', { priority: 'urgent' }, 403);
    await patch('platform', path + '/priority', { priority: 'unknown' }, 400);
    await patch('platform', path + '/priority', { priority: 'urgent' });
    await patch(
      'admin',
      '/' + supervisorOwn.id + '/priority',
      { priority: 'urgent' },
      403,
    );
    const assignment = (who: string) => ({ assignedTo: uid(who) });
    await patch('admin', path + '/assign', { assignedTo: 'bad' }, 400);
    await patch('admin', path + '/assign', { assignedTo: randomUUID() }, 409);
    for (const who of ['owner', 'partner', 'admin', 'inactive', 'stale'])
      await patch('admin', path + '/assign', assignment(who), 409);
    await patch(
      'admin',
      '/' + ownAgent.id + '/assign',
      assignment('first'),
      409,
    );
    await patch('first', path + '/assign', assignment('first'), 403);
    await patch('stale', path + '/assign', assignment('first'), 403);
    await patch('admin', path + '/assign', assignment('first'));
    await patch('admin', path + '/assign', assignment('first'), 409);
    assert.equal((await get('first', number)).ticket.assignedTo, uid('first'));
    assert.equal((await get('owner', path)).ticket.assignedTo, undefined);
    assert.equal((await get('owner', path)).ticket.isAssigned, true);
    const assigned = (who: string) => '/assigned/' + uid(who);
    const workload = (who: string) => '/agent/' + uid(who) + '/workload';
    for (const url of [assigned('first'), workload('first')]) {
      await get('second', url, 404);
      await get('owner', url, 403);
      await get('admin', url);
      await get('stale', url, 403);
    }
    assert.equal((await get('first', assigned('first'))).tickets.length, 1);
    assert.equal((await get('first', workload('first'))).workload.open, 1);
    await get('first', customer, 404);
    await patch('second', path + '/start-progress', {}, 404);
    await patch('owner', path + '/start-progress', {}, 403);
    await patch('admin', path + '/resolve', {}, 403);
    await patch('first', path + '/start-progress');
    await patch('owner', path, { subject: 'Late rewrite' }, 409);
    await patch('first', path + '/start-progress', {}, 409);
    await patch('admin', path + '/close', {}, 409);
    await http('system', 'delete', path, 409);
    const docs = '/documents/request/support_ticket/' + id;
    async function upload(as: string, status = 201, generic = false) {
      const req = request(app.getHttpServer())
        .post(
          generic
            ? '/documents/upload'
            : '/documents/upload/support_ticket/' + id,
        )
        .set('x-test-user', as);
      if (generic)
        req.field('requestType', 'support_ticket').field('requestId', id);
      const res = await req
        .field('category', 'evidence')
        .attach('file', Buffer.from('sample'), 'example.pdf');
      assert.equal(res.status, status, JSON.stringify(res.body));
      checks++;
      return res.body.id;
    }
    await upload('other', 404);
    await upload('second', 404, true);
    assert.equal(uploads, 0);
    const evidence = await upload('owner', 201, true);
    const draft = await upload('first');
    assert.equal(uploads, 2);
    const existing = await db.document.findUniqueOrThrow({
      where: { id: draft },
    });
    assert.equal(existing.ticketAudience, 'internal');
    const file = {
      supportTicketId: id,
      fileName: 'file.pdf',
      fileType: 'application/pdf',
      fileSize: 100,
      fileUrl: 'https://example.test/file',
      uploadedBy: uid('first'),
    };
    await db.document.create({ data: file });
    const released = await db.document.create({
      data: { ...file, ticketAudience: 'released' },
    });
    assert.deepEqual(
      (await get('owner', docs)).data.map((f: { id: string }) => f.id).sort(),
      [evidence, released.id].sort(),
    );
    assert.equal((await get('first', docs)).data.length, 3);
    await get('other', docs, 404);
    await patch('platform', path + '/assign', assignment('second'));
    await get('first', path, 404);
    await get('first', number, 404);
    await get('first', docs, 404);
    await upload('first', 404);
    await patch('first', path + '/resolve', {}, 404);
    assert.equal((await get('first', assigned('first'))).tickets.length, 0);
    assert.equal((await get('first', workload('first'))).workload.total, 0);
    assert.equal(
      (await get('second', workload('second'))).workload.inProgress,
      1,
    );
    assert.equal((await get('second', docs)).data.length, 3);
    const roleWhere = {
      roleId: roleId('support_agent'),
      userId: uid('second'),
    };
    await db.userRole.updateMany({
      where: roleWhere,
      data: { deletedAt: new Date() },
    });
    await get('second', path, 404);
    await get('second', workload('second'), 403);
    await get('second', docs, 404);
    await patch('second', path + '/resolve', {}, 403);
    await db.userRole.updateMany({
      where: roleWhere,
      data: { deletedAt: null },
    });
    const grantWhere = {
      roleId: roleId('support_agent'),
      permission: { name: 'update:support-tickets' },
    };
    await db.rolePermission.updateMany({
      where: grantWhere,
      data: { deletedAt: new Date() },
    });
    await get('second', path, 404);
    await patch('second', path + '/resolve', {}, 403);
    await db.rolePermission.updateMany({
      where: grantWhere,
      data: { deletedAt: null },
    });
    const ev = '/documents/' + evidence,
      internal = '/documents/' + draft,
      parent = '?supportTicketId=' + id;
    for (const who of ['admin', 'owner', 'first', 'other']) {
      await get(who, ev, 404);
      await get(who, internal + '/signed-url', 404);
    }
    await get('owner', '/documents' + parent, 403);
    assert.equal(
      (await get('admin', '/documents?uploadedBy=' + uid('first'))).total,
      0,
    );
    await get('admin', '/documents/' + uid('first') + '/statistics', 404);
    await http('admin', 'put', ev + '/verify', 404);
    await http('admin', 'put', ev + '/reject', 404, { reason: 'reject' });
    await http('admin', 'put', ev + '/verify?supportTicketId=' + other.id, 404);
    await http(
      'admin',
      'put',
      ev + '/verify' + parent + '&litigationCaseId=' + id,
      400,
    );
    assert.equal(
      (
        await http('admin', 'put', '/documents/verify/bulk', 200, {
          documentIds: [draft],
        })
      ).verified,
      0,
    );
    await http('admin', 'delete', docs, 403);
    await http('admin', 'delete', ev, 404);
    await http('admin', 'delete', ev + parent + '&hardDelete=true', 400);
    await http('admin', 'put', ev + '/verify' + parent, 200);
    const reviewed = await db.document.findUniqueOrThrow({
      where: { id: evidence },
      include: { versions: { include: { reviews: true } } },
    });
    assert.equal(reviewed.category, 'evidence');
    assert.equal(reviewed.reviewStatus, 'verified');
    assert.equal(reviewed.versions[0].reviews[0].decision, 'verified');
    assert.equal(reviewed.versions[0].category, 'evidence');
    assert.ok(reviewed.versions[0].checksum);
    assert.equal(
      (await db.document.findUniqueOrThrow({ where: { id: evidence } }))
        .isVerified,
      true,
    );
    await http('admin', 'delete', ev + parent, 204);
    await http('admin', 'put', ev + '/restore', 404);
    assert.equal((await get('owner', docs)).data.length, 1);
    await patch('second', path + '/resolve');
    assert.ok((await stored()).resolvedAt);
    await upload('owner', 409);
    await patch('owner', path, { subject: 'Too late now' }, 409);
    await patch('admin', path + '/assign', assignment('first'), 409);
    await patch('second', path + '/close', {}, 403);
    await patch('other', path + '/reopen', {}, 404);
    await patch('owner', path + '/reopen');
    assert.equal((await stored()).resolvedAt, null);
    await patch('owner', path + '/reopen', {}, 409);
    await patch('second', path + '/resolve');
    await patch('admin', path + '/close');
    await patch('admin', path + '/priority', { priority: 'low' }, 409);
    await patch('platform', path + '/reopen');
    assert.equal((await stored()).resolvedAt, null);
    await patch('second', path + '/resolve');
    await patch('admin', path + '/close');
    await http('admin', 'delete', path, 403);
    await http('system', 'delete', path, 204);
    assert.ok((await stored()).deletedAt);
    for (const url of [path, number, docs]) await get('admin', url, 404);
    await upload('owner', 404);
    await http('admin', 'put', internal + '/verify' + parent, 404);
    await patch('owner', path + '/reopen', {}, 404);
    await http('system', 'delete', path, 404);
    assert.equal((await get('owner', customer)).tickets.length, 0);
    assert.equal((await get('second', assigned('second'))).tickets.length, 0);
    assert.equal((await get('admin', '')).total, 4);
    assert.equal((await get('admin', '/statistics')).statistics.totalClosed, 0);
    const history = await db.supportTicketHistory.findMany({
      where: { ticketId: id },
      orderBy: { version: 'asc' },
    });
    const audit = await db.auditLog.findMany({ where: { entityId: id } });
    assert.deepEqual(
      history.map((row) => row.action),
      [
        'create',
        'edit',
        'priority',
        'assign',
        'start-progress',
        'document-upload',
        'document-upload',
        'reassign',
        'document-verify',
        'document-delete',
        'resolve',
        'reopen',
        'resolve',
        'close',
        'reopen',
        'resolve',
        'close',
        'delete',
      ],
    );
    assert.equal(history[1].previousSubject, body.subject);
    assert.equal(history[1].previousDescription, body.description);
    assert.equal(history[7].previousAgentId, uid('first'));
    assert.equal(history[7].assignedTo, uid('second'));
    assert.equal(history[10].actorId, uid('second'));
    assert.equal(history[11].actorId, uid('owner'));
    assert.equal(history.length, audit.length);
    assert.ok(!JSON.stringify(audit).includes('complaint'));
    history.forEach((row, index) => {
      assert.equal(row.version, index);
      assert.ok(
        audit.some(
          (a) =>
            a.userId === row.actorId &&
            a.action === 'support_ticket.' + row.action &&
            (a.details as { version: number }).version === index,
        ),
      );
    });
    const historical = new Date('2020-01-02T00:00:00Z');
    for (const [day, hours] of [
      [2, 2],
      [1, 10],
      [2, 0],
    ]) {
      const createdAt = new Date(historical);
      createdAt.setUTCDate(day);
      await db.supportTicket.create({
        data: {
          ...body,
          category: 'complaint',
          subscriberId: uid('owner'),
          ticketNumber: randomUUID(),
          createdAt,
          status: hours ? 'resolved' : 'open',
          resolvedAt: hours ? new Date(+createdAt + 3600000 * hours) : null,
        },
      });
    }
    const stats = (
      await get('system', '/statistics?fromDate=2020-01-02&toDate=2020-01-02')
    ).statistics;
    assert.equal(stats.averageResolutionTimeHours, 2);
    assert.equal(stats.overdueCount, 1);
    assert.equal(stats.byCategory.complaint, 2);
    assert.equal((await get('system', '/overdue')).tickets.length, 1);
    assert.equal(
      (await get('admin', '/statistics?fromDate=2021-01-01')).statistics
        .overdueCount,
      0,
    );
    if (!local) {
      const race = await create();
      const url = '/' + race.id;
      // Abort after history insertion to prove both writes roll back.
      await db.$executeRawUnsafe(
        `ALTER TABLE "AuditLog" ADD CONSTRAINT "test_fail" CHECK (action <> 'support_ticket.assign') NOT VALID`,
      );
      await patch('admin', url + '/assign', assignment('first'), 500);
      await db.$executeRawUnsafe(
        'ALTER TABLE "AuditLog" DROP CONSTRAINT "test_fail"',
      );
      const row = () =>
        db.supportTicket.findUniqueOrThrow({ where: { id: race.id } });
      assert.equal((await row()).assignedTo, null);
      assert.equal(
        await db.supportTicketHistory.count({ where: { ticketId: race.id } }),
        1,
      );
      const compete = (name: string, action: string, input: object = {}) =>
        request(app.getHttpServer())
          .patch(base + url + '/' + action)
          .set('x-test-user', name)
          .send(input);
      // Hold the row until both supervisors have read the same version. A later
      // sequential assignment would be a legitimate reassignment.
      let assignments!: Promise<request.Response[]>;
      await db.$transaction(
        async (lock) => {
          await lock.$queryRaw`SELECT id FROM "SupportTicket" WHERE id=${race.id} FOR UPDATE`;
          assignments = Promise.all([
            compete('admin', 'assign', assignment('first')),
            compete('platform', 'assign', assignment('second')),
          ]);
          const deadline = Date.now() + 8000;
          while (Date.now() < deadline) {
            const [pending] = await db.$queryRaw<
              { count: number }[]
            >`SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%"SupportTicket"%FOR UPDATE%'`;
            if (pending.count === 2) return;
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          throw new Error('Expected both ticket writers to wait for the row');
        },
        { timeout: 10000 },
      );
      const results = await assignments;
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      const winner =
        (await row()).assignedTo === uid('first') ? 'first' : 'second';
      const resolutions = await Promise.all([
        compete(winner, 'resolve'),
        compete(winner, 'resolve'),
      ]);
      assert.deepEqual(resolutions.map((r) => r.status).sort(), [200, 409]);
      checks += 2;
      assert.equal((await row()).version, 2);
      assert.equal(
        await db.supportTicketHistory.count({ where: { ticketId: race.id } }),
        3,
      );
      assert.equal(
        await db.auditLog.count({ where: { entityId: race.id } }),
        3,
      );
    }

    assert.equal(endpoints.size, 23, JSON.stringify([...endpoints]));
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
      db.document.count(),
      db.requestMessage.count(),
      db.permission.count(),
      db.rolePermission.count(),
      db.supportTicketHistory.count(),
      db.supportTicket.count(),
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
            await tx.supportTicket.count(),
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

test('All 23 support ticket endpoints through Nest and PostgreSQL', async () => {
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
