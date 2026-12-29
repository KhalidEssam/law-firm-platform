import { refundPurchase } from './refunds';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import request from 'supertest';
import type { PaymentSource } from '@prisma/client';
import { PaymentWorker } from '../../src/core/application/payments/payment.worker';
import type { Checks } from './ownership-assertions';

export async function payments(c: Checks) {
  const { db, h, ids, tokens } = c;
  const { app, paymob: g } = h;
  const worker = app.get(PaymentWorker);
  const client = request(app.getHttpServer());
  const url = '/payments/intents';
  const owner = ids.owner;
  const tier = await db.membershipTier.create({
    data: { name: randomUUID(), price: 10.01, currency: 'EGP' },
  });
  const m = await db.membership.upsert({
    where: { userId: owner },
    update: {},
    create: { userId: owner, tierId: tier.id, isActive: false },
  });
  async function payment(amount = 10.01, currency: 'EGP' | 'SAR' = 'EGP') {
    const invoice = await db.membershipInvoice.create({
      data: {
        membershipId: m.id,
        invoiceNumber: randomUUID(),
        amount,
        currency,
        dueDate: new Date(),
      },
    });
    if (amount === 10.01 && currency === 'EGP') {
      const response = await client
        .post('/memberships/' + m.id + '/payments')
        .set('Authorization', tokens.owner)
        .send({ invoiceId: invoice.id, amount, currency });
      assert.equal(response.status, 201, JSON.stringify(response.body));
      const id = String(response.body.payment.id);
      const saved = await db.membershipPayment.findUniqueOrThrow({
        where: { id },
      });
      assert.equal(saved.provider, 'paymob');
      assert.equal(saved.currency, 'EGP');
      return id;
    }
    const p = await db.membershipPayment.create({
      data: { invoiceId: invoice.id, amount, currency, provider: 'paymob' },
    });
    return p.id;
  }
  function start(
    id: string,
    key: string = randomUUID(),
    type: PaymentSource = 'membership',
    who = 'owner',
    extra = {},
  ) {
    return client
      .post(url)
      .set('Authorization', tokens[who])
      .set('Idempotency-Key', key)
      .send({ sourceType: type, sourceId: id, ...extra });
  }
  async function checkout(id: string, type: PaymentSource = 'membership') {
    const res = await start(id, randomUUID(), type);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const intent = String(res.body.id);
    const a = await db.paymentAttempt.findUniqueOrThrow({
      where: { id: g.orders.get(g.orders.size + 99)!.special_reference },
    });
    assert.equal(a.intentId, intent);
    const order = Number(a.orderId);
    const t = g.transaction(order);
    g.answers.set(order, t);
    return { a, order, t, intent };
  }
  function notify(order: number, suffix = '', tamper = false) {
    const { body, hmac } = g.callback(order, suffix);
    if (tamper) body.obj.amount_cents++;
    return client.post('/payments/webhooks/paymob').query({ hmac }).send(body);
  }
  const priorOrders = g.orders.size,
    firstOrder = 100 + priorOrders;
  const first = await payment(),
    key = randomUUID();
  await client
    .post(url)
    .send({ sourceType: 'membership', sourceId: first })
    .expect(401);
  await start(first, 'bad').expect(400);
  await start(first, key, 'membership', 'other').expect(404);
  await start(first, key, 'membership', 'owner', {
    amount: 1,
    currency: 'EGP',
    status: 'paid',
  }).expect(400);
  if (!process.argv.includes('--local-rollback'))
    await assert.rejects(payment(1.005), /Invalid precision/);
  await start(await payment(10, 'SAR')).expect(404);
  const opened = await start(first, key);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const intent = String(opened.body.id);
  assert.equal(opened.body.amountMinor, '1001');
  assert.equal(opened.body.currency, 'EGP');
  assert.equal(opened.body.clientSecret, 'transient');
  const replay = await start(first, key).expect(201);
  assert.equal(replay.body.id, intent);
  assert.equal(replay.body.clientSecret, undefined);
  await start(first).expect(409);
  await start(randomUUID(), key).expect(409);
  assert.equal(g.orders.size, priorOrders + 1);
  await client.get(url + '/' + intent).expect(401);
  await client
    .get(url + '/' + intent)
    .set('Authorization', tokens.other)
    .expect(404);
  await notify(firstOrder, '', true).expect(401);
  assert.equal(
    await db.paymentProviderEvent.count({
      where: { orderId: String(firstOrder) },
    }),
    0,
  );
  await notify(firstOrder).expect(202);
  await notify(firstOrder).expect(202);
  assert.equal(
    await db.paymentProviderEvent.count({
      where: { orderId: String(firstOrder) },
    }),
    1,
  );
  const t = g.transaction(firstOrder);
  g.answers.set(firstOrder, {
    ...t,
    is_auth: true,
    is_standalone_payment: false,
  });
  await worker.run();
  const state = async (id: string) =>
    (await db.paymentIntent.findUniqueOrThrow({ where: { id } })).state;
  assert.equal(await state(intent), 'authorized');
  assert.equal(
    await db.paymentSettlement.count({ where: { intentId: intent } }),
    0,
  );
  g.answers.set(firstOrder, t);
  g.failDelivery = true;
  await notify(firstOrder, '1').expect(202);
  await worker.run();
  assert.equal(await state(intent), 'settled');
  const receipt = await client
    .get(url + '/' + intent)
    .set('Authorization', tokens.owner)
    .expect(200);
  const settlement = await db.paymentSettlement.findUniqueOrThrow({
    where: { intentId: intent },
  });
  assert.equal(receipt.body.settlementReference, settlement.id);
  assert.equal(settlement.amountMinor, 1001n);
  const row = await db.membershipPayment.findUniqueOrThrow({
    where: { id: first },
    include: { invoice: true },
  });
  assert.equal(row.status, 'paid');
  assert.equal(row.invoice.status, 'paid');
  assert.equal(
    (await db.membership.findUniqueOrThrow({ where: { id: m.id } })).isActive,
    m.isActive,
  );
  const delivery = await db.paymentOutbox.findFirstOrThrow({
    where: { settlementId: settlement.id },
  });
  assert.equal(g.deliveries.has(delivery.id), false);
  assert.equal(delivery.deliveredAt, null);
  g.failDelivery = false;
  await db.paymentOutbox.updateMany({ data: { nextCheck: new Date(0) } });
  await notify(firstOrder, '2').expect(202);
  await worker.run();
  assert.equal(g.deliveries.has(delivery.id), true);
  assert.equal(
    await db.transactionLog.count({ where: { reference: first } }),
    1,
  );
  assert.equal(
    await db.paymentOutbox.count({ where: { settlementId: settlement.id } }),
    1,
  );
  g.answers.set(firstOrder, {
    ...t,
    is_refunded: true,
    refunded_amount_cents: 100,
  });
  await notify(firstOrder, '3').expect(202);
  await worker.run();
  assert.equal(await state(intent), 'reconciliation_required');
  assert.equal(
    await db.transactionLog.count({ where: { reference: first } }),
    1,
  );

  const wrongAmount = await checkout(await payment());
  g.answers.set(wrongAmount.order, { ...wrongAmount.t, amount_cents: 999 });
  await notify(wrongAmount.order).expect(202);
  await worker.run();
  assert.equal(await state(wrongAmount.intent), 'reconciliation_required');
  const denied = await checkout(await payment());
  await db.user.update({
    where: { id: owner },
    data: { profileStatus: 'suspended' },
  });
  try {
    await notify(denied.order).expect(202);
    await worker.run();
    assert.equal(await state(denied.intent), 'reconciliation_required');
  } finally {
    await db.user.update({
      where: { id: owner },
      data: { profileStatus: 'active' },
    });
  }
  const changed = await checkout(await payment());
  await db.membershipInvoice.update({
    where: {
      id: (
        await db.paymentIntent.findUniqueOrThrow({
          where: { id: changed.intent },
        })
      ).obligationId,
    },
    data: { amount: 99 },
  });
  await notify(changed.order).expect(202);
  await worker.run();
  assert.equal(await state(changed.intent), 'reconciliation_required');
  const mismatch = await checkout(await payment());
  g.answers.set(mismatch.order, { ...mismatch.t, currency: 'SAR' });
  await notify(mismatch.order).expect(202);
  await worker.run();
  assert.equal(await state(mismatch.intent), 'reconciliation_required');
  const missed = await checkout(await payment());
  await db.paymentAttempt.update({
    where: { id: missed.a.id },
    data: { nextCheck: new Date(0) },
  });
  await worker.run();
  assert.equal(await state(missed.intent), 'settled');
  g.answers.set(missed.order, { ...missed.t, is_voided: true });
  await db.paymentAttempt.update({
    where: { id: missed.a.id },
    data: { nextCheck: new Date(0) },
  });
  await worker.run();
  assert.equal(await state(missed.intent), 'reconciliation_required');
  const reused = await checkout(await payment());
  g.answers.set(reused.order, { ...reused.t, id: missed.t.id });
  await db.paymentAttempt.update({
    where: { id: reused.a.id },
    data: { nextCheck: new Date(0) },
  });
  await worker.run();
  assert.equal(await state(reused.intent), 'reconciliation_required');
  const late = await checkout(await payment());
  g.answers.set(late.order, { ...late.t, success: false });
  await notify(late.order).expect(202);
  await worker.run();
  assert.equal(await state(late.intent), 'failed');
  g.answers.set(late.order, late.t);
  await notify(late.order, '2').expect(202);
  await worker.run();
  assert.equal(await state(late.intent), 'reconciliation_required');
  const pending = await checkout(await payment());
  g.answers.delete(pending.order);
  await notify(pending.order).expect(202);
  await worker.run();
  assert.equal(await state(pending.intent), 'pending');
  await db.paymentProviderEvent.updateMany({
    where: { processedAt: null },
    data: { nextCheck: new Date(0), checks: 7 },
  });
  await worker.run();
  assert.equal(await state(pending.intent), 'reconciliation_required');

  const common = {
    subscriberId: owner,
    assignedProviderId: ids.provider,
    description: 'test',
  };
  const cost = {
    quoteCurrency: 'EGP' as const,
    quoteAmount: 10.01,
    quoteValidUntil: new Date(Date.now() + 3600000),
  };
  const opinion = await db.legalOpinionRequest.create({
    data: {
      ...common,
      ...cost,
      requestNumber: randomUUID(),
      subject: 'test',
      workflowStatus: 'assigned',
      status: 'assigned',
    },
  });
  const litigation = await db.litigationCase.create({
    data: {
      ...common,
      ...cost,
      caseNumber: randomUUID(),
      title: 'test',
      caseType: 'civil',
      status: 'quote_accepted',
      quoteVersion: 2,
      acceptedQuoteVersion: 1,
      quoteIssuedAt: new Date(Date.now() - 60000),
      quoteIssuerId: ids.provider,
      quoteAcceptedBy: owner,
      quoteAcceptedAt: new Date(),
    },
  });
  await start(litigation.id, randomUUID(), 'litigation').expect(404);
  await db.litigationCase.update({
    where: { id: litigation.id },
    data: { acceptedQuoteVersion: 2 },
  });
  const service = await db.serviceRequest.create({
    data: {
      ...common,
      status: 'quote_accepted',
      requestNumber: randomUUID(),
      serviceType: 'test',
      quote: {
        create: {
          amount: 10.01,
          currency: 'EGP',
          status: 'accepted',
          acceptedAt: new Date(),
          validUntil: cost.quoteValidUntil,
          providerId: ids.provider,
        },
      },
    },
  });
  for (const [type, id] of [
    ['opinion', opinion.id],
    ['litigation', litigation.id],
    ['service', service.id],
  ] as const) {
    await start(id, randomUUID(), type, 'other').expect(404);
    const p = await checkout(id, type);
    await notify(p.order).expect(202);
    await worker.run();
    assert.equal(await state(p.intent), 'settled');
    assert.equal(
      await db.transactionLog.count({
        where: { reference: id, status: 'paid', currency: 'EGP' },
      }),
      1,
    );
  }
  assert.equal(
    (
      await db.litigationSettlement.findUniqueOrThrow({
        where: { caseId: litigation.id },
      })
    ).quoteVersion,
    2,
  );
  assert.equal(
    (
      await db.opinionSettlement.findUniqueOrThrow({
        where: { opinionId: opinion.id },
      })
    ).amount.toString(),
    '10.01',
  );
  for (const item of [litigation, opinion, service])
    await refundPurchase(c, 'owner', item.id);
  g.failCheckout = true;
  await start(await payment()).expect(503);
  g.failCheckout = false;
  await db.paymentAttempt.updateMany({
    where: { state: 'created' },
    data: { nextCheck: new Date(0) },
  });
  await worker.run();
  assert.equal(
    await db.paymentAttempt.count({ where: { state: 'created' } }),
    0,
  );

  if (!process.argv.includes('--local-rollback')) {
    const concurrent = await payment(),
      sameKey = randomUUID();
    const results = await Promise.all([
      start(concurrent, sameKey),
      start(concurrent, sameKey),
    ]);
    assert.equal(results[0].status, 201);
    assert.equal(results[1].status, 201);
    assert.equal(results[0].body.id, results[1].body.id);
    const order = g.orders.size + 99;
    g.answers.set(order, g.transaction(order));
    await Promise.all([
      notify(order).expect(202),
      notify(order, '1').expect(202),
    ]);
    await db.$executeRawUnsafe(
      `ALTER TABLE "AuditLog" ADD CONSTRAINT "test_settle" CHECK(action <> 'payment.settled') NOT VALID`,
    );
    try {
      await worker.run();
      assert.equal(
        await db.transactionLog.count({ where: { reference: concurrent } }),
        0,
      );
      assert.equal(
        (
          await db.membershipPayment.findUniqueOrThrow({
            where: { id: concurrent },
          })
        ).status,
        'pending',
      );
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "AuditLog" DROP CONSTRAINT "test_settle"',
      );
    }
    await db.paymentProviderEvent.updateMany({
      where: { processedAt: null },
      data: { nextCheck: new Date(0) },
    });
    await Promise.all([worker.run(), worker.run()]);
    assert.equal(
      await db.transactionLog.count({ where: { reference: concurrent } }),
      1,
    );
  }
  console.log(
    'FIN-01 Paymob test adapter, EGP, three routes and four source workflows passed',
  );
}
