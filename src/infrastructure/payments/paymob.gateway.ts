import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  type Gateway,
  type CardVault,
  type Evidence,
} from '../../core/domain/payments/gateway';

// An authenticated test transport must query Paymob independently of the callback.
// No production credentials, HTTP transport or provider registration in this build.
export interface PaymobSandbox {
  vault?: CardVault;
  intention(
    data: {
      amount: number;
      currency: 'EGP';
      payment_methods: number[];
      special_reference: string;
      notification_url: string;
      billing_data: {
        first_name: string;
        last_name: string;
        email: string;
        phone_number: string;
      };
    },
    saveCardFor?: string,
  ): Promise<unknown>;
  inquire(orderId: string, transactionId?: string): Promise<unknown>;
}
type Fields = Record<string, unknown>;
function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid Paymob data');
  return value as Fields;
}
function id(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    return String(value);
  if (typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value)) return value;
  throw Error('Invalid Paymob id');
}
function flag(value: unknown) {
  if (typeof value !== 'boolean') throw Error('Invalid Paymob flag');
  return value;
}
function str(value: unknown) {
  if (typeof value !== 'string' || !value.trim())
    throw Error('Invalid Paymob string');
  return value;
}
function amount(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw Error('Invalid Paymob amount');
  return BigInt(value);
}
function status(t: Fields, paid: bigint): Evidence['state'] {
  if (flag(t.is_voided) || t.is_void === true) return 'reversed';
  if (t.is_refund === true) return 'reconciliation_required';
  if (
    flag(t.is_refunded) ||
    (t.refunded_amount_cents !== undefined && t.refunded_amount_cents !== 0)
  ) {
    const refunded = amount(t.refunded_amount_cents);
    return refunded === paid
      ? 'refunded'
      : refunded < paid
        ? 'partially_refunded'
        : 'reconciliation_required';
  }
  if (flag(t.pending)) return 'pending';
  if (flag(t.error_occured) || !flag(t.success)) return 'failed';
  if (flag(t.is_auth)) return 'authorized';
  if (flag(t.is_capture) || flag(t.is_standalone_payment)) return 'captured';
  return 'reconciliation_required';
}
export class PaymobGateway implements Gateway {
  readonly account;
  constructor(
    private readonly transport: PaymobSandbox,
    private readonly config: {
      merchant: string;
      integrationId: string;
      hmac: string;
      notificationUrl: string;
      billing: Parameters<PaymobSandbox['intention']>[0]['billing_data'];
    },
  ) {
    if (
      !config.hmac.trim() ||
      !Number.isSafeInteger(Number(config.integrationId)) ||
      new URL(config.notificationUrl).protocol !== 'https:'
    )
      throw Error('Invalid sandbox settings');
    this.account = {
      provider: 'paymob',
      environment: 'test' as const,
      merchant: id(config.merchant),
      integrationId: id(config.integrationId),
    };
  }
  async createCheckout(input: Parameters<Gateway['createCheckout']>[0]) {
    if (
      input.currency !== 'EGP' ||
      input.amountMinor <= 0n ||
      input.amountMinor > BigInt(Number.MAX_SAFE_INTEGER)
    )
      throw Error('Invalid EGP amount');
    const result = fields(
      await this.transport.intention(
        {
          amount: Number(input.amountMinor),
          currency: 'EGP',
          payment_methods: [Number(this.account.integrationId)],
          special_reference: input.reference,
          notification_url: this.config.notificationUrl,
          billing_data: this.config.billing,
        },
        input.saveCardFor,
      ),
    );
    return {
      orderId: id(result.intention_order_id),
      clientSecret: str(result.client_secret),
    };
  }
  get vault() {
    return this.transport.vault;
  }
  verifyToken(raw: Buffer, signature: string) {
    if (
      !raw.length ||
      raw.length > 65536 ||
      typeof signature !== 'string' ||
      !/^[a-f0-9]{128}$/i.test(signature)
    )
      throw Error('Invalid callback');
    const body = fields(JSON.parse(raw.toString('utf8')));
    if (body.type !== 'TOKEN') return null;
    const t = fields(body.obj);
    const orderId = id(t.order_id),
      providerTokenId = id(t.id),
      merchant = id(t.merchant_id),
      pan = str(t.masked_pan),
      token = str(t.token);
    const canonical = [
      str(t.card_subtype),
      str(t.created_at),
      str(t.email),
      providerTokenId,
      pan,
      merchant,
      orderId,
      token,
    ].join('');
    const mac = createHmac('sha512', this.config.hmac)
      .update(canonical)
      .digest();
    if (
      !timingSafeEqual(mac, Buffer.from(signature, 'hex')) ||
      merchant !== this.account.merchant ||
      !/^([xX* -]+)\d{4}$/.test(pan)
    )
      throw Error('Invalid card notice');
    // The test vault retains the credential. Persist only non-chargeable identifiers.
    return {
      orderId,
      providerTokenId,
      lastFour: pan.slice(-4),
      fingerprint: createHmac('sha256', this.config.hmac)
        .update('card:' + token)
        .digest('hex'),
      eventKey: createHash('sha256').update(mac).digest('hex'),
    };
  }
  verifyWebhook(raw: Buffer, signature: string) {
    if (
      !raw?.length ||
      raw.length > 65536 ||
      typeof signature !== 'string' ||
      !/^[a-f0-9]{128}$/i.test(signature)
    )
      throw Error('Invalid callback');
    const body = fields(JSON.parse(raw.toString('utf8')));
    if (body.type !== 'TRANSACTION') throw Error('Invalid callback');
    const t = fields(body.obj),
      orderId = id(fields(t.order).id),
      transactionId = id(t.id),
      source = fields(t.source_data);
    const canonical = [
      amount(t.amount_cents),
      str(t.created_at),
      str(t.currency),
      flag(t.error_occured),
      flag(t.has_parent_transaction),
      transactionId,
      id(t.integration_id),
      flag(t.is_3d_secure),
      flag(t.is_auth),
      flag(t.is_capture),
      flag(t.is_refunded),
      flag(t.is_standalone_payment),
      flag(t.is_voided),
      orderId,
      id(t.owner),
      flag(t.pending),
      str(source.pan),
      str(source.sub_type),
      str(source.type),
      flag(t.success),
    ].join('');
    const mac = createHmac('sha512', this.config.hmac)
      .update(canonical)
      .digest();
    if (
      !timingSafeEqual(mac, Buffer.from(signature, 'hex')) ||
      id(t.integration_id) !== this.account.integrationId
    )
      throw Error('Invalid callback');
    return {
      orderId,
      transactionId,
      ...(t.has_parent_transaction === true ? { child: true } : {}),
      eventId: createHash('sha256').update(mac).digest('hex'),
    };
  }
  async retrievePayment(
    orderId: string,
    transactionId?: string,
  ): Promise<Evidence | null> {
    const result = await this.transport.inquire(
      id(orderId),
      transactionId && id(transactionId),
    );
    if (!result) return null;
    const t = fields(result),
      order = fields(t.order),
      amountMinor = amount(t.amount_cents);
    if (t.is_live === true || t.live === true || t.is_test !== true)
      throw Error('Live response refused');
    return {
      ...this.account,
      merchant: id(fields(order.merchant).id),
      integrationId: id(t.integration_id),
      reference: str(order.merchant_order_id),
      orderId: id(order.id),
      transactionId: id(t.id),
      amountMinor,
      currency: str(t.currency),
      state: status(t, amountMinor),
      ...(t.refunded_amount_cents
        ? { refundedMinor: amount(t.refunded_amount_cents) }
        : {}),
    };
  }
}
