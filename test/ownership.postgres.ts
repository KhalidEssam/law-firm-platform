import { localTenantContract } from './support/tenant-contract';
import { requestFlows } from './support/request-flows';
import {
  verifyHttpContracts,
  verifySchemas,
} from './support/request-contracts';
import { exactMoney } from './support/exact-money';
import { fixtureSettlement } from './support/refund-fixtures';
import { RefundWorker } from '../src/core/application/billing/refunds/refund.worker';
import { entitlements } from './support/entitlements';
import { payments } from './support/payments';
import { documentAccess } from './support/document-access';
import { providerAccess } from './support/provider-access';
import { notificationAccess } from './support/notification-access';
import { routingAccess, verifyDispatch } from './support/routing-access';
import { financialAccess } from './support/financial-access';
import { reconcile, additions } from '../prisma/reconcile-access';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actors, database } from './support/ownership-fixtures';
import { startApp } from './support/authenticated-test-app';
import {
  assertions,
  verifyRegistration,
  type Checks,
} from './support/ownership-assertions';

async function authorizeFixtures(c: Checks) {
  const { db } = c;
  await assert.rejects(
    reconcile(db, ['user/settle:invoices'], true),
    /Unapproved mapping/,
  );
  const result = await reconcile(db, additions, true);
  for (const delta of Object.values(result.after))
    assert.deepEqual(delta, { extra: [], missing: [] });
  const repeat = await reconcile(db, additions, true);
  assert.deepEqual(repeat.before, repeat.after);
}
test(
  'AUTH-04, ACCESS-01 through ACCESS-04 DOC-01/02/03, FIN-01/02/03/04/05 and NEST-02 via signed JWTs and PostgreSQL',
  { timeout: 220000 },
  async () => {
    await database(process.argv.includes('--local-rollback'), async (db) => {
      const h = await startApp(db);
      try {
        verifyRegistration(h);
        verifySchemas(h);
        const a = await actors(db, h);
        const c = assertions(db, h, a);

        if (process.argv.includes('--tenant-only'))
          return await localTenantContract(db, h);
        if (
          !process.argv.includes('--contracts-only') &&
          !process.argv.includes('--money-only') &&
          !process.argv.includes('--provider-only') &&
          !process.argv.includes('--entitlements-only') &&
          !process.argv.includes('--methods-only') &&
          !process.argv.includes('--payments-only') &&
          !process.argv.includes('--document-only')
        )
          await c.denials();
        await authorizeFixtures(c);
        if (process.argv.includes('--contracts-only')) {
          await requestFlows(c);
          return;
        }
        if (process.argv.includes('--money-only')) {
          await exactMoney(c);
          return;
        }
        if (process.argv.includes('--methods-only')) {
          await financialAccess(c);
          return;
        }
        if (process.argv.includes('--entitlements-only')) {
          await entitlements(c);
          return;
        }
        if (process.argv.includes('--payments-only')) {
          await payments(c);
          return;
        }
        if (process.argv.includes('--document-only')) {
          await documentAccess(c);
          return;
        }
        if (process.argv.includes('--provider-only')) {
          await providerAccess(c);
          return;
        }
        for (const run of [
          routingAccess,
          financialAccess,
          finance,
          consultation,
          opinions,
          litigation,
          tickets,
          revocation,
          inbox,
          notificationAccess,
        ])
          await run(c);
        if (!process.argv.includes('--local-rollback')) await conflict(c);
        await providerAccess(c);
        await documentAccess(c);
        await payments(c);
        await entitlements(c);
        await exactMoney(c);
        c.summary();
        await requestFlows(c);
        await localTenantContract(db, h);
        verifyHttpContracts(h);
      } finally {
        await h.close();
      }
    });
  },
);

