import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { RequestMethod } from '@nestjs/common';
import { MetadataScanner } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PERMISSIONS_KEY } from '../../src/auth/permissions.decorator';
import { ROLES_KEY } from '../../src/auth/roles.decorator';
import { LocalGrants } from '../../src/auth/decorators/local-grants.decorator';
import { RoutingController } from '../../src/interface/http/routing.controller';
import { RoutingIntegrationService } from '../../src/core/application/routing/services/routing-integration.service';
import type { Checks } from './ownership-assertions';

const root = '/admin/routing',
  rules = root + '/rules',
  assign = root + '/auto-assign',
  reassign = root + '/reassign';
const policy: Record<string, string> = {
  'POST rules': 'create',
  'GET rules': 'read',
  'GET rules/:id': 'read',
  'PUT rules/:id': 'update',
  'DELETE rules/:id': 'delete',
  'PATCH rules/:id/activate': 'activate',
  'PATCH rules/:id/deactivate': 'activate',
  'POST rules/test': 'test',
  'POST auto-assign': 'assign',
  'POST reassign': 'reassign',
  'GET providers/workload': 'workload',
  'GET stats': 'statistics',
  'GET reference/request-types': 'read',
  'GET reference/strategies': 'read',
};
async function boundaries(c: Checks) {
  const endpoints = new Set<string>();
  const proto = RoutingController.prototype;
  assert.equal(Reflect.getMetadata(LocalGrants.KEY, RoutingController), true);
  await c.unchanged(async () => {
    for (const key of new MetadataScanner().getAllMethodNames(proto)) {
      const method = proto[key as keyof RoutingController];
      const verb =
        RequestMethod[Reflect.getMetadata(METHOD_METADATA, method) as number];
      if (!verb) continue;
      const path = Reflect.getMetadata(PATH_METADATA, method) as string;
      const action = policy[verb + ' ' + path];
      assert.ok(action, path);
      const roles = ['activate', 'delete'].includes(action)
        ? ['system admin']
        : ['admin', 'system admin'];
      const extra =
        action === 'workload'
          ? [
              'consultation:read',
              'opinion:read',
              'case:read',
              'call:read',
              'service:read',
            ]
          : [];
      assert.deepEqual(Reflect.getMetadata(ROLES_KEY, method), roles);
      assert.deepEqual(Reflect.getMetadata(PERMISSIONS_KEY, method), [
        'routing:' + action,
        ...extra,
      ]);
      const route = verb + ' ' + root + '/' + path;
      endpoints.add(route);
      for (const who of [
        'anonymous',
        'invalidSignature',
        'expired',
        'other',
        'provider',
        'platform',
        'operator',
        'revoked',
        'suspended',
        'noGrants',
      ]) {
        await c.http(
          who,
          verb.toLowerCase() as Parameters<Checks['http']>[1],
          root + '/' + path.replace(':id', randomUUID()),
          undefined,
          ['anonymous', 'expired', 'invalidSignature'].includes(who)
            ? 401
            : 403,
        );
        assert.equal(c.h.matches.at(-1)?.route, route);
      }
    }
  });
  assert.equal(endpoints.size, 14);
  return endpoints;
}
async function service(
  c: Checks,
  category = 'civil',
  subscriberId = c.ids.owner,
) {
  const { id } = await c.db.serviceRequest.create({
    data: {
      requestNumber: randomUUID(),
      subscriberId,
      serviceType: 'review',
      category,
      description: 'Confidential service',
    },
  });
  return { requestId: id, requestType: 'service' };
}
export async function routingAccess(c: Checks) {
  const { ids, db, post, get, put, patch, remove, unchanged, h } = c;
  const start = h.matches.length;
  const endpoints = await boundaries(c);
  const providerIds = [ids.provider, ids.second].sort();
  const input = {
    name: 'Review private contracts',
    requestType: 'service',
    routingStrategy: 'round_robin',
    conditions: { categories: ['civil'] },
    targetProviders: { providerIds },
  };
  const item = await service(c);
  const change = {
    ...item,
    newProviderId: providerIds[1],
    reason: 'Private handover note',
  };
  c.tokens.partial = h.sign(
    c.subjects.admin,
    ['admin'],
    [
      'routing:assign',
      'routing:reassign',
      'routing:workload',
      'consultation:read',
      'opinion:read',
      'case:read',
      'call:read',
    ],
  );
  await unchanged(async () => {
    for (const extra of [
      { isActive: true },
      { priority: -1 },
      { priority: '1' },
      { name: '  ' },
      { requestType: 'invalid' },
      { routingStrategy: 'random' },
      { conditions: { minAmount: 4, maxAmount: 3 } },
      { conditions: { customRules: [] } },
      { targetProviders: { providerIds: [] } },
      { targetProviders: { providerIds, excludeProviderIds: providerIds } },
      { targetProviders: { requireCertification: 'false' } },
      { targetProviders: { owner: ids.admin } },
      { targetProviders: null },
    ])
      await post('admin', rules, { ...input, ...extra }, 400);
    for (const query of ['limit=101', 'offset=-1', 'isActive=yes', 'extra=1'])
      await get('admin', rules + '?' + query, 400);
    await get('admin', rules + '/invalid', 400);
    await post(
      'admin',
      rules + '/test',
      { requestType: 'service', subscriberId: ids.other },
      400,
    );
    await post('partial', assign, item, 403);
    await post('partial', reassign, change, 403);
    await get('partial', root + '/providers/workload', 403);
    for (const extra of [
      { requestType: 'unknown' },
      { requestId: 'bad' },
      { subscriberId: ids.other },
      { category: 'forged' },
      { automated: true },
      { providerId: ids.provider },
    ])
      await post('admin', assign, { ...item, ...extra }, 400);
    await post('admin', reassign, { ...change, reason: '  ' }, 400);
    await post('admin', reassign, change, 409);
    await post('admin', assign, { ...item, requestId: randomUUID() }, 404);
    assert.equal((await post('admin', assign, item)).success, false);
  });
  const { rule } = await post('admin', rules, input);
  assert.equal(rule.isActive, false);
  assert.equal(rule.version, 1);
  const path = rules + '/' + rule.id;
  await unchanged(async () => {
    await post('admin', rules, input, 409);
    await put('admin', path, { version: 1, isActive: true }, 400);
    await put('admin', path, { version: 1, name: null }, 400);
    await put('admin', path, { priority: 4 }, 400);
    await patch('admin', path + '/activate', { version: 1 }, 403);
    await patch('staff', path + '/activate', {}, 400);
    await remove('admin', path + '?version=1', 403);
    await remove('staff', path, 400);
    assert.equal((await get('admin', path)).rule.id, rule.id);
    assert.equal(
      (await get('admin', rules + '?isActive=false&limit=1&offset=0')).rules[0]
        .id,
      rule.id,
    );
    assert.equal((await post('admin', assign, item)).success, false);
  });
  await put('admin', path, { version: 1, priority: 4 });
  const team = { userId: providerIds[0] };
  await db.providerUser.updateMany({
    where: team,
    data: { canAcceptRequests: false },
  });
  await patch('staff', path + '/activate', { version: 2 }, 400);
  await db.providerUser.updateMany({
    where: team,
    data: { canAcceptRequests: true },
  });
  await patch('staff', path + '/activate', { version: 1 }, 409);
  assert.equal(
    (await patch('staff', path + '/activate', { version: 2 })).rule.version,
    3,
  );
  const unrelated = await service(c, 'other');
  await unchanged(async () => {
    await put('admin', path, { version: 3, priority: 5 }, 409);
    await remove('staff', path + '?version=3', 409);
    await patch('admin', path + '/deactivate', { version: 3 }, 403);
    await patch('staff', path + '/activate', { version: 3 }, 409);
    assert.equal(
      (
        await post('admin', rules + '/test', {
          requestType: 'service',
          category: 'civil',
        })
      ).matchingRule.id,
      rule.id,
    );
    assert.equal((await post('admin', assign, unrelated)).success, false);
    assert.equal((await get('staff', root + '/stats')).stats.activeRules, 1);
    assert.equal(
      (await get('admin', root + '/reference/request-types')).requestTypes
        .length,
      5,
    );
    assert.equal(
      (await get('staff', root + '/reference/strategies')).strategies.length,
      4,
    );
  });
  assert.equal((await post('admin', assign, item)).providerId, providerIds[0]);
  const stored = () =>
    db.serviceRequest.findUniqueOrThrow({ where: { id: item.requestId } });
  assert.equal((await stored()).status, 'assigned');
  const second = await service(c);
  const worker = {
    userId: ids.operator,
    status: 'active' as const,
    roles: ['system'],
    permissions: ['routing:automate', 'service:assign'],
  };
  const integration = h.app.get(RoutingIntegrationService);
  await assert.rejects(
    integration.autoAssignServiceRequest(
      { ...worker, userId: ids.other },
      second.requestId,
    ),
    /Forbidden/,
  );
  await assert.rejects(
    integration.autoAssignServiceRequest(
      { ...worker, roles: ['admin'] },
      second.requestId,
    ),
  );
  assert.equal(
    (await integration.autoAssignServiceRequest(worker, second.requestId))
      .providerId,
    providerIds[1],
  );
  const workload = await get('admin', root + '/providers/workload');
  assert.equal(
    workload.providers.find(
      (p: { providerId: string }) => p.providerId === providerIds[0],
    ).activeRequests,
    1,
  );
  await unchanged(async () => {
    await post('admin', assign, item, 409);
    for (const id of [ids.owner, ids.other, providerIds[0]])
      await post('admin', reassign, { ...change, newProviderId: id }, 400);
  });
  await db.serviceRequest.update({
    where: { id: item.requestId },
    data: { status: 'in_progress' },
  });
  await post('staff', reassign, change);
  assert.equal((await stored()).status, 'in_progress');
  assert.equal((await stored()).assignedProviderId, providerIds[1]);
  const history = await db.requestStatusHistory.findMany({
    where: { serviceRequestId: item.requestId },
  });
  assert.equal(history.length, 2);
  assert.ok(
    history.some(
      (r) => r.changedBy === ids.staff && r.reason === change.reason,
    ),
  );
  const events = await db.auditLog.findMany({
    where: { entityId: item.requestId },
  });
  assert.equal(events.length, 2);
  assert.ok(
    events.some(
      (e) => e.action === 'service.reassign' && e.userId === ids.staff,
    ),
  );
  assert.ok(!JSON.stringify(events).includes(change.reason));
  await db.serviceRequest.update({
    where: { id: item.requestId },
    data: { status: 'completed' },
  });
  await post(
    'admin',
    reassign,
    { ...change, newProviderId: providerIds[0] },
    409,
  );
  await db.serviceRequest.update({
    where: { id: item.requestId },
    data: { deletedAt: new Date() },
  });
  await post('admin', assign, item, 404);
  const self = await service(c, 'civil', providerIds[0]);
  assert.equal((await post('admin', assign, self)).providerId, providerIds[1]);
  const revoked = { userId: { in: providerIds }, roleId: c.roleId('provider') };
  await db.userRole.updateMany({
    where: revoked,
    data: { deletedAt: new Date() },
  });
  const paused = await service(c);
  await unchanged(async () => {
    assert.equal((await post('admin', assign, paused)).success, false);
  });
  await db.userRole.updateMany({ where: revoked, data: { deletedAt: null } });
  if (!process.argv.includes('--local-rollback')) await race(c, path, paused);
  await patch('staff', path + '/deactivate', { version: 3 });
  await remove('staff', path + '?version=3', 409);
  await remove('staff', path + '?version=4');
  await get('admin', path, 404);
  const audits = await db.auditLog.findMany({ where: { entityId: rule.id } });
  assert.equal(audits.length, 5);
  for (const [action, who] of Object.entries({
    create: 'admin',
    update: 'admin',
    activate: 'staff',
    deactivate: 'staff',
    delete: 'staff',
  })) {
    assert.ok(
      audits.some(
        (a) => a.action === 'routing.rule.' + action && a.userId === ids[who],
      ),
    );
  }
  assert.ok(!JSON.stringify(audits).includes(input.name));
  const hits = new Set(
    h.matches
      .slice(start)
      .filter((m) => m.status >= 200 && m.status < 300)
      .map((m) => m.route),
  );
  assert.deepEqual(
    [...endpoints].filter((k) => !hits.has(k)),
    [],
  );
  console.log(
    'ACCESS-02 routing handlers verified',
    endpoints.size,
    'including denied requests and authorized success',
  );
}

