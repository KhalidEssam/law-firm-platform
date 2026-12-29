import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import request from 'supertest';
import { RefundWorker } from '../../src/core/application/billing/refunds/refund.worker';
import { PaymentWorker } from '../../src/core/application/payments/payment.worker';
import type { Checks } from './ownership-assertions';

export async function refundPurchase(
  c: Checks,
  buyer: string,
  sourceId: string,
  renewal = false,
) {
  const { db, h, post, patch, get } = c;
  const worker = h.app.get(RefundWorker);
  const s = await db.paymentSettlement.findFirstOrThrow({
    where: { intent: { sourceId } },
    include: { attempt: true },
  });
  const order = Number(s.attempt.orderId);
  const base = '/billing/refunds';
  const terms = {
    requestKey: randomUUID(),
    transactionLogId: s.ledgerId,
    amount: Number(s.amountMinor) / 100,
    reason: 'Cancellation by customer',
  };
  const stage = async (id: string) =>
    (await db.refund.findUniqueOrThrow({ where: { id } })).stage;
  const submit = async (id: string) => {
    await patch('staff', base + '/' + id + '/approve');
    await patch('staff', base + '/' + id + '/process', {}, 403);
    await patch('processor', base + '/' + id + '/process');
    await patch('processor', base + '/' + id + '/process');
  };
  if (renewal) {
    const first = { ...terms, amount: 100 };
    await post(buyer, base, { ...first, currency: 'SAR' }, 400);
    await post(buyer, base, { ...first, amount: 0.001 }, 400);
    await post(buyer, base, { ...first, amount: terms.amount + 1 }, 409);
    const id = String((await post(buyer, base, first)).refund.id);
    const alias = {
      paymentId: sourceId,
      amount: 100,
      requestKey: first.requestKey,
      reason: first.reason,
    };
    assert.equal((await post(buyer, base, alias)).refund.id, id);
    await post(buyer, base, { ...alias, amount: 99 }, 409);
    await submit(id);
    terms.requestKey = randomUUID();
    await post(buyer, base, terms, 409);
    h.refunds.timeout = true;
    await worker.run();
    assert.equal(await stage(id), 'review');
    await post(buyer, base, terms, 409);
    const { body, hmac } = h.paymob.callback(order, 'refund', true);
    const send = () =>
      request(h.app.getHttpServer())
        .post('/payments/webhooks/paymob')
        .query({ hmac })
        .send(body);
    await send().expect(202);
    await send().expect(202);
    assert.equal(
      await db.paymentProviderEvent.count({
        where: { orderId: String(order), outcome: 'child_inquiry' },
      }),
      1,
    );
    h.refunds.timeout = false;
    await worker.run();
    assert.equal(await stage(id), 'confirmed');
    assert.equal(h.refunds.calls.filter((x) => x === id).length, 1);
    assert.equal(
      (
        await db.membershipPayment.findUniqueOrThrow({
          where: { id: sourceId },
        })
      ).status,
      'partially_refunded',
    );
    assert.equal(
      (
        await db.membershipEntitlement.findUniqueOrThrow({
          where: { settlementId: s.id },
        })
      ).revokedAt,
      null,
    );
    const report = async () =>
      (
        await get(buyer, '/billing/transactions/user/' + s.userId + '/summary')
      ).summary.byCurrency.find(
        (b: { currency: string }) => b.currency === 'EGP',
      );
    const summary = await report();
    assert.equal(summary.debitsMinor, '70575');
    assert.equal(summary.refundsMinor, '10000');
    assert.equal(summary.netMinor, '-60575');
    terms.amount -= 100;
  }
  const id = String((await post(buyer, base, terms)).refund.id);
  await submit(id);
  await worker.run();
  assert.equal(await stage(id), 'confirmed');
  assert.equal((await get(buyer, base + '/' + id)).refund.currency, 'EGP');
  assert.equal(
    (await db.transactionLog.findUniqueOrThrow({ where: { id: s.ledgerId } }))
      .status,
    'refunded',
  );
  assert.equal(
    (
      await db.refund.aggregate({
        where: { settlementId: s.id, stage: 'confirmed' },
        _sum: { amountMinor: true },
      })
    )._sum.amountMinor,
    s.amountMinor,
  );
  const { body, hmac } = h.paymob.callback(order, 'refunded');
  h.paymob.answers.set(order, {
    ...body.obj,
    is_refunded: true,
    refunded_amount_cents: Number(s.amountMinor),
  });
  await request(h.app.getHttpServer())
    .post('/payments/webhooks/paymob')
    .query({ hmac })
    .send(body)
    .expect(202);
  await h.app.get(PaymentWorker).run();
  assert.equal(
    (await db.paymentAttempt.findUniqueOrThrow({ where: { id: s.attemptId } }))
      .state,
    'settled',
  );
  if (s.sourceType === 'litigation')
    assert.equal(
      (await db.litigationCase.findUniqueOrThrow({ where: { id: sourceId } }))
        .paymentStatus,
      'refunded',
    );
  if (s.sourceType === 'opinion')
    assert.ok(
      (
        await db.opinionSettlement.findUniqueOrThrow({
          where: { opinionId: sourceId },
        })
      ).reversedAt,
    );
}