async function memberships(c: Checks) {
  const { db, get, post, put, patch, remove, ids, unchanged } = c;
  const root = '/memberships',
    tiers = root + '/tiers';
  const tier = async (price: number) =>
    (
      await post('staff', tiers, {
        name: 'Ownership ' + price,
        price,
        billingCycle: 'monthly',
      })
    ).tier.id as number;
  const tierId = await tier(80),
    higher = await tier(120),
    unused = await tier(200);
  await put('staff', tiers + '/' + unused, { price: 201 });
  await remove('staff', tiers + '/' + unused);
  const service = await db.service.create({
    data: {
      code: 'AUTH04_CALL',
      name: 'Fixture call',
      nameAr: 'Fixture',
      category: 'call',
    },
  });
  const serviceId = service.id;
  const servicePath = tiers + '/' + tierId + '/services';
  const { tierService } = await post('staff', servicePath, {
    serviceId,
    quotaPerMonth: 10,
  });
  const edit = root + '/tier-services/' + tierService.id;
  await put('staff', edit, { quotaPerMonth: 11 });
  for (const path of [
    tiers,
    tiers + '/' + tierId,
    servicePath,
    servicePath + '/' + service.id + '/quota',
  ])
    await get('anonymous', path);
  await get('anonymous', tiers + '/' + unused, 404);
  const catalog = (await get('anonymous', servicePath)).tierServices;
  assert.deepEqual(Object.keys(catalog[0]).sort(), [
    'discountPercent',
    'quotaPerMonth',
    'quotaPerYear',
    'rolloverUnused',
    'serviceId',
  ]);
  const quota = (
    await get('anonymous', servicePath + '/' + service.id + '/quota')
  ).quota;
  assert.deepEqual(Object.keys(quota).sort(), [
    'isUnlimited',
    'quotaPerMonth',
    'quotaPerYear',
    'rolloverUnused',
  ]);
  await db.tierService.update({
    where: { id: tierService.id },
    data: { isActive: false },
  });
  assert.equal((await get('anonymous', servicePath)).tierServices.length, 0);
  assert.equal(
    (await get('anonymous', servicePath + '/' + service.id + '/quota')).quota,
    null,
  );
  await db.tierService.update({
    where: { id: tierService.id },
    data: { isActive: true },
  });
  await db.service.update({
    where: { id: serviceId },
    data: { isActive: false },
  });
  assert.equal((await get('anonymous', servicePath)).tierServices.length, 0);
  assert.equal(
    (await get('anonymous', servicePath + '/' + service.id + '/quota')).quota,
    null,
  );
  await db.service.update({
    where: { id: serviceId },
    data: { isActive: true },
  });
  await unchanged(async () => {
    await post('owner', root, { tierId }, 403);
  });
  c.h.evidence.simulate = true;
  const { membership } = await post('owner', root, { tierId });
  assert.equal(membership.userId, ids.owner);
  const foreign = (await post('other', root, { tierId })).membership
    .id as string;
  const id = membership.id as string,
    path = root + '/' + id;
  for (const [who, expected, hidden] of [
    ['owner', id, foreign],
    ['other', foreign, id],
  ]) {
    const response = JSON.stringify(await get(who, root + '/me'));
    assert.ok(response.includes(expected) && !response.includes(hidden));
  }
  await get('staff', root + '/user/' + ids.owner);
  await get('staff', path);
  for (const suffix of [
    'list',
    'statistics',
    'tier-distribution',
    'tier-change-stats?startDate=2020-01-01&endDate=2035-01-01',
    'expiring',
  ])
    await get('staff', root + '/admin/' + suffix);
  await get('staff', root + '/admin/tier-change-stats', 400);
  await get(
    'staff',
    root + '/admin/tier-change-stats?startDate=2026-01-02&endDate=2026-01-01',
    400,
  );
  await unchanged(async () => {
    await post('other', root, { tierId, userId: ids.owner }, 403);
    await get('other', path, 403);
    await remove('other', path, 404);
    for (const suffix of [
      '/status',
      '/change-history',
      '/quota/consultations',
      '/service-usage',
      '/service-usage/summary',
      '/service-usage/' + serviceId + '/remaining',
    ])
      await get('other', path + suffix, 404);
    await patch('other', path + '/auto-renew', { autoRenew: false }, 404);
    await post('other', path + '/pause', {}, 404);
    await post(
      'other',
      path + '/coupons/apply',
      { couponCode: 'unknown' },
      404,
    );
  });
  c.h.evidence.simulate = false;
  await unchanged(async () => {
    await post('owner', path + '/renew', { durationInMonths: 1 }, 403);
    await post('owner', path + '/upgrade', { newTierId: higher }, 403);
  });
  c.h.evidence.simulate = true;
  await post('owner', path + '/renew', { durationInMonths: 1 });
  for (const autoRenew of ['false', 'true', 0, null])
    await patch('owner', path + '/auto-renew', { autoRenew }, 400);
  await patch('owner', path + '/auto-renew', { autoRenew: false });
  assert.equal(
    (await db.membership.findUniqueOrThrow({ where: { id } })).autoRenew,
    false,
  );
  await get('staff', root + '/admin/list?isActive=false&tierId=' + tierId);
  await get('staff', root + '/admin/list?isActive=maybe', 400);
  await get('staff', root + '/admin/expiring?includeAutoRenew=false&days=30');
  await get('staff', root + '/admin/expiring?days=3days', 400);
  await get('anonymous', tiers + '/1e0', 400);
  await post(
    'staff',
    tiers,
    {
      name: 'Invalid',
      price: 10,
      billingCycle: 'monthly',
      quota: { unknown: 5 },
    },
    400,
  );
  await post(
    'staff',
    tiers,
    { name: 'Invalid', price: 10, billingCycle: 'monthly', isActive: 'false' },
    400,
  );
  await db.membershipCoupon.create({
    data: {
      code: 'OWNERSHIP',
      discountType: 'percentage',
      discountValue: 10,
      validFrom: new Date(Date.now() - 10000),
      validUntil: new Date(Date.now() + 86400000),
      maxRedemptions: 10,
    },
  });
  await post('owner', path + '/coupons/apply', { couponCode: 'OWNERSHIP' });
  await put('platform', path + '/quota/consultations/consume', { amount: 1 });
  assert.equal(
    (await get('owner', path + '/quota/consultations')).quota.used,
    1,
  );
  await post('owner', path + '/upgrade', { newTierId: higher });
  await post('owner', path + '/downgrade', { newTierId: tierId });
  await post('owner', path + '/change-tier', { newTierId: higher });
  await post('owner', path + '/change-tier', { newTierId: tierId });
  await get('owner', path + '/change-history');
  const otherPath = root + '/' + foreign;
  await post('other', otherPath + '/pause', { reason: 'Brief absence' });
  await post('owner', otherPath + '/resume', {}, 404);
  c.h.evidence.simulate = false;
  await unchanged(async () => {
    await post('other', otherPath + '/resume', { extendEndDate: true }, 403);
  });
  c.h.evidence.simulate = true;
  const resumed = await post('other', otherPath + '/resume', {
    extendEndDate: true,
  });
  c.h.evidence.simulate = false;
  assert.equal(resumed.membership.userId, ids.other);
  assert.equal(resumed.membership.isActive, true);
  await get('owner', path + '/status');
  return { id, foreign, path, serviceId, edit };
}

