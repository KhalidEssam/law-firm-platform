import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import request from 'supertest';
import { CardVerificationService } from '../../src/core/application/payment-method/card-verification.service';
import { PaymentWorker } from '../../src/core/application/payments/payment.worker';
import type { Checks } from './ownership-assertions';

export async function savedCards(c: Checks) {
  const { db, h, ids, tokens, post, get, remove } = c;
  const g = h.paymob,
    api = request(h.app.getHttpServer()),
    worker = h.app.get(CardVerificationService);
  const root = '/payment-methods';
  let originalToken: string | undefined;
  async function checkout(
    mode: 'first' | 'last' | 'failed' | 'mismatch' | 'absent' | 'replay',
  ) {
    const service = await db.serviceRequest.create({
      data: {
        subscriberId: ids.owner,
        assignedProviderId: ids.provider,
        description: 'test',
        status: 'quote_accepted',
        requestNumber: randomUUID(),
        serviceType: 'test',
        quote: {
          create: {
            amount: 12.12,
            currency: 'EGP',
            status: 'accepted',
            acceptedAt: new Date(),
            validUntil: new Date(Date.now() + 3600000),
            providerId: ids.provider,
          },
        },
      },
    });
    const requestKey = randomUUID();
    const start = (consent: boolean, bearer = tokens.owner) =>
      api
        .post('/payments/intents')
        .set('Authorization', bearer)
        .set('Idempotency-Key', requestKey)
        .send({
          sourceType: 'service',
          sourceId: service.id,
          ...(consent ? { cardConsent: 'save_card' } : {}),
        });
    if (mode === 'first') await start(true, tokens.operator).expect(403);
    const res = await start(mode !== 'absent').expect(201);
    await start(mode === 'absent').expect(409);
    const attempt = await db.paymentAttempt.findFirstOrThrow({
      where: { requestKey },
    });
    const order = Number(attempt.orderId),
      t = g.transaction(order);
    const callback = g.card(
      order,
      mode === 'replay' ? originalToken : undefined,
    );
    const tokenId = callback.body.obj.id;
    if (mode === 'first') originalToken = tokenId;
    const send = (input: typeof callback | ReturnType<typeof g.callback>) =>
      api
        .post('/payments/webhooks/paymob')
        .query({ hmac: input.hmac })
        .send(input.body);
    const force = async () => {
      await db.paymentMethodDelivery.updateMany({
        where: { attemptId: attempt.id },
        data: { nextCheck: new Date(0) },
      });
      await worker.run();
    };
    const result = async () =>
      (
        await api
          .get('/payments/intents/' + res.body.id)
          .set('Authorization', tokens.owner)
          .expect(200)
      ).body.cardVerification;
    if (mode === 'first') {
      await send({ ...callback, hmac: '0'.repeat(128) }).expect(401);
      await send(callback).expect(202);
      await force();
      assert.equal((await result()).state, 'pending');
    }
    g.answers.set(order, mode === 'failed' ? { ...t, success: false } : t);
    await send(g.callback(order)).expect(202);
    await h.app.get(PaymentWorker).run();
    await send(callback).expect(202);
    await send(callback).expect(202);
    if (mode === 'absent') {
      assert.equal(
        await db.paymentMethodToken.count({ where: { attemptId: attempt.id } }),
        0,
      );
      return;
    }
    const proof = g.cards.get(tokenId)!;
    if (mode === 'mismatch')
      g.cards.set(tokenId, { ...proof, reference: 'foreign' });
    if (mode === 'last') {
      g.offline = true;
      await force();
      assert.equal((await result()).state, 'pending');
      g.offline = false;
    }
    await force();
    const record = await result();
    if (mode === 'failed' || mode === 'mismatch' || mode === 'replay') {
      assert.equal(record.state, mode === 'failed' ? 'failed' : 'review');
      assert.equal(record.methodId, null);
      return;
    }
    assert.equal(record.state, 'verified');
    assert.equal(
      await db.paymentMethodEvent.count({
        where: { attemptId: attempt.id, kind: 'verified' },
      }),
      1,
    );
    const read = await get('owner', root + '/' + record.methodId);
    assert.equal(read.canBeUsed, true);
    assert.ok(!JSON.stringify(read).includes('synthetic-only'));
    assert.ok(
      !JSON.stringify(
        await db.paymentMethod.findUnique({ where: { id: record.methodId } }),
      ).includes('synthetic-only'),
    );
    return { id: String(record.methodId), proof };
  }
  const first = (await checkout('first'))!;
  await post('owner', root + '/' + first.id + '/set-default');
  for (const scenario of ['failed', 'mismatch', 'absent'] as const)
    await checkout(scenario);
  assert.equal((await get('owner', root + '/my-default')).id, first.id);
  const second = (await checkout('last'))!;
  const path = root + '/' + second.id;
  await post('operator', path + '/verify', {});
  if (!process.argv.includes('--local-rollback')) {
    const choose = (id: string) =>
      api
        .post(root + '/' + id + '/set-default')
        .set('Authorization', tokens.owner)
        .send({});
    await db.$executeRawUnsafe(
      `ALTER TABLE "PaymentMethodEvent" ADD CONSTRAINT "default_failure" CHECK(kind<>'default') NOT VALID`,
    );
    try {
      await choose(second.id).expect(500);
      assert.equal((await get('owner', root + '/my-default')).id, first.id);
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "PaymentMethodEvent" DROP CONSTRAINT "default_failure"',
      );
    }
    await assert.rejects(
      db.paymentMethod.update({
        where: { id: second.id },
        data: { isDefault: true },
      }),
    );
    await assert.rejects(
      db.paymentMethod.update({
        where: { id: second.id },
        data: { userId: ids.other },
      }),
    );
    await assert.rejects(
      db.paymentMethodEvent.deleteMany({ where: { methodId: second.id } }),
    );
    const changes = await Promise.all([choose(first.id), choose(second.id)]);
    assert.ok(changes.every((r) => [200, 201, 409].includes(r.status)));
    assert.equal(
      await db.paymentMethod.count({
        where: { userId: ids.owner, isDefault: true },
      }),
      1,
    );
  }
  await post('owner', root + '/' + first.id + '/set-default');
  const key = second.proof.providerTokenId;
  const event = (eventId: string, outcome: 'used' | 'failed') => {
    g.usage.set(eventId, {
      ...g.gateway.account,
      providerTokenId: key,
      eventId,
      outcome,
    });
    return { eventId };
  };
  await post('operator', path + '/mark-as-used', event('10001', 'used'));
  const filtered = await get(
    'admin',
    root + '?lastUsedFrom=2020-01-01T00:00:00Z&isVerified=true',
  );
  assert.ok(filtered.data.some((x: { id: string }) => x.id === second.id));
  const rejected = await get('admin', root + '?isVerified=false');
  assert.ok(!rejected.data.some((x: { id: string }) => x.id === second.id));
  await post(
    'operator',
    path + '/record-failed-attempt',
    { eventId: '8999' },
    403,
  );
  for (let i = 1; i <= 3; i++) {
    const body = event(String(i), 'failed');
    for (let j = 0; j < 2; j++)
      assert.equal(
        (await post('operator', path + '/record-failed-attempt', body))
          .failedAttempts,
        i,
      );
  }
  await post('owner', path + '/activate', {}, 403);
  await post('owner', path + '/reset-failed-attempts', {}, 403);
  await post('owner', path + '/set-default', {}, 400);
  await post('platform', path + '/record-failed-attempt', {}, 403);
  const perm = await db.permission.findUniqueOrThrow({
    where: { name: 'recover:payment-methods' },
  });
  const role = await db.role.findUniqueOrThrow({
    where: { name: 'system_admin' },
  });
  const grant = { permissionId: perm.id, roleId: role.id };
  await db.rolePermission.updateMany({
    where: grant,
    data: { deletedAt: new Date() },
  });
  await post('staff', path + '/reset-failed-attempts', {}, 403);
  await db.rolePermission.updateMany({
    where: grant,
    data: { deletedAt: null },
  });
  assert.equal(
    (await post('staff', path + '/reset-failed-attempts')).failedAttempts,
    0,
  );
  assert.equal((await get('owner', path)).canBeUsed, false);
  await remove('admin', path + '/permanent', 409);
  await remove('owner', path);
  await post('owner', path + '/restore');
  assert.equal((await get('owner', path)).canBeUsed, false);
  // The signed callback cannot supply the independent customer or provider context.
  for (const [field, value] of Object.entries({
    customerId: ids.other,
    merchant: '22',
    integrationId: '43',
    environment: 'production',
    expiryYear: '2020',
  })) {
    const candidate = (await checkout('last'))!;
    const url = root + '/' + candidate.id;
    g.cards.set(candidate.proof.providerTokenId, {
      ...candidate.proof,
      [field]: value,
    });
    await post('operator', url + '/verify', {});
    const result = await get('owner', url);
    assert.equal(result.canBeUsed, false);
    assert.equal(
      result.verificationState,
      field === 'expiryYear' ? 'expired' : 'review',
    );
    await post(
      'owner',
      '/billing/transactions/wallet-topup',
      { amount: 10, paymentMethodId: candidate.id },
      404,
    );
  }
  const third = (await checkout('last'))!;
  await db.paymentMethodVerification.update({
    where: { methodId: third.id },
    data: { verifiedAt: new Date(Date.now() - 25 * 3600000) },
  });
  assert.equal((await get('owner', root + '/' + third.id)).canBeUsed, false);
  await post('operator', root + '/' + third.id + '/verify', {});
  assert.equal((await get('owner', root + '/' + third.id)).canBeUsed, true);
  g.cards.set(third.proof.providerTokenId, { ...third.proof, active: false });
  await post('operator', root + '/' + third.id + '/verify', {});
  assert.equal((await get('owner', root + '/' + third.id)).canBeUsed, false);
  const fourth = (await checkout('last'))!;
  await remove('owner', root + '/' + fourth.id);
  await post('owner', root + '/' + fourth.id + '/restore');
  assert.equal((await get('owner', root + '/' + fourth.id)).canBeUsed, false);
  await post('owner', root + '/' + fourth.id + '/set-default', {}, 400);
  assert.ok(
    await db.paymentMethodEvent.count({
      where: { methodId: fourth.id, kind: 'verified' },
    }),
  );
  const history = await db.paymentMethodEvent.findMany({
    where: { userId: ids.owner },
  });
  assert.ok(!JSON.stringify(history).includes('synthetic-only'));
  await checkout('replay');
  assert.equal((await get('owner', root + '/my-default')).id, first.id);
  console.log(
    'FIN-04 consent, EGP token callbacks, recovery, default and revocation passed',
  );
}
