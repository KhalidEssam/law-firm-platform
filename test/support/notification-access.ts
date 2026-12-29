import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import request from 'supertest';
import { RequestMethod } from '@nestjs/common';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PERMISSIONS_KEY } from '../../src/auth/permissions.decorator';
import { ROLES_KEY } from '../../src/auth/roles.decorator';
import { LocalGrants } from '../../src/auth/decorators/local-grants.decorator';
import { NotificationIntegrationService } from '../../src/core/application/notification/notification-integration.service';
import { NotificationWorker } from '../../src/core/application/notification/use-cases/dispatch.use-cases';
import type { Checks } from './ownership-assertions';

const root = '/notifications',
  templates = root + '/templates',
  templated = root + '/templated';
const privileged: Record<string, string> = {
  'POST /notifications': 'notification:send',
  'POST /notifications/templated': 'notification:send-templated',
  'GET /notifications/templates': 'template:read',
  'GET /notifications/templates/:id': 'template:read',
  'GET /notifications/templates/code/:code': 'template:read',
  'POST /notifications/templates': 'template:create',
  'PUT /notifications/templates/:id': 'template:update',
  'DELETE /notifications/templates/:id': 'template:delete',
  'POST /notifications/templates/:id/render': 'template:render',
  'PATCH /notifications/templates/:id/activate': 'template:activate',
  'PATCH /notifications/templates/:id/deactivate': 'template:activate',
};

async function boundaries(c: Checks, itemId: string) {
  const endpoints = new Set<string>();
  const scanner = new MetadataScanner();
  await c.unchanged(async () => {
    for (const module of c.h.app.get(ModulesContainer).values()) {
      for (const { metatype: controller } of module.controllers.values()) {
        if (!controller) continue;
        const prefix = Reflect.getMetadata(PATH_METADATA, controller) as string;
        if (!prefix?.startsWith('notifications')) continue;
        for (const key of scanner.getAllMethodNames(controller.prototype)) {
          const method = controller.prototype[key];
          const verb =
            RequestMethod[
              Reflect.getMetadata(METHOD_METADATA, method) as number
            ];
          if (!verb) continue;
          const suffix = Reflect.getMetadata(PATH_METADATA, method) as string;
          const path = '/' + prefix + (suffix === '/' ? '' : '/' + suffix);
          const route = verb + ' ' + path;
          assert.ok(!endpoints.has(route));
          endpoints.add(route);
          const grant = privileged[route];
          if (grant) {
            assert.equal(
              Reflect.getMetadata(LocalGrants.KEY, controller),
              true,
              route,
            );
            assert.deepEqual(
              Reflect.getMetadata(PERMISSIONS_KEY, method),
              [grant],
              route,
            );
            assert.deepEqual(
              Reflect.getMetadata(ROLES_KEY, method),
              ['template:activate', 'template:delete'].includes(grant)
                ? ['system_admin']
                : ['admin', 'system_admin'],
              route,
            );
          }
          const url = path
            .replace(':id', itemId)
            .replace(':userId', c.ids.owner)
            .replace(':code', 'test')
            .replace(':channel', 'email');
          const denied = async (who: string, status: number) => {
            await c.http(
              who,
              verb.toLowerCase() as Parameters<Checks['http']>[1],
              url,
              undefined,
              status,
            );
            assert.equal(c.h.matches.at(-1)?.route, route);
          };
          for (const who of ['anonymous', 'expired', 'invalidSignature'])
            await denied(who, 401);
          for (const who of ['suspended', 'revoked']) await denied(who, 403);
          if (grant)
            for (const who of [
              'owner',
              'provider',
              'operator',
              'noGrants',
              'legacyNoRole',
            ])
              await denied(who, 403);
          else if (path !== root)
            for (const who of ['other', 'staff']) await denied(who, 404);
        }
      }
    }
  });
  assert.equal(endpoints.size, 33);
  for (const route of Object.keys(privileged)) assert.ok(endpoints.has(route));
  return endpoints;
}

