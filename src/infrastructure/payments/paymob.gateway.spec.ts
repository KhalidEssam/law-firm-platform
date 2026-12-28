import { Test } from '@nestjs/testing';
import { PaymentsModule } from '../modules/payments.module';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentService } from '../../core/application/payments/payment.service';
import { PaymentWorker } from '../../core/application/payments/payment.worker';
import { ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TestPaymob } from '../../../test/support/test-paymob';
import { enabled } from '../../core/application/payments/payment.service';
import { matches } from '../../core/application/payments/settlement';
import { minor } from '../../core/domain/payments/gateway';
import type { PaymentAttempt } from '@prisma/client';

describe('FIN-01', () => {
  it('handles piasters exactly without rounding legacy amounts', () => {
    expect(minor(0.01, 'EGP')).toBe(1n);
    expect(minor(100.05, 'EGP')).toBe(10005n);
    expect(minor(1, 'JPY')).toBeNull();
    for (const bad of [0, -1, 1.005, 0.1 + 0.2, NaN, Infinity, 1e15])
      expect(minor(bad, 'EGP')).toBeNull();
  });
  it('fails closed without an explicit test binding and in production', () => {
    const env = process.env.NODE_ENV;
    try {
      expect(enabled(null)).toBe(false);
      process.env.NODE_ENV = 'production';
      expect(enabled(new TestPaymob().gateway)).toBe(false);
    } finally {
      process.env.NODE_ENV = env;
    }
  });
  it('ships with no checkout, callback or scheduled writes even under NODE_ENV=test', async () => {
    const module = await Test.createTestingModule({ imports: [PaymentsModule] })
      .useMocker((token) => (token === PrismaService ? {} : undefined))
      .compile();
    try {
      const service = module.get(PaymentService);
      const actor = {
        userId: randomUUID(),
        roles: ['user'],
        permissions: [],
        status: 'active' as const,
      };
      await expect(
        service.create(actor, 'membership', randomUUID(), randomUUID()),
      ).rejects.toThrow(ServiceUnavailableException);
      await expect(service.receive(Buffer.from('{}'), 'bad')).rejects.toThrow(
        ServiceUnavailableException,
      );
      await expect(module.get(PaymentWorker).run()).resolves.toBeUndefined();
    } finally {
      await module.close();
    }
  });
  async function setup() {
    const test = new TestPaymob();
    await test.gateway.createCheckout({
      reference: 'attempt',
      amountMinor: 1001n,
      currency: 'EGP',
    });
    return test;
  }
  it('binds the server reference, merchant integration and amount to checkout', async () => {
    const test = await setup();
    expect(test.orders.get(100)).toMatchObject({
      payment_methods: [42],
      special_reference: 'attempt',
      amount: 1001,
      currency: 'EGP',
    });
    await expect(
      test.gateway.createCheckout({
        reference: 'new',
        amountMinor: 1001n,
        currency: 'SAR',
      }),
    ).rejects.toThrow();
  });
  it('checks signed fields and refuses malformed callbacks', async () => {
    const test = await setup();
    const { body, hmac } = test.callback(100);
    const raw = Buffer.from(JSON.stringify(body));
    const verify = (data: Buffer, mac = hmac) =>
      test.gateway.verifyWebhook(data, mac);
    expect(verify(raw)).toMatchObject({ orderId: '100', transactionId: '600' });
    for (const mac of ['', 'bad', '0'.repeat(128)])
      expect(() => verify(raw, mac)).toThrow();
    for (const patch of [
      { id: 8 },
      { currency: 'SAR' },
      { order: { id: 9 } },
      { success: false },
      { amount_cents: 100.1 },
      { source_data: null },
    ]) {
      expect(() =>
        verify(
          Buffer.from(
            JSON.stringify({ ...body, obj: { ...body.obj, ...patch } }),
          ),
        ),
      ).toThrow();
    }
  });
  it('requires every independent account and checkout identifier', async () => {
    const test = await setup();
    test.answers.set(100, test.transaction(100));
    const e = (await test.gateway.retrievePayment('100'))!;
    const a = {
      ...test.gateway.account,
      orderId: '100',
      id: 'attempt',
    } as PaymentAttempt;
    expect(matches(a, e, '600')).toBe(true);
    for (const key of [
      'provider',
      'environment',
      'merchant',
      'integrationId',
      'reference',
      'orderId',
      'transactionId',
    ]) {
      expect(matches(a, { ...e, [key]: 'wrong' }, '600')).toBe(false);
    }
  });
  it.each([
    [{ pending: true }, 'pending'],
    [{ success: false }, 'failed'],
    [{ is_auth: true }, 'authorized'],
    [{ is_capture: true, is_standalone_payment: false }, 'captured'],
    [{ is_voided: true }, 'reversed'],
    [{ is_refunded: true, refunded_amount_cents: 1001 }, 'refunded'],
    [{ refunded_amount_cents: 11 }, 'partially_refunded'],
    [{ is_standalone_payment: false }, 'reconciliation_required'],
  ] as const)('checks inquiry state %j', async (patch, state) => {
    const test = await setup();
    test.answers.set(100, { ...test.transaction(100), ...patch });
    expect((await test.gateway.retrievePayment('100'))?.state).toBe(state);
  });
  it('rejects invalid evidence', async () => {
    const test = await setup();
    for (const patch of [
      { is_live: true },
      { is_test: undefined },
      { order: {} },
      { amount_cents: 0 },
      { success: 'true' },
      { id: 1e20 },
    ]) {
      test.answers.set(100, { ...test.transaction(100), ...patch });
      await expect(test.gateway.retrievePayment('100')).rejects.toThrow();
    }
  });
});
