import { approvedPublicRoutes } from '../../src/auth/public-routes';
import assert from 'node:assert/strict';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer, MetadataScanner } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PERMISSIONS_KEY } from '../../src/auth/permissions.decorator';
import { ROLES_KEY } from '../../src/auth/roles.decorator';
import { LocalGrants } from '../../src/auth/decorators/local-grants.decorator';
import type { Checks } from './ownership-assertions';

export async function financialAccess(c: Checks) {
  const scanner = new MetadataScanner();
  const endpoints = new Set<string>();
  const prefixes = ['payment-methods', 'reports', 'analytics', 'dashboard'];
  await c.unchanged(async () => {
    for (const module of c.h.app.get(ModulesContainer).values())
      for (const { metatype: controller } of module.controllers.values()) {
        if (!controller) continue;
        const prefix = Reflect.getMetadata(PATH_METADATA, controller) as string;
        if (!prefixes.includes(prefix)) continue;
        assert.equal(Reflect.getMetadata(LocalGrants.KEY, controller), true);
        for (const name of scanner.getAllMethodNames(controller.prototype)) {
          const method = controller.prototype[name];
          const verb =
            RequestMethod[
              Reflect.getMetadata(METHOD_METADATA, method) as number
            ];
          if (!verb) continue;
          const path = Reflect.getMetadata(PATH_METADATA, method) as string;
          const route = '/' + prefix + (path === '/' ? '' : '/' + path);
          assert.ok(
            Reflect.getMetadata(PERMISSIONS_KEY, method)?.length,
            route,
          );
          assert.ok(Reflect.getMetadata(ROLES_KEY, method)?.length, route);
          endpoints.add(verb + ' ' + route);
          for (const who of [
            'anonymous',
            'expired',
            'invalidSignature',
            'suspended',
            'legacyNoRole',
            'noGrants',
          ]) {
            await c.http(
              who,
              verb.toLowerCase() as Parameters<Checks['http']>[1],
              route.replace(/:\w+/g, c.ids.owner),
              undefined,
              ['anonymous', 'invalidSignature', 'expired'].includes(who)
                ? 401
                : 403,
            );
            assert.equal(c.h.matches.at(-1)?.route, verb + ' ' + route);
          }
        }
      }
  });
  assert.equal(endpoints.size, 36);
  await paymentMethods(c);
  await reporting(c);
  const covered = new Set(
    c.h.matches
      .filter((m) => m.status >= 200 && m.status < 300)
      .map((m) => m.route),
  );
  const closed = [...endpoints].filter((k) => !covered.has(k));
  assert.deepEqual(closed, ['POST /payment-methods/:id/verify']);
  console.log(
    'ACCESS-01 public allowlist',
    approvedPublicRoutes.length,
    'protected additions',
    endpoints.size,
    'gateway disabled',
    closed,
  );
}

async function paymentMethods({
  db,
  ids,
  post,
  get,
  put,
  remove,
  unchanged,
}: Checks) {
  const root = '/payment-methods';
  const body = { type: 'wallet', details: { walletId: 'private-wallet' } };
  const original = await db.paymentMethod.create({
    data: {
      userId: ids.owner,
      type: 'wallet',
      isActive: true,
      isDefault: true,
      details: {
        type: 'wallet',
        data: { walletId: 'existing' },
        isVerified: true,
      },
    },
  });
  const created = await post('owner', root, body);
  assert.equal(created.isVerified, false);
  assert.equal(created.details, undefined);
  const path = root + '/' + created.id;
  await unchanged(async () => {
    await post('owner', root, { ...body, setAsDefault: true }, 400);
    await post('owner', path + '/set-default', {}, 400);
    for (const action of [
      'verify',
      'reset-failed-attempts',
      'mark-as-used',
      'record-failed-attempt',
    ])
      await post('owner', path + '/' + action, {}, 403);
    await post(
      'operator',
      path + '/verify',
      { verificationCode: '123456' },
      503,
    );
    await post(
      'owner',
      '/billing/transactions/wallet-topup',
      { amount: 10, paymentMethodId: created.id },
      404,
    );
    await remove('owner', path + '/permanent', 403);
    await put('other', path, { nickname: 'invalid' }, 404);
    await remove('other', path, 404);
    for (const action of ['activate', 'deactivate', 'restore', 'set-default'])
      await post('other', path + '/' + action, {}, 404);
    for (const suffix of ['', '/expiring/soon', '/statistics/overview'])
      await get('owner', root + suffix, 403);
  });
  assert.equal((await get('owner', root + '/my-default')).id, original.id);
  await put('owner', path, { nickname: 'Wallet' });
  await post('owner', path + '/deactivate');
  await post('owner', path + '/activate');
  await remove('owner', path);
  await get('owner', path, 404);
  await post('owner', path + '/restore');
  await get('owner', path);
  await db.paymentMethod.update({
    where: { id: created.id },
    data: { details: { type: 'wallet', data: body.details, isVerified: true } },
  });
  await post('owner', path + '/set-default');
  assert.equal(
    await db.paymentMethod.count({
      where: { userId: ids.owner, isDefault: true },
    }),
    1,
  );
  assert.equal((await get('owner', root + '/my-default')).id, created.id);
  await post('operator', path + '/mark-as-used');
  for (let i = 1; i <= 3; i++)
    assert.equal(
      (await post('operator', path + '/record-failed-attempt')).failedAttempts,
      i,
    );
  await unchanged(async () => {
    await post('owner', path + '/activate', {}, 403);
    await post('owner', path + '/reset-failed-attempts', {}, 403);
    await post('owner', path + '/set-default', {}, 400);
    await post('platform', path + '/record-failed-attempt', {}, 403);
  });
  assert.equal(
    (await post('staff', path + '/reset-failed-attempts')).failedAttempts,
    0,
  );
  for (const url of [root + '/my-methods', path])
    assert.ok(
      !JSON.stringify(await get('owner', url)).includes('private-wallet'),
    );
  for (const suffix of ['', '/expiring/soon', '/statistics/overview'])
    await get('admin', root + suffix);
  await remove('admin', path + '/permanent');
  await get('owner', path, 404);
}