async function usage(
  c: Checks,
  m: Awaited<ReturnType<typeof memberships>>,
  callRequestId: string,
) {
  const { post, get, remove, patch, db } = c;
  const usage = m.path + '/service-usage';
  const input = { serviceId: m.serviceId, callRequestId };
  await c.unchanged(async () => {
    await post(
      'staff',
      '/memberships/' + m.foreign + '/service-usage',
      input,
      404,
    );
    await post('owner', usage, input, 403);
  });
  // Synthetic legacy fixtures have no FIN-02 grant.
  c.h.evidence.simulate = true;
  await post('staff', usage, input);
  const record = await db.serviceUsage.findFirstOrThrow({
    where: { callRequestId },
  });
  assert.equal(record.membershipId, m.id);
  for (const suffix of ['', '/summary', '/' + m.serviceId + '/remaining'])
    await get('owner', usage + suffix);
  c.h.evidence.simulate = false;
  await get('staff', usage + '/unbilled');
  await patch('staff', '/memberships/service-usage/' + record.id + '/bill', {
    amount: 12,
  });
  await remove('staff', m.edit);
  await remove('owner', m.path);
  await c.unchanged(async () => {
    await post('owner', m.path + '/reactivate', { durationInMonths: 1 }, 403);
  });
  c.h.evidence.simulate = true;
  await post('owner', m.path + '/reactivate', { durationInMonths: 1 });
  c.h.evidence.simulate = false;
}

