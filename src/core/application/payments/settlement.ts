import { quarantine } from '../membership/entitlements/membership-entitlement.service';
import { randomUUID } from 'node:crypto';
import type { PaymentAttempt, Prisma, SettlementState } from '@prisma/client';
import type { Evidence } from '../../domain/payments/gateway';
import { postSource, snapshot } from './payment-source';

export function matches(
  a: PaymentAttempt,
  e: Evidence,
  transactionId?: string,
) {
  return (
    a.provider === e.provider &&
    a.environment === e.environment &&
    a.merchant === e.merchant &&
    a.integrationId === e.integrationId &&
    a.orderId === e.orderId &&
    a.id === e.reference &&
    !!e.transactionId &&
    (!transactionId || transactionId === e.transactionId)
  );
}
export async function applyEvidence(
  tx: Prisma.TransactionClient,
  id: string,
  e: Evidence | null,
  transactionId?: string,
  exhausted = false,
) {
  await tx.$queryRaw`SELECT id FROM "PaymentAttempt" WHERE id=${id} FOR UPDATE`;
  const a = await tx.paymentAttempt.findUniqueOrThrow({
    where: { id },
    include: { intent: true, settlement: true },
  });
  const i = a.intent;
  const set = async (
    state: SettlementState,
    reason: string,
    nextCheck: Date | null = null,
  ) => {
    await tx.paymentAttempt.update({
      where: { id },
      data: { state, nextCheck, ...(state === 'settled' ? { checks: 0 } : {}) },
    });
    await tx.paymentIntent.update({ where: { id: i.id }, data: { state } });
    await tx.auditLog.create({
      data: {
        action: 'payment.' + state,
        userId: i.userId,
        entityId: i.id,
        details: {
          attemptId: id,
          reason,
          from: a.state,
          environment: a.environment,
        },
      },
    });
    return state;
  };
  const review = async (reason: string) => {
    if (i.sourceType === 'membership')
      await quarantine(tx, i.obligationId, reason);
    // Suspend further use of evidence during review. Never credit a refund here.
    if (a.settlement) {
      const reversedAt = new Date();
      await tx.opinionSettlement.updateMany({
        where: { reference: a.settlement.id, reversedAt: null },
        data: { reversedAt },
      });
      await tx.litigationSettlement.updateMany({
        where: { paymentReference: a.settlement.id, reversedAt: null },
        data: { reversedAt },
      });
    }
    await tx.paymentReconciliation.create({ data: { attemptId: id, reason } });
    return set('reconciliation_required', reason);
  };
  if (a.state === 'reconciliation_required') return a.state;
  if (!e && a.settlement) {
    await tx.paymentReconciliation.create({
      data: { attemptId: id, reason: 'inquiry_unavailable' },
    });
    return set('reconciliation_required', 'inquiry_unavailable');
  }
  if (!e) return review('inquiry_unavailable');
  if (
    !matches(a, e, transactionId) ||
    i.amountMinor !== e.amountMinor ||
    i.currency !== e.currency ||
    a.userId !== i.userId
  )
    return review('evidence_mismatch');
  if (a.settlement && a.settlement.transactionId !== e.transactionId)
    return review('multiple_transactions');
  if (
    a.settlement &&
    (e.state === 'partially_refunded' || e.state === 'refunded')
  ) {
    const rows = await tx.refund.findMany({
      where: {
        settlementId: a.settlement.id,
        stage: { in: ['confirmed', 'verifying', 'review'] },
      },
    });
    const confirmed = rows.reduce(
      (sum, r) => (r.stage === 'confirmed' ? sum + r.amountMinor! : sum),
      0n,
    );
    if (confirmed > 0n && confirmed === e.refundedMinor) return a.state;
    if (rows.some((r) => r.stage !== 'confirmed')) return a.state;
    await tx.paymentReconciliation.create({
      data: { attemptId: id, reason: 'unmatched_refund' },
    });
    if (e.state === 'partially_refunded')
      return set('reconciliation_required', 'unmatched_refund');
  }
  if (
    [
      'reversed',
      'refunded',
      'partially_refunded',
      'reconciliation_required',
    ].includes(e.state)
  ) {
    return review(e.state);
  }
  if (a.settlement)
    return e.state === 'captured' ||
      e.state === 'pending' ||
      e.state === 'authorized'
      ? a.state
      : review('conflicting_status');
  if (['failed', 'expired', 'cancelled'].includes(a.state))
    return e.state === 'captured' ? review('late_capture') : a.state;
  if (e.state === 'pending' || e.state === 'authorized') {
    if (exhausted) return review('inquiry_exhausted');
    const next = new Date(
      Date.now() + Math.min(3600000, 60000 * 2 ** a.checks),
    );
    return set(
      a.state === 'authorized' ? 'authorized' : e.state,
      'awaiting_capture',
      next,
    );
  }
  if (e.state !== 'captured') return set(e.state, 'provider_status');
  const source = await snapshot(tx, i.userId, i.sourceType, i.sourceId);
  if (
    !source ||
    source.amountMinor !== i.amountMinor ||
    source.currency !== i.currency ||
    source.obligationId !== i.obligationId ||
    source.sourceRevision !== i.sourceRevision
  )
    return review('source_changed');
  const { provider, environment, merchant } = a;
  if (
    (await tx.paymentSettlement.findFirst({
      where: {
        OR: [
          { provider, environment, merchant, transactionId: e.transactionId },
          { sourceType: i.sourceType, obligationId: i.obligationId },
        ],
      },
    })) ||
    (await tx.membershipPayment.findFirst({
      where: { provider, providerTxnId: e.transactionId },
    })) ||
    (await tx.transactionLog.findFirst({
      where: { reference: i.sourceId, status: 'paid' },
    }))
  )
    return review('existing_reference');
  const verifiedAt = new Date(),
    reference = randomUUID();
  const ledger = await postSource(
    tx,
    i,
    source,
    e.transactionId,
    reference,
    verifiedAt,
  );
  await tx.paymentSettlement.create({
    data: {
      id: reference,
      attemptId: id,
      intentId: i.id,
      sourceType: i.sourceType,
      obligationId: i.obligationId,
      provider,
      environment,
      merchant,
      transactionId: e.transactionId,
      amountMinor: i.amountMinor,
      currency: i.currency,
      userId: i.userId,
      ledgerId: ledger.id,
      verifiedAt,
      outbox: { create: { kind: 'payment.settled' } },
    },
  });
  return set('settled', 'verified_capture', new Date(Date.now() + 3600000));
}