const template = {
  code: 'review_alert',
  name: 'Confidential reminder',
  channel: 'email',
  subject: 'Reminder for {{client}}',
  body: 'Private update for {{client}}',
  bodyAr: 'Update for {{client}}',
  variables: [{ name: 'client', required: true }],
};
const pref = {
  channel: 'email',
  eventType: 'SYSTEM_ANNOUNCEMENT',
  enabled: false,
};
const emailCount = (c: Checks) =>
  c.h.effects.filter((e) => e.name === 'email').length;

export async function notificationAccess(c: Checks) {
  const { db, h, ids, get, post, put, patch, remove, unchanged } = c;
  const start = h.matches.length;
  const existing = await db.notification.findFirstOrThrow({
    where: {
      userId: ids.owner,
      type: 'CALL_REQUEST_CREATED',
      relatedEntityType: 'call',
    },
  });
  const endpoints = await boundaries(c, existing.id);
  const manual = {
    userId: ids.owner,
    title: 'Private headline',
    message: 'Private message',
  };
  const send = {
    userId: ids.owner,
    templateCode: template.code,
    variables: { client: 'Private client' },
  };
  const prefs = root + '/preferences/user/' + ids.owner;
  const user = root + '/user/' + ids.owner;
  await unchanged(async () => {
    await get('admin', root + '?userId=' + ids.owner, 404);
    await get('owner', root + '?isRead=maybe', 400);
    await get('owner', user + '?limit=0', 400);
    await get('owner', prefs + '/channel/unknown', 400);
    await get('owner', prefs + '/check?eventType=EVENT', 400);
    await get('admin', templates + '?limit=101', 400);
    await get('admin', templates + '?isActive=no', 400);
    await get('admin', templates + '/invalid', 400);
    await post('owner', prefs, { ...pref, enabled: 'false' }, 400);
    await put('owner', prefs, { preferences: [pref, pref] }, 400);
    await put(
      'owner',
      prefs,
      { preferences: [pref, { ...pref, channel: 'sms', userId: ids.other }] },
      400,
    );
    await post('other', prefs, pref, 404);
    for (const extra of [
      { type: 'LOGIN' },
      { email: 'outside@example.test' },
      { channels: ['email'] },
      { actorId: ids.admin },
      { relatedEntityType: 'call' },
      { userId: 'bad' },
      { title: '   ' },
    ])
      await post('admin', root, { ...manual, ...extra }, 400);
    await post('admin', root, { ...manual, userId: ids.suspended }, 404);
    await post('admin', root, { ...manual, userId: randomUUID() }, 404);
    await post(
      'admin',
      templated,
      { ...send, email: 'outside@example.test' },
      400,
    );
    for (const extra of [
      { isActive: true },
      { channel: 'sms' },
      { code: 'INVALID' },
      { body: '{{undeclared}}' },
      { bodyAr: '{{bad.value}}' },
      { variables: [{ name: 'client', required: 'false' }] },
      { variables: [...template.variables, ...template.variables] },
      { variables: [{ name: 'client', required: true, extra: true }] },
    ])
      await post('admin', templates, { ...template, ...extra }, 400);
  });
  const unverified = (await post('admin', root, manual)).data;
  assert.equal(unverified.email, 'unavailable');
  assert.equal(unverified.stored, true);
  const target = await db.user.update({
    where: { id: ids.owner },
    data: { emailVerified: true },
  });
  const before = emailCount(c);
  const created = (await post('admin', templates, template)).data;
  assert.equal(created.isActive, false);
  assert.equal(created.version, 1);
  const path = templates + '/' + created.id;
  await unchanged(async () => {
    assert.equal(
      (await get('admin', templates + '?isActive=false&limit=1')).data[0].id,
      created.id,
    );
    assert.equal(h.matches.at(-1)?.route, 'GET /notifications/templates');
    assert.equal((await get('staff', path)).data.code, template.code);
    assert.equal(
      (await get('admin', templates + '/code/' + template.code)).data.id,
      created.id,
    );
    await post('admin', templates, template, 409);
    await put('admin', path, { version: 1, isActive: true }, 400);
    await put('admin', path, { version: 1, code: 'other' }, 400);
    await put('admin', path, { version: 1 }, 400);
    await patch('admin', path + '/activate', { version: 1 }, 403);
    await patch('staff', path + '/activate', {}, 400);
    await remove('admin', path + '?version=1', 403);
    await remove('staff', path, 400);
    await post('admin', templated, send, 404);
    for (const variables of [
      {},
      { client: 12 },
      { client: 'name', other: 'extra' },
      { client: 'bad\r\nvalue' },
    ])
      await post('admin', path + '/render', { variables }, 400);
    const preview = await post('admin', path + '/render', {
      variables: send.variables,
    });
    assert.equal(preview.data.body, 'Private update for Private client');
  });
  assert.equal(
    (await put('admin', path, { version: 1, name: 'New name' })).data.version,
    2,
  );
  await patch('staff', path + '/activate', { version: 1 }, 409);
  assert.equal(
    (await patch('staff', path + '/activate', { version: 2 })).data.version,
    3,
  );
  await unchanged(async () => {
    await patch('admin', path + '/deactivate', { version: 3 }, 403);
    await put('admin', path, { version: 3, body: 'changed' }, 409);
    await remove('staff', path + '?version=3', 409);
    await post('admin', templated, { ...send, variables: {} }, 400);
  });
  const accepted = (await post('admin', templated, send)).data;
  assert.equal(accepted.email, 'accepted');
  assert.equal(accepted.stored, false);
  assert.equal(h.effects.at(-1)?.payload, target.email);
  assert.equal(emailCount(c), before + 1);
  assert.equal(await db.notification.count({ where: { id: accepted.id } }), 0);
  const worker = h.app.get(NotificationWorker);
  const system = {
    userId: ids.operator,
    roles: ['system'],
    status: 'active' as const,
    permissions: ['notification:dispatch'],
  };
  await unchanged(async () => {
    await assert.rejects(
      async () => worker.dispatch({ ...system, userId: ids.other }, send),
      /Forbidden/,
    );
    await assert.rejects(
      async () => worker.dispatch({ ...system, roles: ['admin'] }, send),
      /Forbidden/,
    );
  });
  assert.equal((await worker.dispatch(system, send)).email, 'accepted');
  await post('owner', prefs + '/initialize');
  assert.ok((await get('owner', prefs)).data.preferences.length);
  assert.ok((await get('owner', prefs + '/channel/email')).data.length);
  await post('owner', prefs, pref);
  const check = prefs + '/check?channel=email&eventType=' + pref.eventType;
  assert.equal((await get('owner', check)).data.enabled, false);
  const enabled = (
    await get(
      'owner',
      prefs + '/channels-for-event?eventType=' + pref.eventType,
    )
  ).data.channels;
  assert.ok(enabled.includes('in_app') && !enabled.includes('email'));
  assert.equal(
    (await get('owner', check.replace(pref.eventType, template.code))).data
      .enabled,
    false,
  );
  const suppressed = emailCount(c);
  assert.equal((await post('staff', templated, send)).data.email, 'suppressed');
  assert.equal((await post('admin', root, manual)).data.email, 'suppressed');
  await put('owner', prefs, {
    preferences: [{ ...pref, channel: 'in_app' }, pref],
  });
  const blocked = (await post('admin', root, manual)).data;
  assert.equal(blocked.stored, false);
  assert.equal(await db.notification.count({ where: { id: blocked.id } }), 0);
  await post('owner', prefs + '/reset');
  await post('owner', prefs + '/channel/email/disable-all');
  assert.equal(
    (await get('owner', check.replace(pref.eventType, 'NEW_EVENT'))).data
      .enabled,
    false,
  );
  assert.equal((await post('admin', templated, send)).data.email, 'suppressed');
  assert.equal(emailCount(c), suppressed);
  await post('owner', prefs + '/channel/email/enable-all');
  assert.equal((await get('owner', check)).data.enabled, true);
  await remove('owner', prefs);
  assert.equal((await get('owner', prefs)).data.preferences.length, 0);
  // A template-specific opt-out must survive the default announcement setting.
  await post('owner', prefs, { ...pref, eventType: template.code });
  assert.equal((await post('admin', templated, send)).data.email, 'suppressed');
  await remove('owner', prefs);
  const localTemplate = { ...template, code: 'inbox_alert', channel: 'in_app' };
  const localPath =
    templates + '/' + (await post('admin', templates, localTemplate)).data.id;
  await patch('staff', localPath + '/activate', { version: 1 });
  const local = (
    await post('staff', templated, {
      ...send,
      templateCode: localTemplate.code,
    })
  ).data;
  assert.equal(local.stored, true);
  assert.equal(local.email, 'suppressed');
  assert.equal(
    (await get('owner', root + '/' + local.id)).data.message,
    'Private update for Private client',
  );
  assert.equal(emailCount(c), suppressed);
  h.sender.fail = true;
  try {
    assert.equal((await post('admin', templated, send)).data.email, 'failed');
  } finally {
    h.sender.fail = false;
  }
  const call = await db.callRequest.findFirstOrThrow({
    where: { subscriberId: ids.owner, deletedAt: null },
  });
  const reference = { relatedEntityType: 'call', relatedEntityId: call.id };
  await unchanged(async () => {
    await post(
      'admin',
      root,
      { ...manual, ...reference, userId: ids.other },
      404,
    );
    await post(
      'admin',
      templated,
      { ...send, ...reference, userId: ids.other },
      404,
    );
  });
  const receipt = (await post('admin', root, { ...manual, ...reference })).data;
  assert.equal(receipt.email, 'accepted');
  const item = root + '/' + receipt.id;
  assert.equal((await get('owner', item)).data.relatedEntityId, call.id);
  assert.equal(h.matches.at(-1)?.route, 'GET /notifications/:id');
  const list = await get(
    'owner',
    root + '?isRead=false&relatedEntityType=call&orderDir=desc',
  );
  assert.equal(
    list.pagination.total,
    await db.notification.count({
      where: { userId: ids.owner, isRead: false, relatedEntityType: 'call' },
    }),
  );
  assert.equal((await get('owner', user)).data[0].userId, ids.owner);
  const unread = user + '/unread';
  const count = async () =>
    (await get('owner', unread + '/count')).data.unreadCount;
  const initial = await count();
  assert.equal((await get('owner', user + '/stats')).data.unread, initial);
  assert.ok(
    (await get('owner', unread)).data.some(
      (n: { id: string }) => n.id === receipt.id,
    ),
  );
  await patch('owner', item + '/read');
  assert.equal(await count(), initial - 1);
  await patch('owner', item + '/unread');
  assert.equal(await count(), initial);
  await post('owner', user + '/read-all');
  assert.equal(await count(), 0);
  await remove('owner', item);
  await get('owner', item, 404);
  const sender = h.app.get(NotificationIntegrationService);
  const invoice = await db.membershipInvoice.findFirstOrThrow({
    where: { membership: { userId: ids.owner } },
  });
  const payload = {
    userId: ids.owner,
    userEmail: 'ignored@example.test',
    invoiceId: invoice.id,
    invoiceNumber: 'Internal',
    amount: 45,
    currency: 'SAR',
    dueDate: new Date(),
  };
  const saved = await sender.notifyInvoiceCreated(payload);
  assert.ok(saved);
  assert.equal(
    (await get('owner', root + '/' + saved.id)).data.relatedEntityType,
    'invoice',
  );
  assert.equal(h.effects.at(-1)?.payload, target.email);
  await unchanged(async () => {
    assert.equal(
      await sender.notifyInvoiceCreated({ ...payload, userId: ids.other }),
      null,
    );
  });
  for (const type of [
    'call',
    'consultation',
    'legal_opinion',
    'litigation',
  ] as const) {
    assert.ok(
      await db.notification.count({ where: { relatedEntityType: type } }),
      'Missing real business notifications for ' + type,
    );
  }
  const historical = await db.messageTemplate.create({
    data: {
      ...template,
      code: 'legacy_review',
      channel: 'email',
      isActive: true,
    },
  });
  await post(
    'admin',
    templated,
    { ...send, templateCode: historical.code },
    404,
  );
  if (!process.argv.includes('--local-rollback'))
    await failures(c, manual, prefs);
  await patch('staff', path + '/deactivate', { version: 3 });
  await post('staff', templated, send, 404);
  await remove('staff', path + '?version=3', 409);
  await remove('staff', path + '?version=4');
  await get('admin', path, 404);
  const logs = await db.auditLog.findMany({
    where: {
      OR: [
        { action: { startsWith: 'template.' } },
        { action: { startsWith: 'notification.' } },
      ],
    },
  });
  for (const [action, who] of Object.entries({
    'template.create': 'admin',
    'template.activate': 'staff',
    'template.update': 'admin',
    'template.deactivate': 'staff',
    'template.delete': 'staff',
    'notification.manual': 'admin',
    'notification.worker': 'operator',
    'notification.templated': 'admin',
    'notification.preferences.set': 'owner',
  })) {
    assert.ok(
      logs.some((l) => l.action === action && l.userId === ids[who]),
      action,
    );
  }
  const raw = JSON.stringify(logs);
  for (const secret of [
    target.email,
    manual.title,
    manual.message,
    send.variables.client,
    template.name,
    template.body,
  ])
    assert.ok(!raw.includes(secret));
  const other = (await post('admin', root, { ...manual, userId: ids.other }))
    .data;
  await remove('owner', user);
  assert.equal(
    await db.notification.count({ where: { userId: ids.owner } }),
    0,
  );
  assert.equal(
    (await get('other', root + '/' + other.id)).data.userId,
    ids.other,
  );
  const successes = new Set(
    h.matches
      .slice(start)
      .filter((m) => m.status >= 200 && m.status < 300)
      .map((m) => m.route),
  );
  assert.deepEqual(
    [...endpoints].filter((route) => !successes.has(route)),
    [],
  );
  console.log(
    'ACCESS-03 verified all',
    endpoints.size,
    'notification routes with real persistence and mocked mail',
  );
}

