import request from 'supertest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { LocalGrants } from '../../src/auth/decorators/local-grants.decorator';
import { publicRoute } from '../../src/auth/public-routes';
import { PERMISSIONS_KEY } from '../../src/auth/permissions.decorator';
import { ROLES_KEY } from '../../src/auth/roles.decorator';
import { ROUTING_DATA_PROVIDER } from '../../src/core/application/routing/ports/routing-data-provider';
import type { PrismaRoutingDataProvider } from '../../src/infrastructure/persistence/routing/prisma-routing-data-provider';
import { RequestType } from '../../src/core/domain/routing/value-objects/request-type.vo';
import type { Checks } from './ownership-assertions';

const profiles = '/provider-profiles',
  team = '/provider-users',
  services = '/provider-services',
  hours = '/provider-schedules',
  catalog = '/specializations',
  skills = '/provider-specializations',
  dashboard = '/dashboard/provider/summary';
const roots = [profiles, team, services, hours, catalog, skills];
const anon = 'anonymous',
  owner = 'provider',
  other = 'second',
  manager = 'orgManager',
  reviewer = 'orgReviewer';
function inventory(c: Checks) {
  const routes = new Map<string, boolean>();
  for (const mod of c.h.app.get(ModulesContainer).values())
    for (const { metatype: ctrl } of mod.controllers.values()) {
      if (!ctrl) continue;
      const root = '/' + Reflect.getMetadata(PATH_METADATA, ctrl);
      if (!roots.includes(root) && root !== '/dashboard') continue;
      assert.equal(Reflect.getMetadata(LocalGrants.KEY, ctrl), true);
      for (const name of Object.getOwnPropertyNames(ctrl.prototype)) {
        const fn = ctrl.prototype[name],
          method = Reflect.getMetadata(METHOD_METADATA, fn);
        if (method === undefined) continue;
        const suffix = Reflect.getMetadata(PATH_METADATA, fn),
          path = root + (suffix === '/' ? '' : '/' + suffix);
        if (root === '/dashboard' && path !== dashboard) continue;
        const key = RequestMethod[method] + ' ' + path;
        assert.ok(!routes.has(key), key);
        const open = !!publicRoute(ctrl, fn);
        if (!open) {
          assert.ok(Reflect.getMetadata(PERMISSIONS_KEY, fn)?.length, key);
          assert.ok(Reflect.getMetadata(ROLES_KEY, fn)?.length, key);
        }
        routes.set(key, open);
      }
    }
  assert.equal(routes.size, 46);
  assert.equal([...routes.values()].filter(Boolean).length, 18);
  return routes;
}
function safe(row: object, fields: string[]) {
  assert.deepEqual(Object.keys(row).sort(), fields.sort());
}
export async function providerAccess(c: Checks) {
  const routes = inventory(c);
  const { db, h, ids, post, put, get, remove, unchanged } = c;
  const start = h.matches.length;
  await unchanged(async () => {
    for (const [key, open] of routes) {
      if (open) continue;
      const [method, template] = key.split(' ');
      const path = template.replace(/:[a-zA-Z]+/g, randomUUID());
      for (const [who, expected] of [
        [anon, 401],
        ['noGrants', 403],
      ] as const)
        await c.http(
          who,
          method.toLowerCase() as 'get' | 'post' | 'put' | 'delete',
          path,
          undefined,
          expected,
        );
    }
  });
  const profile = async (name: string) =>
    (
      await db.providerProfile.findUniqueOrThrow({
        where: { userId: ids[name] },
      })
    ).id;
  const a = await profile(owner),
    b = await profile(other);
  const application = {
    organizationName: 'Provider audit',
    licenseNumber: 'ACCESS-04',
    taxNumber: 'private',
  };
  await post(
    'orgApplicant',
    profiles,
    { ...application, userId: ids.other },
    400,
  );
  const newOrg = await post('orgApplicant', profiles, application);
  const path = profiles + '/' + newOrg.id;
  assert.equal(await profile('orgApplicant'), newOrg.id);
  assert.equal(newOrg.isActive, false);
  await get(anon, path, 404);
  await get(anon, profiles + '?verificationStatus=pending', 400);
  await put('orgApplicant', path, { description: 'Firm description' });
  await put('orgApplicant', path, { isActive: true }, 400);
  await post(
    'orgApplicant',
    profiles,
    { ...application, licenseNumber: 'ACCESS-06' },
    409,
  );
  await post('orgApplicant', path + '/approve', {}, 403);
  await post(reviewer, path + '/approve');
  await post(reviewer, path + '/approve', {}, 409);
  const rejected = await post(reviewer, profiles, {
    ...application,
    licenseNumber: 'ACCESS-05',
  });
  await post(reviewer, profiles + '/' + rejected.id + '/approve', {}, 403);
  await post('staff', profiles + '/' + rejected.id + '/reject');
  await get(anon, profiles + '/' + rejected.id, 404);
  const publicFields = [
    'id',
    'organizationName',
    'organizationNameAr',
    'description',
    'descriptionAr',
  ];
  safe(await get(anon, path), publicFields);
  const list = await get(anon, profiles);
  assert.equal(
    list.total,
    await db.providerProfile.count({
      where: {
        verificationStatus: 'approved',
        isActive: true,
        deletedAt: null,
      },
    }),
  );
  for (const org of list.data) safe(org, publicFields);
  await remove('orgApplicant', path + '?soft=false', 400);
  await remove('orgApplicant', path);
  assert.ok(
    (await db.providerProfile.findUniqueOrThrow({ where: { id: newOrg.id } }))
      .deletedAt,
  );
  await get(anon, path, 404);

  const member = {
    providerId: a,
    userId: ids.orgManager,
    role: 'account_manager',
  };
  const lead = await post(owner, team, member);
  const lawyer = { providerId: a, userId: ids.orgLawyer, role: 'lawyer' };
  const worker = await post(manager, team, lawyer);
  const person = team + '/' + worker.id,
    roster = team + '/provider/' + a;
  assert.equal(worker.canAcceptRequests, false);
  assert.equal((await get(manager, person)).userId, ids.orgLawyer);
  assert.ok(
    (await get(owner, roster)).data.some(
      (u: { id: string }) => u.id === lead.id,
    ),
  );
  await put(owner, person, { canAcceptRequests: true });
  await post(other, team, {
    providerId: b,
    userId: ids.orgManager,
    role: 'assistant',
  });
  const dashboardA = dashboard + '?providerId=' + a;
  await get(manager, dashboardA);
  await get('orgLawyer', roster, 403);
  await put('orgLawyer', person, { canAcceptRequests: false }, 403);
  await get(manager, dashboard + '?providerId=' + b, 404);
  await unchanged(async () => {
    await post(owner, team, { ...lawyer, userId: ids.suspended }, 400);
    await post(manager, team, { ...member, userId: ids.other }, 403);
    await remove(manager, team + '/' + lead.id, 403);
    const principal = await db.providerUser.findFirstOrThrow({
      where: { userId: ids.provider, providerId: a },
    });
    await remove(owner, team + '/' + principal.id, 403);
    await put(owner, person, { canAcceptRequests: 'false' }, 400);
    await put(owner, person, { role: 'account_manager' }, 400);
    await remove(owner, person + '?soft=false', 400);
    await get(other, person, 404);
    await get(other, roster, 404);
    await put(other, profiles + '/' + a, { description: 'Other' }, 404);
    await remove(other, profiles + '/' + a, 404);
    await post(other, team, lawyer, 404);
    await put(other, person, { canAcceptRequests: false }, 404);
    await remove(other, person, 404);
    await get(manager, team + '/provider/' + b, 404);
    await get(other, dashboardA, 404);
    await post(
      'staff',
      '/analytics/metrics',
      {
        metricName: 'provider.assignments',
        metricType: 'counter',
        value: 1,
        dimensions: { providerId: ids.provider },
      },
      400,
    );
  });
  const service = await db.service.create({
    data: {
      code: 'ACCESS04',
      name: 'Audit',
      nameAr: 'Audit',
      category: 'civil',
    },
  });
  const offer = {
    providerId: a,
    serviceId: service.id,
    pricing: { type: 'fixed', currency: 'SAR', amount: 120 },
  };
  const offerPath = services + '/' + (await post(manager, services, offer)).id;
  const offerList = services + '/provider/' + a;
  safe(await get(anon, offerPath), [
    'id',
    'providerId',
    'serviceId',
    'service',
  ]);
  assert.equal((await get(anon, offerList)).total, 1);
  await put(owner, offerPath, { isActive: false });
  await get(anon, offerPath, 404);
  await put(owner, offerPath, { isActive: true });
  await db.service.update({
    where: { id: service.id },
    data: { isActive: false },
  });
  await get(anon, offerPath, 404);
  assert.equal((await get(anon, offerList)).total, 0);
  await db.service.update({
    where: { id: service.id },
    data: { isActive: true },
  });
  const day = {
    providerId: a,
    dayOfWeek: 0,
    startTime: '08:00',
    endTime: '17:00',
  };
  const slot = hours + '/' + (await post(manager, hours, day)).id;
  const schedule = hours + '/provider/' + a;
  safe(await get(anon, slot), [
    'id',
    'providerId',
    'dayOfWeek',
    'startTime',
    'endTime',
  ]);
  assert.equal((await get(anon, schedule + '?dayOfWeek=0')).length, 1);
  await put(owner, slot, { isAvailable: false });
  await get(anon, slot, 404);
  await put(owner, slot, { isAvailable: true });
  await unchanged(async () => {
    await post(owner, hours, day, 409);
    await put(owner, slot, { startTime: '19:00' }, 400);
    await put(owner, slot, { providerId: b }, 400);
    await put(
      owner,
      offerPath,
      {
        pricing: {
          type: 'range',
          minAmount: 20,
          maxAmount: 10,
          currency: 'SAR',
        },
      },
      400,
    );
    await post(other, services, offer, 404);
    await put(other, offerPath, { isActive: false }, 404);
    await remove(other, offerPath, 404);
    await post(other, hours, day, 404);
    await put(other, slot, { isAvailable: false }, 404);
    await remove(other, slot, 404);
  });

  const spec = { name: 'Audit', nameAr: 'Audit Arabic', category: 'audit' };
  const cat = await post('admin', catalog, spec);
  const catPath = catalog + '/' + cat.id;
  await put('admin', catPath, { description: 'Public' });
  await put('admin', catPath + '/deactivate');
  await get(anon, catPath, 404);
  assert.ok(
    !(await get(anon, catalog + '/categories')).categories.includes('audit'),
  );
  await put('admin', catPath + '/activate');
  for (const endpoint of [
    catalog,
    catalog + '/active',
    catalog + '/category/audit',
    catPath,
  ])
    await get(anon, endpoint);
  const claim = {
    providerId: a,
    specializationId: cat.id,
    experienceYears: 10,
  };
  const ps = await post(owner, skills, claim),
    skill = skills + '/' + ps.id;
  const byOrg = skills + '/provider/' + a,
    bySpec = skills + '/specialization/' + cat.id;
  await put(manager, skill, { experienceYears: 15 });
  await db.providerSpecialization.update({
    where: { id: ps.id },
    data: {
      isCertified: true,
      certifications: [{ certificateNumber: 'legacy' }],
    },
  });
  const candidates = () =>
    h.app
      .get<PrismaRoutingDataProvider>(ROUTING_DATA_PROVIDER)
      .providers(RequestType.CONSULTATION);
  const candidate = async () =>
    (await candidates()).find((row) => row.id === ids.provider)!;
  assert.equal((await candidate()).isCertified, false);
  assert.equal((await candidate()).experienceYears, 0);
  assert.equal((await get(anon, skill)).isCertified, false);
  const cert = skill + '/certification';
  const proof = {
    name: 'Bar',
    issuingAuthority: 'Registry',
    certificateNumber: 'PRIVATE-123',
    expiryDate: '2099-10-01',
    experienceYears: 4,
  };
  await unchanged(async () => {
    await post(owner, skills, { ...claim, isCertified: true }, 400);
    await put(owner, skill, { certifications: [proof] }, 400);
    await post(owner, cert, proof, 403);
    await post(other, skills, claim, 404);
    await put(other, skill, { experienceYears: 3 }, 404);
    await remove(other, skill, 404);
    await post(reviewer, cert, { ...proof, expiryDate: '2020-01-01' }, 400);
    await post(owner, catalog, spec, 403);
  });
  await post(reviewer, cert, proof);
  assert.equal((await candidate()).isCertified, true);
  assert.equal((await candidate()).experienceYears, 4);
  await db.providerCredential.updateMany({
    where: { expertiseId: ps.id },
    data: { expiresAt: new Date(0) },
  });
  assert.equal((await candidate()).isCertified, false);
  assert.equal((await get(anon, byOrg + '/certified')).total, 0);
  await db.providerCredential.updateMany({
    where: { expertiseId: ps.id },
    data: { expiresAt: new Date(proof.expiryDate) },
  });
  for (const endpoint of [
    skills,
    byOrg,
    byOrg + '/expertise',
    byOrg + '/certified',
    bySpec + '/top-providers',
  ]) {
    const data = (await get(anon, endpoint)).data;
    const row = data.find((r: { id: string }) => r.id === ps.id);
    safe(row, [
      'id',
      'providerId',
      'specializationId',
      'isCertified',
      'experienceYears',
    ]);
    assert.equal(row.experienceYears, 4);
    assert.equal(row.isCertified, true);
  }
  assert.equal((await get(anon, bySpec + '/count')).count, 1);
  await put('admin', catPath + '/deactivate');
  await get(anon, skill, 404);
  assert.equal((await get(anon, bySpec + '/count')).count, 0);
  await put('admin', catPath + '/activate');
  await db.providerProfile.update({
    where: { id: a },
    data: { verificationStatus: 'suspended' },
  });
  await unchanged(async () => {
    for (const endpoint of [skill, offerPath, profiles + '/' + a, slot])
      await get(anon, endpoint, 404);
    for (const endpoint of [byOrg, bySpec + '/top-providers', offerList])
      assert.equal((await get(anon, endpoint)).total, 0);
    assert.equal((await get(anon, bySpec + '/count')).count, 0);
    assert.deepEqual(await get(anon, schedule), []);
    await get(owner, dashboardA, 404);
    await put(manager, offerPath, { isActive: false }, 404);
  });
  await db.providerProfile.update({
    where: { id: a },
    data: { verificationStatus: 'approved' },
  });
  await remove(reviewer, cert + '/Bar');
  assert.equal((await candidate()).isCertified, false);
  assert.equal((await get(anon, byOrg + '/certified')).total, 0);
  const result = skills + '/record-case-result';
  const closed = await db.litigationCase.create({
    data: {
      caseNumber: randomUUID(),
      subscriberId: ids.owner,
      assignedProviderId: ids.provider,
      caseType: 'audit',
      title: 'Audit',
      description: 'Audit',
      courtName: 'Court',
      status: 'closed',
      closedAt: new Date(Date.now() - 86400000),
    },
  });
  const caseId = closed.id;
  await post('operator', result, { caseId, wasSuccessful: true }, 400);
  await post('operator', result, { caseId }, 404);
  await db.providerCaseOutcome.create({
    data: {
      caseId,
      expertiseId: ps.id,
      professionalId: ids.second,
      successful: true,
    },
  });
  await unchanged(async () => {
    await post('operator', result, { caseId }, 409);
  });
  await db.providerCaseOutcome.update({
    where: { caseId },
    data: { professionalId: ids.provider },
  });
  if (!process.argv.includes('--local-rollback')) {
    const send = () =>
      request(h.app.getHttpServer())
        .post(result)
        .set('Authorization', c.tokens.operator)
        .send({ caseId });
    const statuses = (await Promise.all([send(), send()]))
      .map((r) => r.status)
      .sort();
    assert.equal(statuses[0], 201);
    assert.ok([201, 409].includes(statuses[1]));
    await db.$executeRawUnsafe(
      `ALTER TABLE "AuditLog" ADD CONSTRAINT "reject_hours" CHECK (action <> 'update:provider-schedule') NOT VALID`,
    );
    try {
      await unchanged(async () => {
        await put(owner, slot, { isAvailable: false }, 500);
      });
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "AuditLog" DROP CONSTRAINT "reject_hours"',
      );
    }
  }
  for (let i = 0; i < 2; i++) {
    const record = await post('operator', result, { caseId });
    assert.equal(record.caseCount, 1);
    assert.equal(record.successRate, 100);
  }
  const tmp = await post('admin', catalog, { ...spec, name: 'Unused' });
  const expendable = await post(owner, skills, {
    ...claim,
    specializationId: tmp.id,
  });
  await remove(owner, skills + '/' + expendable.id);
  await remove('admin', catalog + '/' + tmp.id);
  const revoked = {
    roleId: c.roleId('provider_admin'),
    permission: { name: 'update:provider-schedule' },
  };
  assert.equal(
    (
      await db.rolePermission.updateMany({
        where: revoked,
        data: { deletedAt: new Date() },
      })
    ).count,
    1,
  );
  // The provider role retains its own grant, but cannot authorize management in this firm.
  await put(manager, slot, { isAvailable: false }, 404);
  await db.rolePermission.updateMany({
    where: revoked,
    data: { deletedAt: null },
  });
  await remove(owner, person);
  await remove(owner, team + '/' + lead.id);
  await unchanged(async () => {
    await get(manager, roster, 404);
    await get(manager, dashboardA, 404);
    await put(manager, slot, { isAvailable: false }, 404);
  });
  await remove(owner, offerPath);
  await remove(owner, slot);
  const audits = await db.auditLog.findMany({ where: { entityId: ps.id } });
  assert.ok(audits.length >= 4);
  assert.ok(!JSON.stringify(audits).includes(proof.certificateNumber));
  const requests = h.matches.slice(start);
  const passed = new Set(
    requests
      .filter((m) => m.status >= 200 && m.status < 300)
      .map((m) => m.route),
  );
  assert.deepEqual(
    [...routes.keys()].filter((k) => !passed.has(k)),
    [],
  );
  console.log(
    'ACCESS-04: 46/46 endpoints, 18 public, 28 protected, requests:',
    requests.length,
  );
}