async function billing(c: Checks, m: Awaited<ReturnType<typeof memberships>>) {
  const { db, ids, post, patch, get, remove, unchanged } = c;
  const invoices = '/billing/invoices',
    tx = '/billing/transactions',
    refunds = '/billing/refunds';
  const issue = async () =>
    (
      await post('staff', invoices, {
        membershipId: m.id,
        amount: 42,
        dueDate: '2030-01-01',
      })
    ).invoice;
  const invoice = await issue();
  const payment = {
    invoiceId: invoice.id,
    provider: 'stripe',
    currency: 'EGP',
    amount: 42,
  };
  const pay = m.path + '/payments';
  const reads = [
    invoices + '/' + invoice.id,
    invoices + '/number/' + invoice.invoiceNumber,
    invoices + '/membership/' + m.id,
    invoices + '/membership/' + m.id + '/unpaid',
  ];
  for (const path of reads) await get('owner', path);
  await unchanged(async () => {
    for (const path of reads) await get('other', path, 404);
    await post('other', pay, payment, 404);
    await post(
      'other',
      '/memberships/' + m.foreign + '/payments',
      payment,
      404,
    );
    await post('owner', pay, { ...payment, amount: 1 }, 400);
    await patch('owner', invoices + '/' + invoice.id + '/paid', {}, 403);
  });
  const { payment: pending } = await post('owner', pay, payment);
  c.h.evidence.simulate = false;
  await unchanged(async () => {
    await post(
      'staff',
      '/memberships/payments/' + pending.id + '/complete',
      { providerTxnId: 'test-only' },
      403,
    );
    await patch('staff', invoices + '/' + invoice.id + '/paid', {}, 403);
    await patch('general', invoices + '/' + invoice.id + '/paid', {}, 403);
  });
  c.h.evidence.simulate = true;
  await post('staff', '/memberships/payments/' + pending.id + '/complete', {
    providerTxnId: 'test-only',
  });
  await patch('staff', invoices + '/' + (await issue()).id + '/paid');
  await patch('staff', invoices + '/' + (await issue()).id + '/overdue');
  await remove('staff', invoices + '/' + (await issue()).id);
  const card = await db.paymentMethod.findFirstOrThrow({
    where: { userId: ids.owner, state: 'verified', isDefault: true },
  });
  const method = '/payment-methods/' + card.id;
  await get('owner', method);
  await get('other', method, 404);
  const request = await db.serviceRequest.create({
    data: {
      requestNumber: 'scope-only',
      subscriberId: ids.owner,
      serviceType: 'legal',
      description: 'private',
    },
  });
  const wallet = { paymentMethodId: card.id, amount: 30 };
  const service = { serviceRequestId: request.id, amount: 30 };
  const subscription = { userId: ids.owner, membershipId: m.id, amount: 30 };
  await unchanged(async () => {
    await post('other', tx + '/wallet-topup', wallet, 404);
    await post('other', tx + '/service-payment', service, 404);
    await post(
      'staff',
      tx + '/subscription',
      { ...subscription, membershipId: m.foreign },
      404,
    );
  });
  const sub = (await post('staff', tx + '/subscription', subscription))
    .transaction;
  await post(
    'owner',
    tx + '/wallet-topup',
    { ...wallet, currency: 'SAR' },
    400,
  );
  await post('owner', tx + '/wallet-topup', { ...wallet, amount: 1.005 }, 400);
  await post(
    'owner',
    tx + '/wallet-topup',
    { ...wallet, amount: '1.005' },
    400,
  );
  const top = (
    await post('owner', tx + '/wallet-topup', {
      ...wallet,
      amount: '30.00',
      metadata: { funding: 'wallet' },
    })
  ).transaction;
  assert.equal(top.amountMinor, '3000');
  assert.equal(top.metadata?.funding, undefined);
  assert.equal(top.currency, 'EGP');
  const paid = (await post('owner', tx + '/service-payment', service))
    .transaction;
  await patch('staff', tx + '/' + top.id + '/failed');
  c.h.evidence.simulate = false;
  await unchanged(async () => {
    await patch('staff', tx + '/' + sub.id + '/paid', {}, 403);
  });
  c.h.evidence.simulate = true;
  await patch('staff', tx + '/' + sub.id + '/paid');
  c.h.evidence.simulate = false;
  await unchanged(async () => {
    await patch('staff', tx + '/' + sub.id + '/refunded', {}, 403);
  });
  c.h.evidence.simulate = true;
  await patch('staff', tx + '/' + sub.id + '/refunded');
  await patch('staff', tx + '/' + paid.id + '/paid');
  await get('staff', tx + '/reference/' + paid.reference);
  await fixtureSettlement(db, c.h.refunds, paid.id);
  const refund = {
    requestKey: randomUUID(),
    reason: 'Refund for cancelled service',
    amount: 30,
    transactionLogId: paid.id,
  };
  await post('other', refunds, refund, 404);
  const { refund: r } = await post('owner', refunds, refund);
  const rejected = (
    await post('owner', refunds, {
      reason: refund.reason,
      transactionLogId: paid.id,
      requestKey: randomUUID(),
      amount: 20,
    })
  ).refund;
  c.h.evidence.simulate = false;
  await unchanged(async () => {
    await patch('general', refunds + '/' + r.id + '/approve', {}, 403);
  });
  await patch('staff', refunds + '/' + rejected.id + '/reject');
  await patch('staff', refunds + '/' + r.id + '/approve');
  await unchanged(async () => {
    await patch(
      'staff',
      refunds + '/' + r.id + '/process',
      { refundReference: 'fixture' },
      403,
    );
  });
  c.h.evidence.simulate = true;
  const processed = await patch(
    'processor',
    refunds + '/' + r.id + '/process',
    {},
  );
  assert.equal(processed.refund.stage, 'queued');
  await c.h.app.get(RefundWorker).run();
  assert.equal(
    (await db.refund.findUniqueOrThrow({ where: { id: r.id } })).stage,
    'confirmed',
  );
  c.h.evidence.simulate = false;
  assert.equal(processed.refund.reviewedBy, ids.staff);
  for (const url of [
    tx + '/' + paid.id,
    tx + '/user/' + ids.owner,
    tx + '/user/' + ids.owner + '/summary',
    tx + '/user/' + ids.owner + '/total-spent',
    refunds + '/user/' + ids.owner,
    refunds + '/' + r.id,
  ]) {
    await get('owner', url);
    await get('other', url, 404);
  }
  for (const [base, paths] of [
    [invoices, ['', '/overdue', '/due-soon']],
    [tx, ['', '/pending', '/failed']],
    [
      refunds,
      [
        '',
        '/pending',
        '/approved',
        '/statistics',
        '/total-refunded',
        '/pending-amount',
      ],
    ],
  ] as const) {
    for (const tail of paths) {
      await get('staff', base + tail);
      await get('partner', base + tail, 403);
    }
  }
}