async function race(
  c: Checks,
  path: string,
  pending: Awaited<ReturnType<typeof service>>,
) {
  const { db, h, tokens, post, unchanged } = c;
  await db.$executeRawUnsafe(
    `ALTER TABLE "AuditLog" ADD CONSTRAINT "routing_test" CHECK (action NOT IN ('routing.rule.create','service.assign')) NOT VALID`,
  );
  try {
    await unchanged(async () => {
      await post(
        'admin',
        rules,
        { name: 'Rollback', requestType: 'service', routingStrategy: 'manual' },
        500,
      );
      await post('admin', assign, pending, 500);
    });
  } finally {
    await db.$executeRawUnsafe(
      'ALTER TABLE "AuditLog" DROP CONSTRAINT "routing_test"',
    );
  }
  const send = (body: object) =>
    request(h.app.getHttpServer())
      .post(assign)
      .set('Authorization', tokens.admin)
      .send(body);
  const both = await Promise.all([send(pending), send(await service(c))]);
  assert.deepEqual(
    both.map((r) => r.status),
    [201, 201],
  );
  assert.equal(new Set(both.map((r) => r.body.providerId)).size, 2);
  const same = await service(c);
  assert.deepEqual(
    (await Promise.all([send(same), send(same)])).map((r) => r.status).sort(),
    [201, 409],
  );
  assert.equal(
    await db.requestStatusHistory.count({
      where: { serviceRequestId: same.requestId },
    }),
    1,
  );
  const draft = (
    await post('admin', rules, {
      name: 'Concurrent edit',
      requestType: 'service',
      routingStrategy: 'manual',
    })
  ).rule;
  const edit = (priority: number) =>
    request(h.app.getHttpServer())
      .put(rules + '/' + draft.id)
      .set('Authorization', tokens.admin)
      .send({ version: 1, priority });
  assert.deepEqual(
    (await Promise.all([edit(2), edit(3)])).map((r) => r.status).sort(),
    [200, 409],
  );
  await c.remove('staff', rules + '/' + draft.id + '?version=2');
  assert.equal((await c.get('admin', path)).rule.version, 3);
}

