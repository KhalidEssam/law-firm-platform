import { refundPurchase } from './refunds';
import request from 'supertest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PaymentWorker } from '../../src/core/application/payments/payment.worker';
import { MembershipEntitlementWorker } from '../../src/core/application/membership/entitlements/membership-entitlement.worker';
import {
  MembershipIntegrationService,
  ServiceType,
} from '../../src/core/application/membership/services/membership-integration.service';
import type { Checks } from './ownership-assertions';

export async function entitlements(c: Checks) {
  const { db, h, ids, tokens } = c;
  h.evidence.simulate = false;
  const { app, paymob } = h;
  const worker = app.get(MembershipEntitlementWorker);
  const payments = app.get(PaymentWorker);
  const integration = app.get(MembershipIntegrationService);
  const api = request(app.getHttpServer());
  const root = '/membership-purchases';
  const isolated = !process.argv.includes('--local-rollback');
  const buyer = 'partner',
    userId = ids[buyer];
  const tier = await db.membershipTier.create({
    data: {
      name: randomUUID(),
      price: 300.75,
      currency: 'EGP',
      billingCycle: 'yearly',
    },
  });
  for (const [code, quotaPerMonth, quotaPerYear] of [
    ['CONSULTATION', 2, 1],
    ['LEGAL_OPINION', 0, null],
    ['CALL_REQUEST', null, null],
  ] as const) {
    const service = await db.service.upsert({
      where: { code },
      update: { isActive: true },
      create: { name: code, nameAr: code, code, category: 'legal' },
    });
    await db.tierService.create({
      data: {
        serviceId: service.id,
        tierId: tier.id,
        quotaPerMonth,
        quotaPerYear,
      },
    });
  }
  function buy(
    who: string,
    operation = 'activate',
    tierId = tier.id,
    key: string = randomUUID(),
    extra = {},
  ) {
    return api
      .post(root)
      .set('Authorization', tokens[who])
      .set('Idempotency-Key', key)
      .send({ tierId, operation, ...extra });
  }
  async function orderFor(who: string, paymentId: string) {
    const res = await api
      .post('/payments/intents')
      .set('Authorization', tokens[who])
      .set('Idempotency-Key', randomUUID())
      .send({ sourceType: 'membership', sourceId: paymentId });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const a = await db.paymentAttempt.findFirstOrThrow({
      where: { intentId: String(res.body.id) },
    });
    return Number(a.orderId);
  }
  async function callback(order: number, patch: object = {}, suffix = '') {
    const { body, hmac } = paymob.callback(order, suffix);
    paymob.answers.set(order, { ...paymob.transaction(order), ...patch });
    await api
      .post('/payments/webhooks/paymob')
      .query({ hmac })
      .send(body)
      .expect(202);
    await payments.run();
  }
  const key = randomUUID();
  await api
    .post(root)
    .send({ tierId: tier.id, operation: 'activate' })
    .expect(401);
  await buy(buyer, 'activate', tier.id, 'invalid').expect(400);
  await buy(buyer, 'activate', tier.id, key, {
    durationInMonths: 12,
    source: 'manual',
    userId: ids.other,
  }).expect(400);
  await buy(buyer, 'reactivate').expect(404);
  await buy(buyer, 'activate', tier.id, key, { source: 'trial' }).expect(400);
  const res = await buy(buyer, 'activate', tier.id, key);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const p = res.body as {
    id: string;
    membershipId: string;
    paymentId: string;
    amountMinor: string;
    state: string;
    invoiceId: string;
  };
  const membershipId = p.membershipId;
  const membership = () =>
    db.membership.findUniqueOrThrow({ where: { id: membershipId } });
  const purchase = (id: string) =>
    db.membershipPurchase.findUniqueOrThrow({ where: { id } });
  if (isolated) {
    await assert.rejects(
      db.membershipPurchase.update({
        where: { id: p.id },
        data: { amountMinor: 1n },
      }),
      /Immutable membership history/,
    );
    await assert.rejects(
      db.membershipEntitlementEvent.deleteMany({ where: { purchaseId: p.id } }),
      /Immutable membership history/,
    );
  }
  assert.equal(p.amountMinor, '30075');
  assert.equal(p.state, 'pending');
  assert.equal((await membership()).isActive, false);
  assert.equal((await membership()).autoRenew, false);
  assert.equal(
    (await buy(buyer, 'activate', tier.id, key).expect(201)).body.id,
    p.id,
  );
  await buy(buyer, 'renew', tier.id, key).expect(409);
  await buy(buyer).expect(409);
  await api
    .get(root + '/' + p.id)
    .set('Authorization', tokens.other)
    .expect(404);
  await api
    .get(root + '/' + p.id)
    .set('Authorization', tokens[buyer])
    .expect(200);
  const path = '/memberships/' + membershipId;
  await api
    .post(path + '/payments')
    .set('Authorization', tokens[buyer])
    .send({ invoiceId: p.invoiceId, amount: 300.75, currency: 'EGP' })
    .expect(404);
  await api
    .post(path + '/reactivate')
    .set('Authorization', tokens[buyer])
    .send({ durationInMonths: 12 })
    .expect(403);
  await api
    .get(path + '/quota/consultations')
    .set('Authorization', tokens[buyer])
    .expect(403);
  await db.membershipTier.update({
    where: { id: tier.id },
    data: { price: 450, billingCycle: 'monthly' },
  });
  await db.tierService.updateMany({
    where: { tierId: tier.id, quotaPerMonth: 2 },
    data: { quotaPerMonth: 999 },
  });
  const order = await orderFor(buyer, p.paymentId);
  await callback(order);
  h.events.offline = true;
  assert.equal((await purchase(p.id)).state, 'confirmed');
  assert.equal((await membership()).isActive, false);
  if (isolated) {
    await db.$executeRawUnsafe(
      `ALTER TABLE "MembershipQuotaWindow" ADD CONSTRAINT "test_alloc" CHECK ("used"<0) NOT VALID`,
    );
    try {
      await worker.run();
      assert.equal((await membership()).isActive, false);
      assert.equal(
        await db.membershipEntitlement.count({ where: { purchaseId: p.id } }),
        0,
      );
      assert.equal((await purchase(p.id)).state, 'confirmed');
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "MembershipQuotaWindow" DROP CONSTRAINT "test_alloc"',
      );
    }
    await db.membershipPurchase.update({
      where: { id: p.id },
      data: { nextCheck: new Date(0) },
    });
    await db.$executeRawUnsafe(
      `ALTER TABLE "AuditLog" ADD CONSTRAINT "test_grant" CHECK(action <> 'membership.entitlement_granted') NOT VALID`,
    );
    try {
      await worker.run();
      assert.equal(
        await db.membershipEntitlement.count({ where: { purchaseId: p.id } }),
        0,
      );
      assert.equal(
        await db.membershipPeriod.count({ where: { membershipId } }),
        0,
      );
      assert.equal((await membership()).isActive, false);
      assert.equal(
        await db.paymentSettlement.count({
          where: { obligationId: p.invoiceId },
        }),
        1,
      );
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "AuditLog" DROP CONSTRAINT "test_grant"',
      );
    }
    await db.membershipPurchase.update({
      where: { id: p.id },
      data: { nextCheck: new Date(0) },
    });
    await Promise.all([worker.run(), worker.run()]);
  } else await worker.run();
  assert.equal(h.events.delivered.size, 0);
  h.events.offline = false;
  await db.membershipEventDelivery.updateMany({
    data: { nextCheck: new Date(0) },
  });
  await worker.deliverEvents();
  await worker.deliverEvents();
  assert.equal(h.events.delivered.size, 2);
  const active = await membership();
  assert.equal(active.lifecycle, 'active');
  assert.ok(active.endDate);
  assert.equal((await purchase(p.id)).state, 'applied');
  assert.equal(
    await db.membershipEntitlement.count({ where: { purchaseId: p.id } }),
    1,
  );
  assert.equal(
    await db.membershipQuotaWindow.count({
      where: { period: { membershipId } },
    }),
    36,
  );
  const quota = path + '/quota/consultations';
  const read = async () =>
    (await api.get(quota).set('Authorization', tokens[buyer]).expect(200)).body
      .quota;
  assert.equal((await read()).remaining, 1);
  assert.equal(
    (await integration.validateMembershipForService(userId, ServiceType.CALL))
      .isUnlimited,
    true,
  );
  assert.equal(
    (
      await integration.validateMembershipForService(
        userId,
        ServiceType.LEGAL_OPINION,
      )
    ).isValid,
    false,
  );
  assert.equal(
    (
      await integration.validateMembershipForService(
        userId,
        ServiceType.LITIGATION,
      )
    ).isUnlimited,
    false,
  );
  await api
    .get(path + '/quota/cases')
    .set('Authorization', tokens[buyer])
    .expect(403);
  const debit = () =>
    api
      .put(quota + '/consume')
      .set('Authorization', tokens.platform)
      .send({ amount: 1 });
  if (isolated) {
    const statuses = (await Promise.all([debit(), debit()])).map(
      (r) => r.status,
    );
    assert.equal(statuses.filter((x) => x >= 200 && x < 300).length, 1);
    assert.ok(statuses.some((x) => x === 400 || x === 409));
  } else {
    const d = await debit();
    assert.ok(d.status >= 200 && d.status < 300, JSON.stringify(d.body));
  }
  assert.equal((await read()).remaining, 0);
  await debit().expect(400);
  await callback(order, {}, 'duplicate');
  await worker.run();
  assert.deepEqual((await membership()).endDate, active.endDate);
  const code = 'FIN05TEST';
  await db.membershipCoupon.create({
    data: {
      code,
      discountType: 'percentage',
      discountValue: 10,
      validFrom: new Date(Date.now() - 10000),
      validUntil: new Date(Date.now() + 86400000),
      maxRedemptions: 1,
    },
  });
  const applied = await c.post(
    buyer,
    '/memberships/' + membershipId + '/coupons/apply',
    { couponCode: code },
  );
  assert.equal(applied.discountAmount, 45);
  const renewKey = randomUUID();
  const renew = () => buy(buyer, 'renew', tier.id, renewKey);
  const renewals = isolated
    ? await Promise.all([renew(), renew()])
    : [await renew(), await renew()];
  assert.equal(renewals[0].status, 201, JSON.stringify(renewals[0].body));
  assert.equal(renewals[1].status, 201);
  assert.equal(renewals[0].body.id, renewals[1].body.id);
  const renewal = renewals[0].body;
  assert.equal(renewal.amountMinor, '40500');
  const discount = await db.membershipCouponRedemption.findUniqueOrThrow({
    where: { purchaseId: renewal.id },
  });
  assert.equal(discount.id, applied.redemptionId);
  assert.equal(discount.discountAmountMinor, 4500n);
  assert.equal(
    (
      await db.membershipInvoice.findUniqueOrThrow({
        where: { id: renewal.invoiceId },
      })
    ).amountMinor,
    40500n,
  );
  assert.equal(
    (
      await db.membershipPayment.findUniqueOrThrow({
        where: { id: renewal.paymentId },
      })
    ).amountMinor,
    40500n,
  );
  const nextOrder = await orderFor(buyer, renewal.paymentId);
  await callback(nextOrder);
  await worker.run();
  await worker.run();
  const periods = await db.membershipPeriod.findMany({
    where: { membershipId },
    orderBy: { startsAt: 'asc' },
  });
  assert.equal(periods.length, 2);
  assert.deepEqual(periods[1].startsAt, active.endDate);
  assert.equal((await read()).remaining, 0);
  assert.equal(
    await db.membershipEntitlementEvent.count({
      where: { purchaseId: renewal.id, kind: 'entitlement_granted' },
    }),
    1,
  );
  await refundPurchase(c, buyer, renewal.paymentId, true);
  assert.equal((await membership()).isActive, true);
  assert.deepEqual((await membership()).endDate, active.endDate);
  assert.equal((await read()).remaining, 0);
  assert.equal(
    (
      await db.membershipEntitlement.findUniqueOrThrow({
        where: { purchaseId: p.id },
      })
    ).revokedAt,
    null,
  );
  assert.ok(
    (
      await db.membershipEntitlement.findUniqueOrThrow({
        where: { purchaseId: renewal.id },
      })
    ).revokedAt,
  );
  console.log(
    'FIN-03 EGP partial, full, callback replay and prepaid coverage passed',
  );
  await callback(order, { is_voided: true }, 'void');
  assert.equal((await membership()).lifecycle, 'revoked');
  assert.equal((await purchase(p.id)).state, 'review');
  await api.get(quota).set('Authorization', tokens[buyer]).expect(403);

  const freeBody = {
    name: randomUUID(),
    price: 0,
    billingCycle: 'monthly',
    currency: 'EGP',
  };
  await api
    .post('/memberships/tiers')
    .set('Authorization', tokens.staff)
    .send(freeBody)
    .expect(400);
  await api
    .post('/memberships/tiers')
    .set('Authorization', tokens.staff)
    .send({ ...freeBody, freeEnrollment: true })
    .expect(201);
  assert.equal(
    (
      await db.membershipTier.findUniqueOrThrow({
        where: { name: freeBody.name },
      })
    ).freeEnrollment,
    true,
  );
  const freeTier = await db.membershipTier.create({
    data: { name: randomUUID(), price: 0, currency: 'EGP' },
  });
  await buy('second', 'activate', freeTier.id).expect(409);
  await db.membershipTier.update({
    where: { id: freeTier.id },
    data: { freeEnrollment: true },
  });
  const free = (await buy('second', 'activate', freeTier.id).expect(201)).body;
  assert.equal(free.state, 'applied');
  assert.equal(free.invoiceId, null);
  await buy('second', 'renew', freeTier.id).expect(409);
  await api
    .post('/memberships/' + free.membershipId + '/renew')
    .set('Authorization', tokens.second)
    .send({ durationInMonths: 12 })
    .expect(403);
  const past = new Date(Date.now() - 86400000);
  await db.membershipPeriod.updateMany({
    where: { membershipId: free.membershipId },
    data: { startsAt: new Date(+past - 86400000), endsAt: past },
  });
  await db.membership.update({
    where: { id: free.membershipId },
    data: { endDate: past },
  });
  await worker.run();
  assert.equal(
    (
      await db.membership.findUniqueOrThrow({
        where: { id: free.membershipId },
      })
    ).lifecycle,
    'expired',
  );
  const before = new Date();
  await buy('second', 'renew', freeTier.id).expect(201);
  assert.ok(
    (
      await db.membership.findUniqueOrThrow({
        where: { id: free.membershipId },
      })
    ).startDate >= before,
  );
  const purchased = (await buy('orgLawyer').expect(201)).body;
  const paidOrder = await orderFor('orgLawyer', purchased.paymentId);
  await callback(paidOrder);
  await worker.run();
  const managedPath = '/memberships/' + purchased.membershipId;
  await api
    .patch(managedPath + '/auto-renew')
    .set('Authorization', tokens.orgLawyer)
    .send({ autoRenew: true })
    .expect(200);
  const totalOrders = paymob.orders.size;
  await worker.run();
  assert.equal(paymob.orders.size, totalOrders);
  const cancel = await api
    .delete(managedPath)
    .set('Authorization', tokens.orgLawyer);
  assert.ok(
    cancel.status >= 200 && cancel.status < 300,
    JSON.stringify(cancel.body),
  );
  assert.equal(
    (
      await db.membership.findUniqueOrThrow({
        where: { id: purchased.membershipId },
      })
    ).lifecycle,
    'cancelled',
  );
  const reactivate = (await buy('orgLawyer', 'reactivate').expect(201)).body;
  await callback(await orderFor('orgLawyer', reactivate.paymentId));
  await worker.run();
  assert.equal((await purchase(reactivate.id)).state, 'applied');
  assert.equal(
    await db.membershipEntitlement.count({
      where: {
        purchase: { membershipId: purchased.membershipId },
        revokedAt: null,
      },
    }),
    1,
  );
  const missing = await db.membershipQuotaWindow.findFirstOrThrow({
    where: { period: { entitlement: { purchaseId: reactivate.id } } },
  });
  await db.membershipQuotaWindow.delete({ where: { id: missing.id } });
  await worker.reconcileWindows();
  assert.equal((await purchase(reactivate.id)).state, 'review');
  const bad = (await buy('orgManager').expect(201)).body;
  await callback(await orderFor('orgManager', bad.paymentId), {
    currency: 'SAR',
  });
  await worker.run();
  assert.equal((await purchase(bad.id)).state, 'review');
  assert.equal(
    await db.membershipEntitlement.count({ where: { purchaseId: bad.id } }),
    0,
  );
  const failed = (await buy('agent').expect(201)).body;
  await callback(await orderFor('agent', failed.paymentId), { success: false });
  await worker.run();
  assert.equal(
    await db.membershipEntitlement.count({ where: { purchaseId: failed.id } }),
    0,
  );
  await db.membershipPurchase.update({
    where: { id: failed.id },
    data: { expiresAt: past },
  });
  await worker.run();
  assert.equal((await purchase(failed.id)).state, 'expired');
  const retry = (await buy('agent').expect(201)).body;
  await callback(await orderFor('agent', retry.paymentId));
  await db.membershipPayment.update({
    where: { id: retry.paymentId },
    data: { amount: 1 },
  });
  await worker.run();
  assert.equal((await purchase(retry.id)).state, 'review');
  assert.equal(
    await db.membershipEntitlement.count({ where: { purchaseId: retry.id } }),
    0,
  );
  console.log(
    'FIN-02 verified purchase, activation, renewal, quota limits, expiry, reversal and recovery',
  );
}