const fileData = {
  fileName: 'private.pdf',
  fileUrl: 'https://files.invalid/private',
  fileType: 'application/pdf',
  fileSize: 100,
};
async function consultation(c: Checks) {
  const { get, put, post, db, ids, unchanged, patch } = c;
  const root = '/consultation-requests';
  const body = {
    consultationType: 'legal_advice',
    subject: 'Private contract',
    description: 'Review the contract and liability for this client.',
  };
  const { id } = await post('owner', root, body);
  const path = root + '/' + id;
  const unrelated = await post('other', root, {
    ...body,
    subject: 'Separate record',
  });
  const dual = await post('dual', root, body);
  await put('other', root + '/' + unrelated.id + '/cancel', {
    reason: 'No longer needed',
  });
  const list = await get('owner', root + '?subscriberId=' + ids.other);
  assert.equal(list.pagination.total, 1);
  assert.equal(list.data[0].id, id);
  assert.equal(
    (await get('dual', root + '/my/consultations')).data[0].id,
    dual.id,
  );
  await get('admin', root + '/statistics/overview');
  await post('operator', root + '/sla/update');
  await put('admin', path + '/assign', { providerId: ids.dual });
  assert.equal((await get('dual', root + '/assigned/me')).data[0].id, id);
  await put('dual', path + '/in-progress');
  const routing = {
    requestType: 'consultation',
    requestId: id,
    newProviderId: ids.second,
    reason: 'Team handover',
  };
  await post('other', '/admin/routing/reassign', routing, 403);
  await post('admin', '/admin/routing/reassign', routing);
  const doc = await db.document.create({
    data: { ...fileData, uploadedBy: ids.owner },
  });
  const attachment = { documentId: doc.id };
  await unchanged(async () => {
    await get('other', path, 404);
    await get('dual', path, 404);
    await put('dual', path + '/complete', {}, 404);
    await post('other', path + '/documents', attachment, 404);
    await post('second', path + '/documents', attachment, 404);
    await post(
      'other',
      path + '/messages',
      { message: 'Unrelated message' },
      404,
    );
    await get('other', '/documents/' + doc.id + '/signed-url', 404);
  });
  assert.equal((await get('dual', root + '/assigned/me')).pagination.total, 0);
  await post('owner', path + '/documents', attachment);
  await get('owner', '/documents/' + doc.id, 404);
  await get('owner', path);
  await post('second', path + '/messages', {
    message: 'Review the private file.',
  });
  await put('second', path + '/complete');
  await post('owner', path + '/rating', { rating: 5 });
  await post('owner', path + '/dispute', {
    reason: 'Please review the completed service.',
  });
  const disputes = '/billing/disputes';
  const input = {
    consultationId: id,
    reason: 'Incorrect billing',
    description: 'The invoiced amount needs review.',
  };
  await post('other', disputes, input, 404);
  const { dispute } = await post('owner', disputes, input);
  const d = disputes + '/' + dispute.id;
  const evidence = { evidence: { document: 'receipt' } };
  await unchanged(async () => {
    await get('other', d, 404);
    await get('other', disputes + '/user/' + ids.owner, 404);
    await patch('other', d + '/evidence', evidence, 404);
  });
  await get('owner', d);
  await get('owner', disputes + '/user/' + ids.owner);
  await patch('owner', d + '/evidence', evidence);
  await patch('staff', d + '/priority', { priority: 'urgent' });
  await patch('staff', d + '/review');
  await patch('staff', d + '/escalate', { escalatedTo: ids.admin });
  for (const suffix of [
    '',
    '/open',
    '/active',
    '/escalated',
    '/high-priority',
    '/requiring-attention',
    '/statistics',
  ])
    await get('staff', disputes + suffix);
  const reviewed = await patch('staff', d + '/resolve', {
    resolution: 'Issued a corrected invoice.',
  });
  assert.equal(reviewed.dispute.resolvedBy, ids.staff);
  await patch('staff', d + '/close');
  await verifyDispatch(c, 'consultation', (await post('owner', root, body)).id);
}