async function failures(c: Checks, manual: object, prefs: string) {
  const { db, post, unchanged, h, tokens } = c;
  await post('owner', prefs, { ...pref, channel: 'sms' });
  await db.$executeRawUnsafe(
    `ALTER TABLE "AuditLog" ADD CONSTRAINT "notification_fault" CHECK (action NOT IN ('notification.manual','template.create','notification.preferences.reset','notification.preferences.set')) NOT VALID`,
  );
  try {
    await unchanged(async () => {
      await post('admin', templates, { ...template, code: 'failure' }, 500);
      await post('owner', prefs + '/reset', {}, 500);
      await c.put(
        'owner',
        prefs,
        {
          preferences: [
            { ...pref, channel: 'sms' },
            { ...pref, enabled: true },
          ],
        },
        500,
      );
      await post('admin', root, manual, 500);
    });
  } finally {
    await db.$executeRawUnsafe(
      'ALTER TABLE "AuditLog" DROP CONSTRAINT "notification_fault"',
    );
  }
  const draft = (await post('admin', templates, { ...template, code: 'race' }))
    .data;
  const edit = (name: string) =>
    request(h.app.getHttpServer())
      .put(templates + '/' + draft.id)
      .set('Authorization', tokens.admin)
      .send({ version: 1, name });
  assert.deepEqual(
    (await Promise.all([edit('First'), edit('Second')]))
      .map((r) => r.status)
      .sort(),
    [200, 409],
  );
  assert.equal(
    await db.auditLog.count({
      where: { entityId: draft.id, action: 'template.update' },
    }),
    1,
  );
}
