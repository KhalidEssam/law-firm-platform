import { Prisma, type SettlementState } from '@prisma/client';
export const GATEWAY = Symbol('payment gateway');
export const DISPATCH = Symbol('settlement outbox');
export interface Account {
  provider: string;
  environment: 'test';
  merchant: string;
  integrationId: string;
}
export interface Notice {
  child?: boolean;
  orderId: string;
  transactionId: string;
  eventId: string;
}
export interface Evidence extends Account {
  refundedMinor?: bigint;
  orderId: string;
  transactionId: string;
  reference: string;
  amountMinor: bigint;
  currency: string;
  state: Extract<
    SettlementState,
    | 'pending'
    | 'authorized'
    | 'captured'
    | 'failed'
    | 'cancelled'
    | 'expired'
    | 'reversed'
    | 'partially_refunded'
    | 'refunded'
    | 'reconciliation_required'
  >;
}
export interface Gateway {
  readonly account: Account;
  readonly vault?: CardVault;
  verifyToken?(raw: Buffer, signature: string): CardNotice | null;
  createCheckout(input: {
    saveCardFor?: string;
    reference: string;
    amountMinor: bigint;
    currency: string;
  }): Promise<{ orderId: string; clientSecret: string }>;
  verifyWebhook(raw: Buffer, signature: string): Notice;
  retrievePayment(
    orderId: string,
    transactionId?: string,
  ): Promise<Evidence | null>;
}
export interface Dispatcher {
  deliver(idempotencyKey: string, settlementId: string): Promise<void>;
}

// Refuse to round historical floats or lose precision when projecting back to the legacy ledger.
export function minor(amount: number, currency: string): bigint | null {
  if (
    !['EGP', 'SAR', 'USD', 'EUR'].includes(currency) ||
    !Number.isFinite(amount) ||
    amount <= 0
  )
    return null;
  const scaled = new Prisma.Decimal(amount.toString()).mul(100);
  if (
    !scaled.isInteger() ||
    scaled.gt(Number.MAX_SAFE_INTEGER) ||
    scaled.toNumber() / 100 !== amount
  )
    return null;
  return BigInt(scaled.toFixed(0));
}

export interface CardNotice {
  orderId: string;
  providerTokenId: string;
  lastFour: string;
  fingerprint: string;
  eventKey: string;
}
export interface CardProof extends CardNotice, Account {
  customerId: string;
  reference: string;
  transactionId: string;
  type: 'credit_card' | 'debit_card';
  expiryMonth: string;
  expiryYear: string;
  active: boolean;
}
export interface MethodOutcome extends Account {
  providerTokenId: string;
  eventId: string;
  outcome: 'used' | 'failed';
}
export interface CardVault {
  lookup(orderId: string, providerTokenId: string): Promise<CardProof | null>;
  outcome(eventId: string): Promise<MethodOutcome | null>;
}