async function opinions(c: Checks) {
  const { db, ids, get, post, put, remove, unchanged } = c;
  const base = '/legal-opinion-requests';
  const input = {
    opinionType: 'legal_analysis',
    subject: 'Private contract opinion',
    legalQuestion: 'Which contract terms apply to these proposed changes?',
    backgroundContext:
      'The parties are discussing a new contract and its duration. '.repeat(3),
    relevantFacts:
      'The contract is being renewed with new delivery provisions. '.repeat(3),
    jurisdiction: { country: 'Saudi Arabia' },
  };
  const { id } = await post('owner', base, input);
  const path = base + '/' + id;
  const reason = { reason: 'Please review the proposed decision.' };
  const cancelled = await post('other', base, input);
  await post('other', base + '/' + cancelled.id + '/cancel', reason);
  assert.equal(
    (await get('owner', base + '/my-requests?clientId=' + ids.other)).pagination
      .total,
    1,
  );
  await get('admin', base);
  await get('admin', base + '/statistics');
  await put('owner', path, { subject: null }, 400);
  await put('owner', path, { subject: 'Amended contract provisions' });
  await post('owner', path + '/submit');
  await post('admin', path + '/assign', { lawyerId: ids.provider });
  await post('provider', path + '/start-research');
  await post('admin', '/admin/routing/reassign', {
    requestType: 'legal_opinion',
    requestId: id,
    newProviderId: ids.second,
    ...reason,
  });
  await unchanged(async () => {
    await get('provider', path, 404);
    await get('other', path, 404);
    await post('provider', path + '/start-drafting', {}, 404);
  });
  await get('second', base + '/my-assignments');
  assert.equal(
    (await get('unassigned', base + '/my-assignments')).pagination.total,
    0,
  );
  await post('second', path + '/start-drafting');
  await post('second', path + '/submit-for-review');
  await post('admin', path + '/request-revision', reason);
  await post('second', path + '/start-drafting');
  await post('second', path + '/submit-for-review');
  const docs = '/documents/request/legal_opinion/' + id;
  await db.document.create({
    data: {
      ...fileData,
      uploadedBy: ids.second,
      legalOpinionId: id,
      opinionAudience: 'delivered',
    },
  });
  await get('other', docs, 404);
  assert.equal((await get('owner', docs)).data.length, 0);
  await post('admin', path + '/set-estimated-cost', {
    estimatedCost: { amount: 250, currency: 'SAR' },
  });
  const paymentReference = randomUUID();
  await db.opinionSettlement.create({
    data: {
      opinionId: id,
      reference: paymentReference,
      subscriberId: ids.other,
      amount: 250,
      currency: 'SAR',
      verifiedAt: new Date(),
    },
  });
  await unchanged(async () => {
    await post('admin', path + '/mark-as-paid', { paymentReference }, 409);
  });
  await db.opinionSettlement.update({
    where: { opinionId: id },
    data: { subscriberId: ids.owner },
  });
  await post('admin', path + '/mark-as-paid', { paymentReference });
  await post('admin', path + '/complete');
  assert.equal((await get('owner', docs)).data.length, 1);
  await get('owner', path);
  const reject = base + '/' + (await post('owner', base, input)).id;
  await post('owner', reject + '/submit');
  await post('admin', reject + '/reject', reason);
  await remove('staff', reject);
  await get('owner', reject, 404);
  const pending = (await post('owner', base, input)).id;
  await post('owner', base + '/' + pending + '/submit');
  await verifyDispatch(c, 'legal_opinion', pending);
}
async function litigation(c: Checks) {
  const { post, get, put, remove, db, ids, unchanged } = c;
  const base = '/litigation-cases';
  const body = {
    caseType: 'civil',
    title: 'Private contract litigation',
    description:
      'Detailed background for this contract dispute and the remedy sought.',
    caseDetails: {
      courtFileNumber: 'private',
      plaintiff: { name: 'Client', type: 'individual' },
    },
  };
  const { id } = await post('owner', base, body);
  const path = base + '/' + id;
  await put('owner', path, { courtName: 'Civil court' });
  await post(
    'other',
    base + '/' + (await post('other', base, body)).id + '/cancel',
  );
  assert.equal((await get('owner', base + '/my-cases')).pagination.total, 1);
  await get('platform', base);
  const providerId = ids.provider;
  await post('platform', path + '/assign', { providerId });
  await get('provider', base + '/my-assignments');
  assert.equal(
    (await get('unassigned', base + '/my-assignments')).pagination.total,
    0,
  );
  const quote = {
    amount: 250.35,
    currency: 'SAR',
    validUntil: new Date(Date.now() + 3600000).toISOString(),
    quoteDetails: { baseAmount: 250.35 },
  };
  await post('provider', path + '/send-quote', quote);
  const quoteVersion = 1;
  await unchanged(async () => {
    await get('other', path, 404);
    await post('other', path + '/accept-quote', { quoteVersion }, 404);
    await post('second', path + '/send-quote', quote, 404);
  });
  await post('owner', path + '/accept-quote', { quoteVersion });
  const paymentReference = randomUUID(),
    refundReference = randomUUID();
  const data = {
    caseId: id,
    subscriberId: ids.owner,
    providerId,
    quoteVersion,
    paymentReference,
    amount: quote.amount,
    currency: 'SAR' as const,
    verifiedAt: new Date(),
  };
  await db.litigationSettlement.create({
    data: { ...data, subscriberId: ids.other },
  });
  await post('admin', path + '/mark-as-paid', { paymentReference }, 409);
  await db.litigationSettlement.update({
    where: { caseId: id },
    data: { subscriberId: ids.owner },
  });
  await post('platform', path + '/mark-as-paid', { paymentReference });
  assert.equal((await get('owner', path)).paymentReference, undefined);
  await post('admin', path + '/activate');
  await post('admin', path + '/close', { reason: 'Resolved by court' });
  await db.litigationSettlement.update({
    where: { caseId: id },
    data: {
      refundReference,
      refundAmount: quote.amount,
      refundedAt: new Date(),
    },
  });
  await post('admin', path + '/refund', { refundReference });
  assert.equal((await get('admin', base + '/statistics')).totalRevenue, 0);
  await remove('staff', path);
  await get('owner', path, 404);
  await verifyDispatch(c, 'litigation', (await post('owner', base, body)).id);
}

async function finance(c: Checks) {
  const m = await memberships(c);
  await billing(c, m);
  const id = await calls(c);
  await usage(c, m, id);
}

async function calls(c: Checks) {
  const { post, get, patch, http, db, ids, unchanged } = c;
  const base = '/call-requests',
    link = 'https://meet.google.com/abc-defg-hij';
  const create = async () =>
    (
      await post('owner', base, {
        purpose: 'Private tenancy dispute',
        consultationType: 'civil',
      })
    ).callRequest.id as string;
  const time = (minutes: number) =>
    new Date(Date.now() + minutes * 60000).toISOString();
  const slot = (minutes: number) => ({
    scheduledAt: time(minutes),
    durationMinutes: 30,
  });
  const span = '?startDate=' + time(-1440) + '&endDate=' + time(1440);
  const id = await create(),
    path = base + '/' + id;
  const subscriber = base + '/subscriber/' + ids.owner,
    provider = base + '/provider/' + ids.provider;
  await post('admin', path + '/assign', { providerId: ids.provider });
  await post('provider', path + '/schedule', slot(60));
  await post('owner', path + '/reschedule', slot(5));
  await patch('provider', path + '/call-link', { callLink: link });
  assert.equal((await get('owner', path)).callRequest.callLink, link);
  assert.equal((await get('admin', path)).callRequest.callLink, undefined);
  await get('provider', provider);
  await get('provider', provider + '/upcoming');
  await get(
    'provider',
    provider + '/availability?scheduledAt=' + time(90) + '&durationMinutes=30',
  );
  await get('platform', base + '/admin/scheduled' + span);
  await post('admin', '/admin/routing/reassign', {
    requestType: 'call',
    requestId: id,
    newProviderId: ids.second,
    reason: 'Different professional requested',
  });
  await unchanged(async () => {
    await get('provider', path, 404);
    await get('other', path, 404);
    await get('other', subscriber, 404);
    await get('other', subscriber + '/minutes' + span, 404);
    await post('provider', path + '/start', {}, 404);
    await get('second', provider, 404);
  });
  assert.equal((await get('owner', path)).callRequest.callLink, undefined);
  await post('second', path + '/schedule', { ...slot(2), callLink: link });
  await post('second', path + '/start');
  await post('second', path + '/end');
  assert.equal(
    (await db.callRequest.findUniqueOrThrow({ where: { id } })).status,
    'completed',
  );
  await get('owner', subscriber);
  await get('owner', subscriber + '/minutes' + span);
  const missed = await create(),
    absent = base + '/' + missed;
  await post('admin', absent + '/assign', { providerId: ids.provider });
  await post('provider', absent + '/schedule', slot(10));
  await db.callRequest.update({
    where: { id: missed },
    data: { scheduledAt: new Date(Date.now() - 60000) },
  });
  await get('admin', base + '/admin/overdue');
  await post('provider', absent + '/no-show');
  await http('owner', 'delete', base + '/' + (await create()), {
    reason: 'Changed plans',
  });
  await get('platform', base);
  await verifyDispatch(c, 'call', await create());
  return id;
}

