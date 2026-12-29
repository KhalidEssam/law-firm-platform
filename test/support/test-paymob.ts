import type {
  CardProof,
  MethodOutcome,
  CardVault,
} from '../../src/core/domain/payments/gateway';
import { createHmac } from 'node:crypto';
import {
  PaymobGateway,
  type PaymobSandbox,
} from '../../src/infrastructure/payments/paymob.gateway';

const secret = 'synthetic-hmac-test-only';
export class TestPaymob implements PaymobSandbox {
  private readonly customers = new Map<number, string>();
  readonly cards = new Map<string, CardProof>();
  readonly usage = new Map<string, MethodOutcome>();
  offline = false;
  readonly vault: CardVault = {
    lookup: async (orderId, id) => {
      if (this.offline) throw Error('timeout');
      const p = this.cards.get(id);
      return p?.orderId === orderId ? p : null;
    },
    outcome: async (id) => this.usage.get(id) ?? null,
  };
  card(order: number, tokenId = String(9000 + order)) {
    const t = this.transaction(order);
    const obj = {
      card_subtype: 'Visa',
      created_at: t.created_at,
      email: 'test@example.invalid',
      id: tokenId,
      masked_pan: 'xxxx-xxxx-xxxx-1234',
      merchant_id: 21,
      order_id: String(order),
      token: 'synthetic-only-' + tokenId,
      expiry_year: '01',
    };
    const hmac = createHmac('sha512', secret)
      .update(
        [
          obj.card_subtype,
          obj.created_at,
          obj.email,
          obj.id,
          obj.masked_pan,
          obj.merchant_id,
          obj.order_id,
          obj.token,
        ].join(''),
      )
      .digest('hex');
    const body = { type: 'TOKEN', obj };
    const data = this.gateway.verifyToken(
      Buffer.from(JSON.stringify(body)),
      hmac,
    )!;
    if (!this.cards.has(tokenId))
      this.cards.set(tokenId, {
        ...data,
        ...this.gateway.account,
        active: true,
        customerId: this.customers.get(order) ?? '',
        expiryMonth: '11',
        expiryYear: String(new Date().getUTCFullYear() + 3),
        type: 'credit_card',
        reference: t.order.merchant_order_id,
        transactionId: String(t.id),
      });
    return { body, hmac };
  }
  orders = new Map<number, Parameters<PaymobSandbox['intention']>[0]>();
  answers = new Map<number, unknown>();
  deliveries = new Set<string>();
  failDelivery = false;
  failCheckout = false;
  readonly gateway = new PaymobGateway(this, {
    hmac: secret,
    merchant: '21',
    integrationId: '42',
    notificationUrl: 'https://example.invalid/payments/webhooks/paymob',
    billing: {
      email: 'test@example.invalid',
      first_name: 'Test',
      last_name: 'Fixture',
      phone_number: '0000000000',
    },
  });
  async intention(
    data: Parameters<PaymobSandbox['intention']>[0],
    saveCardFor?: string,
  ) {
    const id = this.orders.size + 100;
    this.orders.set(id, data);
    if (saveCardFor) this.customers.set(id, saveCardFor);
    if (this.failCheckout) throw Error('timeout');
    return { intention_order_id: id, client_secret: 'transient' };
  }
  async inquire(order: string) {
    return this.answers.get(Number(order));
  }
  async deliver(key: string) {
    if (this.failDelivery) throw Error('offline');
    this.deliveries.add(key);
  }
  transaction(order: number) {
    const data = this.orders.get(order)!;
    return {
      is_test: true,
      amount_cents: data.amount,
      created_at: '2026-12-28T10:00:00Z',
      currency: data.currency,
      error_occured: false,
      has_parent_transaction: false,
      id: order + 500,
      integration_id: 42,
      is_3d_secure: true,
      is_auth: false,
      is_capture: false,
      is_refunded: false,
      is_standalone_payment: true,
      is_voided: false,
      order: {
        id: order,
        merchant: { id: 21 },
        merchant_order_id: data.special_reference,
      },
      owner: 21,
      pending: false,
      source_data: { pan: 'xxxx', sub_type: 'Visa', type: 'card' },
      success: true,
      refunded_amount_cents: 0,
    };
  }
  callback(order: number, suffix = '', child = false) {
    const obj = this.transaction(order);
    obj.created_at += suffix;
    obj.has_parent_transaction = child;
    if (child) obj.id += 99000;
    const hmac = createHmac('sha512', secret)
      .update(
        [
          obj.amount_cents,
          obj.created_at,
          'EGPfalse' + String(child),
          obj.id,
          '42truefalsefalsefalsetruefalse',
          order,
          '21falsexxxxVisacardtrue',
        ].join(''),
      )
      .digest('hex');
    return { body: { type: 'TRANSACTION', obj }, hmac };
  }
}