export async function verifyDispatch(
  c: Checks,
  requestType: string,
  requestId: string,
) {
  const { post, ids, db, patch, remove, unchanged } = c;
  const { rule } = await post('admin', rules, {
    name: requestType,
    requestType,
    routingStrategy: 'round_robin',
    targetProviders: { providerIds: [ids.second] },
  });
  const path = rules + '/' + rule.id;
  await patch('staff', path + '/activate', { version: 1 });
  const item = { requestType, requestId };
  await post('partial', assign, item, 403);
  if (requestType !== 'call') await post('staff', assign, item, 403);
  if (
    requestType === 'consultation' &&
    !process.argv.includes('--local-rollback')
  ) {
    // Simulate a failed cursor write after the feature command has returned.
    await db.$executeRawUnsafe(
      'ALTER TABLE "RoutingRule" ADD CONSTRAINT "cursor_fail" CHECK ("lastAssignedProviderId" IS NULL) NOT VALID',
    );
    try {
      await unchanged(async () => {
        await post('admin', assign, item, 500);
      });
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "RoutingRule" DROP CONSTRAINT "cursor_fail"',
      );
    }
  }
  const result = await post('admin', assign, item);
  assert.equal(result.providerId, ids.second);
  assert.equal(
    (await db.routingRule.findUniqueOrThrow({ where: { id: rule.id } }))
      .lastAssignedProviderId,
    ids.second,
  );
  assert.equal(
    await db.auditLog.count({
      where: {
        userId: ids.admin,
        entityId: requestId,
        action: { endsWith: '.assign' },
      },
    }),
    1,
  );
  await patch('staff', path + '/deactivate', { version: 2 });
  await remove('staff', path + '?version=3');
}