async function tickets(c: Checks) {
  const { post, get, patch, remove, db, ids, unchanged, h } = c;
  const root = '/support-tickets';
  const body = {
    subject: 'Sensitive support ticket',
    description: 'Please check this private case invoice.',
    category: 'billing',
  };
  const { ticket } = await post('owner', root, body);
  const path = root + '/' + ticket.id,
    number = root + '/number/' + ticket.ticketNumber,
    docs = '/documents/request/support_ticket/' + ticket.id;
  await patch('owner', path, { subject: 'Revised private billing ticket' });
  await patch('admin', path + '/priority', { priority: 'urgent' });
  for (const suffix of [
    '',
    '/open',
    '/active',
    '/unassigned',
    '/high-priority',
    '/overdue',
    '/requiring-attention',
    '/statistics',
    '/category/billing',
  ]) {
    const result = await get('platform', root + suffix);
    assert.ok(!JSON.stringify(result).includes(body.description));
  }
  await patch('admin', path + '/assign', { assignedTo: ids.agent });
  await patch('agent', path + '/start-progress');
  const upload = async (who: string, status: number) => {
    const response = await request(h.app.getHttpServer())
      .post('/documents/upload/support_ticket/' + ticket.id)
      .set('Authorization', c.tokens[who])
      .attach('file', Buffer.from('fixture'), 'case.pdf');
    assert.equal(response.status, status, JSON.stringify(response.body));
    return response.body.id as string;
  };
  const evidence = await upload('owner', 201),
    internal = await upload('agent', 201);
  assert.deepEqual(
    (await get('owner', docs)).data.map((f: { id: string }) => f.id),
    [evidence],
  );
  assert.equal((await get('agent', docs)).data.length, 2);
  await patch('admin', path + '/assign', { assignedTo: ids.nextAgent });
  await unchanged(async () => {
    await upload('agent', 404);
    await get('agent', path, 404);
    await get('agent', docs, 404);
    await get('other', number, 404);
    await get('other', root + '/user/' + ids.owner, 404);
    await get('agent', '/documents/' + internal + '/signed-url', 404);
    await get('other', '/documents/' + evidence, 404);
    await patch('agent', path + '/resolve', {}, 404);
    await patch('other', path + '/reopen', {}, 404);
  });
  assert.equal((await get('owner', number)).ticket.assignedTo, undefined);
  await get('owner', root + '/user/' + ids.owner);
  assert.equal(
    (await get('agent', root + '/assigned/' + ids.agent)).tickets.length,
    0,
  );
  assert.equal(
    (await get('nextAgent', root + '/agent/' + ids.nextAgent + '/workload'))
      .workload.total,
    1,
  );
  await get('nextAgent', path);
  await patch('nextAgent', path + '/resolve');
  await patch('owner', path + '/reopen');
  await patch('nextAgent', path + '/resolve');
  await patch('platform', path + '/close');
  await remove('staff', path);
  await get('admin', docs, 404);
  const history = await db.supportTicketHistory.findMany({
    where: { ticketId: ticket.id },
  });
  assert.equal(
    history.length,
    await db.auditLog.count({ where: { entityId: ticket.id } }),
  );
  assert.ok(
    history.some((r) => r.action === 'resolve' && r.actorId === ids.nextAgent),
  );
}