async function reporting({
  post,
  get,
  remove,
  db,
  ids,
  unchanged,
  roleId,
}: Checks) {
  const reports = '/reports',
    metrics = '/analytics/metrics',
    dashboard = '/dashboard';
  const profile = await db.providerProfile.findUniqueOrThrow({
    where: { userId: ids.provider },
  });
  const other = await db.providerProfile.findUniqueOrThrow({
    where: { userId: ids.second },
  });
  const financial = reports + '/generate/financial';
  await unchanged(async () => {
    await post('general', financial, {}, 403);
    await post('staff', financial, { providerId: profile.id }, 400);
    await post(
      'staff',
      reports + '/generate/performance',
      { providerId: profile.id },
      400,
    );
    await get('owner', reports, 403);
    await get(
      'provider',
      dashboard + '/provider/summary?providerId=' + other.id,
      404,
    );
    await get('provider', dashboard + '/provider/summary', 404);
  });
  const report = await post('staff', financial, { generatedBy: ids.other });
  assert.equal(report.generatedBy, ids.staff);
  assert.equal(report.status, 'completed', JSON.stringify(report));
  const item = reports + '/' + report.id;
  assert.equal((await get('staff', item)).id, report.id);
  await unchanged(async () => {
    await get('general', item, 404);
    await remove('general', item, 404);
    assert.equal(
      (await get('general', reports + '?reportType=financial')).total,
      0,
    );
    for (const url of [
      reports,
      reports + '/statistics/summary',
      dashboard + '/admin/summary',
    ]) {
      const data = await get('general', url);
      assert.ok(!JSON.stringify(data).includes(report.id));
    }
  });
  for (const kind of ['operational', 'performance', 'compliance']) {
    const generated = await post('staff', reports + '/generate/' + kind);
    assert.equal(generated.generatedBy, ids.staff);
  }
  assert.equal((await get('staff', reports)).total, 4);
  assert.equal(
    (await get('staff', reports + '/statistics/summary')).byType.financial,
    1,
  );
  const metricName = 'provider.assignments';
  const metric = (providerId: string) => ({
    metricName,
    metricType: 'counter',
    value: 1,
    dimensions: { providerId },
  });
  await post('staff', metrics, metric(profile.id));
  await post('staff', metrics + '/batch', {
    metrics: [metric(other.id), metric(other.id)],
  });
  for (const suffix of ['', '/names', '/' + metricName + '/summary'])
    await get('staff', metrics + suffix);
  const range = {
    metricName,
    startDate: new Date(Date.now() - 86400000).toISOString(),
    endDate: new Date().toISOString(),
  };
  await post('staff', metrics + '/aggregate', range);
  await post('staff', metrics + '/timeseries', { ...range, interval: 'day' });
  const provider = dashboard + '/provider/summary?providerId=' + profile.id;
  assert.equal((await get('provider', provider)).last7Days.assignments, 1);
  await db.providerUser.updateMany({
    where: { userId: ids.provider },
    data: { isActive: false },
  });
  await get('provider', provider, 404);
  await db.providerUser.updateMany({
    where: { userId: ids.provider },
    data: { isActive: true },
  });
  const grant = {
    roleId: roleId('system_admin'),
    permission: { name: 'read:financial-reports' },
  };
  await db.rolePermission.updateMany({
    where: grant,
    data: { deletedAt: new Date() },
  });
  await get('staff', item, 404);
  await post('staff', financial, {}, 403);
  await db.rolePermission.updateMany({
    where: grant,
    data: { deletedAt: null },
  });
  await get('staff', item);
  await remove('staff', item);
  await remove('staff', metrics + '/cleanup?olderThanDays=90');
}
