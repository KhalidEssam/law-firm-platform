import type { Evidence, Gateway } from '../../src/core/domain/payments/gateway';
import { randomUUID, randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type {
  Instruction,
  Outcome,
  RefundGateway,
} from '../../src/core/application/billing/refunds/refund-policy';

// Entirely local Paymob sandbox. Submission and inquiry are deliberately separate.
export class TestRefunds implements RefundGateway {
  readonly account = {
    provider: 'paymob',
    environment: 'test' as const,
    merchant: '21',
    integrationId: '42',
  };
  readonly totals = new Map<string, bigint>();
  readonly answers = new Map<string, Outcome>();
  readonly calls: string[] = [];
  timeout = false;
  failure = false;
  readonly captures = new Map<string, Evidence>();
  constructor(private readonly gateway?: Gateway) {}
  async parent(order: string, transaction: string): Promise<Evidence | null> {
    const proof =
      this.captures.get(transaction) ??
      (await this.gateway?.retrievePayment(order, transaction));
    if (!proof) return null;
    const refundedMinor = this.totals.get(transaction) ?? 0n;
    if (!refundedMinor || proof.state !== 'captured') return proof;
    return {
      ...proof,
      refundedMinor,
      state:
        refundedMinor === proof.amountMinor ? 'refunded' : 'partially_refunded',
    };
  }
  async submit(input: Instruction) {
    this.calls.push(input.requestId);
    if (this.answers.has(input.requestId)) throw Error('duplicate submission');
    const totalMinor =
      (this.totals.get(input.parent) ?? 0n) +
      (this.failure ? 0n : input.amountMinor);
    this.totals.set(input.parent, totalMinor);
    this.answers.set(input.requestId, {
      ...input,
      refundId: String(95000 + this.calls.length),
      state: this.failure ? 'failed' : 'confirmed',
      totalMinor,
    });
    if (this.timeout) throw Error('lost response');
  }
  async inquire(input: Instruction) {
    return this.timeout ? null : (this.answers.get(input.requestId) ?? null);
  }
}

export async function fixtureSettlement(
  db: Prisma.TransactionClient,
  refunds: TestRefunds,
  ledgerId: string,
  paymentId?: string,
) {
  const ledger = await db.transactionLog.findUniqueOrThrow({
    where: { id: ledgerId },
  });
  const sourceId = paymentId ?? ledger.reference!;
  const userId = ledger.userId;
  const amountMinor = BigInt(ledger.amount * 100);
  const sourceType = paymentId ? 'membership' : 'service';
  const transactionId = String(randomInt(1000000, 1000000000));
  let obligationId = sourceId;
  if (paymentId) {
    const p = await db.membershipPayment.update({
      where: { id: paymentId },
      data: {
        provider: 'paymob',
        providerTxnId: transactionId,
        currency: 'EGP',
      },
    });
    obligationId = p.invoiceId;
    await db.membershipInvoice.update({
      where: { id: obligationId },
      data: { currency: 'EGP' },
    });
  }
  const terms = {
    userId,
    sourceType,
    obligationId,
    currency: 'EGP',
    amountMinor,
  } as const;
  const intent = await db.paymentIntent.create({
    data: { ...terms, sourceId, sourceRevision: 'test', state: 'settled' },
  });
  const account = { provider: 'paymob', environment: 'test', merchant: '21' };
  const a = await db.paymentAttempt.create({
    data: {
      ...account,
      userId,
      intentId: intent.id,
      requestKey: randomUUID(),
      orderId: transactionId,
      integrationId: '42',
      state: 'settled',
    },
  });
  const s = await db.paymentSettlement.create({
    data: {
      ...terms,
      ...account,
      intentId: intent.id,
      attemptId: a.id,
      transactionId,
      ledgerId,
      verifiedAt: new Date(),
    },
  });
  await db.transactionLog.update({
    where: { id: ledgerId },
    data: {
      currency: 'EGP',
      metadata: { settlementId: s.id, sourceType, environment: 'test' },
    },
  });
  refunds.captures.set(transactionId, {
    ...refunds.account,
    reference: a.id,
    orderId: transactionId,
    transactionId,
    amountMinor,
    currency: 'EGP',
    state: 'captured',
  });
  return s;
}