async function revocation(c: Checks) {
  const { db, ids, roleId, get, subjects } = c;
  const root = '/memberships/admin/list';
  const cases = [
    ['staff', 'system_admin', 'read:memberships', root],
    ['legacyStaff', 'system_admin', 'read:invoices', '/billing/invoices'],
    [
      'admin',
      'admin',
      'consultation:view-statistics',
      '/consultation-requests/statistics/overview',
    ],
    ['legacy', 'admin', 'template:read', '/notifications/templates'],
    ['legacy', 'admin', 'routing:read', '/admin/routing/rules'],
    ['legacy', 'admin', 'opinion:read', '/legal-opinion-requests'],
    ['admin', 'admin', 'case:read', '/litigation-cases'],
    ['admin', 'admin', 'call:read', '/call-requests'],
    ['admin', 'admin', 'report:support-tickets', '/support-tickets'],
  ];
  for (const [who, role, permission, path] of cases) {
    // Reuse precisely the same previously issued bearer throughout each transition.
    await get(who, path);
    const where = { roleId: roleId(role), permission: { name: permission } };
    assert.equal(
      (
        await db.rolePermission.updateMany({
          where,
          data: { deletedAt: new Date() },
        })
      ).count,
      1,
    );
    await get(who, path, 403);
    await db.rolePermission.updateMany({ where, data: { deletedAt: null } });
    const assignment = { userId: ids[who], roleId: roleId(role) };
    await db.userRole.updateMany({
      where: assignment,
      data: { deletedAt: new Date() },
    });
    await get(who, path, 403);
    await db.userRole.updateMany({
      where: assignment,
      data: { deletedAt: null },
    });
    await get(who, path);
  }
  await db.user.update({
    where: { id: ids.staff },
    data: { profileStatus: 'suspended' },
  });
  await get('staff', root, 403);
  await db.user.update({
    where: { id: ids.staff },
    data: { profileStatus: 'active' },
  });
  await get('staff', root);
  await db.userIdentity.update({
    where: {
      issuer_providerUserId: {
        issuer: process.env.AUTH0_DOMAIN + '/',
        providerUserId: subjects.legacyStaff,
      },
    },
    data: { isPrimary: false, deletedAt: new Date() },
  });
  await get('legacyStaff', root, 403);
  await c.unchanged(async () => {
    for (const who of ['invalidSignature', 'expired'])
      await get(who, '/memberships/me', 401);
    for (const who of ['pending', 'revoked', 'unlinked'])
      await get(who, '/memberships/me', 403);
    for (const path of [
      '/reports',
      '/sla/policies',
      '/admin/routing/providers/workload',
    ])
      await get('owner', path, 403);
  });
  await get('admin', '/admin/routing/providers/workload');
}

async function inbox(c: Checks) {
  const { get, db, ids, patch, remove, post, unchanged } = c;
  const notice = await db.notification.findFirstOrThrow({
    where: {
      userId: ids.owner,
      type: 'CALL_REQUEST_CREATED',
      relatedEntityType: 'call',
    },
    orderBy: { createdAt: 'desc' },
  });
  assert.ok(notice.relatedEntityId);
  const root = '/notifications',
    item = root + '/' + notice.id,
    user = root + '/user/' + ids.owner;
  assert.equal((await get('owner', item)).data.message, notice.message);
  assert.ok(
    (await get('owner', user)).data.some(
      (n: { id: string }) => n.id === notice.id,
    ),
  );
  await unchanged(async () => {
    await get('anonymous', user, 401);
    for (const url of [
      item,
      user,
      user + '/unread',
      user + '/unread/count',
      user + '/stats',
      root + '?userId=' + ids.owner,
      root + '/preferences/user/' + ids.owner,
    ])
      await get('other', url, 404);
    const list = await get('other', root);
    assert.ok(!JSON.stringify(list).includes(notice.id));
    assert.equal(
      list.pagination.total,
      await db.notification.count({ where: { userId: ids.other } }),
    );
    await patch('other', item + '/read', {}, 404);
    await patch('other', item + '/unread', {}, 404);
    await post('other', user + '/read-all', {}, 404);
    await remove('other', item, 404);
    await remove('other', user, 404);
  });
  await patch('owner', item + '/read');
  assert.ok(
    (await db.notification.findUniqueOrThrow({ where: { id: notice.id } }))
      .isRead,
  );
}

async function conflict(c: Checks) {
  const { db, post, ids, patch, tokens, h } = c;
  const { ticket } = await post('owner', '/support-tickets', {
    subject: 'Private issue',
    description: 'Check a billing entry on my account.',
    category: 'billing',
  });
  const path = '/support-tickets/' + ticket.id;
  await patch('admin', path + '/assign', { assignedTo: ids.agent });
  const where = { id: ticket.id };
  // Force the audit insert to fail, only in the disposable database.
  await db.$executeRawUnsafe(
    `ALTER TABLE "AuditLog" ADD CONSTRAINT "rollback_test" CHECK (action <> 'support_ticket.resolve') NOT VALID`,
  );
  try {
    await c.unchanged(async () => {
      await patch('agent', path + '/resolve', {}, 500);
    });
  } finally {
    await db.$executeRawUnsafe(
      'ALTER TABLE "AuditLog" DROP CONSTRAINT "rollback_test"',
    );
  }
  const send = (who: string, action: string, body: object) =>
    request(h.app.getHttpServer())
      .patch(path + action)
      .set('Authorization', tokens[who])
      .send(body);
  const [resolve, assign] = await Promise.all([
    send('agent', '/resolve', {}),
    send('admin', '/assign', { assignedTo: ids.nextAgent }),
  ]);
  const row = await db.supportTicket.findUniqueOrThrow({ where });
  assert.equal(row.version, 2);
  if (resolve.status === 200) {
    assert.equal(assign.status, 409);
    assert.equal(row.status, 'resolved');
    assert.equal(row.assignedTo, ids.agent);
  } else {
    assert.equal(assign.status, 200);
    assert.ok([404, 409].includes(resolve.status));
    assert.equal(row.status, 'open');
    assert.equal(row.assignedTo, ids.nextAgent);
  }
  assert.equal(
    await db.supportTicketHistory.count({ where: { ticketId: ticket.id } }),
    3,
  );
  assert.equal(await db.auditLog.count({ where: { entityId: ticket.id } }), 3);
}
