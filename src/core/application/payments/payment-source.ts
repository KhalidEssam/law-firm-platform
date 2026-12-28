import {
  LitigationWorkflow,
  InvalidCaseTransition,
} from '../../domain/litigation-case/entities/litigation-case.entity';
import { Prisma, type PaymentSource, type PaymentIntent } from '@prisma/client';
import { minor } from '../../domain/payments/gateway';

type Tx = Prisma.TransactionClient;
export async function snapshot(
  tx: Tx,
  userId: string,
  sourceType: PaymentSource,
  sourceId: string,
) {
  const active = await tx.user.findFirst({
    where: { id: userId, profileStatus: 'active', deletedAt: null },
    select: { id: true },
  });
  if (!active) return null;
  const where = { id: sourceId, subscriberId: userId, deletedAt: null };
  const build = (
    amount: number | null,
    currency: string | null,
    revision: unknown[],
    obligationId = sourceId,
    providerId?: string,
    quoteVersion?: number,
  ) => {
    if (currency !== 'EGP' || amount === null) return null;
    const amountMinor = minor(amount, currency);
    if (!amountMinor) return null;
    return {
      amountMinor,
      currency: 'EGP' as const,
      obligationId,
      sourceRevision: JSON.stringify(revision),
      providerId,
      quoteVersion,
    };
  };
  switch (sourceType) {
    case 'membership': {
      const p = await tx.membershipPayment.findFirst({
        where: {
          id: sourceId,
          status: 'pending',
          provider: 'paymob',
          providerTxnId: null,
          invoice: {
            membership: { userId },
            status: { in: ['unpaid', 'overdue'] },
            payments: {
              none: {
                status: { in: ['paid', 'refunded', 'partially_refunded'] },
              },
            },
          },
        },
        include: { invoice: true },
      });
      if (
        !p ||
        p.amount !== p.invoice.amount ||
        p.currency !== p.invoice.currency
      )
        return null;
      const purchase = await tx.membershipPurchase.findUnique({
        where: { invoiceId: p.invoiceId },
      });
      if (
        purchase &&
        (purchase.state !== 'pending' ||
          purchase.expiresAt <= new Date() ||
          purchase.paymentId !== p.id ||
          purchase.userId !== userId ||
          purchase.membershipId !== p.invoice.membershipId ||
          purchase.amountMinor !== minor(p.amount, p.currency) ||
          purchase.currency !== p.currency)
      )
        return null;
      return build(
        p.amount,
        p.currency,
        [p.updatedAt, p.invoice.updatedAt, p.invoice.membershipId],
        p.invoiceId,
      );
    }
    case 'opinion': {
      const o = await tx.legalOpinionRequest.findFirst({
        where: {
          ...where,
          paymentStatus: 'pending',
          paymentReference: null,
          settlement: null,
          workflowStatus: {
            in: [
              'submitted',
              'under_review',
              'assigned',
              'research_phase',
              'drafting',
              'internal_review',
              'revision_requested',
              'revising',
            ],
          },
          status: { notIn: ['cancelled', 'closed', 'completed', 'disputed'] },
        },
      });
      if (!o || (o.quoteValidUntil && o.quoteValidUntil <= new Date()))
        return null;
      return build(o.quoteAmount, o.quoteCurrency, [
        o.updatedAt,
        o.assignedProviderId,
        o.workflowStatus,
      ]);
    }
    case 'litigation': {
      const l = await tx.litigationCase.findFirst({
        where: {
          ...where,
          status: 'quote_accepted',
          paymentStatus: 'pending',
          quoteAcceptedBy: userId,
          paymentReference: null,
          refundReference: null,
          settlement: null,
          quoteInvalidatedAt: null,
          quoteVersion: { gt: 0 },
        },
      });
      if (
        !l?.assignedProviderId ||
        !l.quoteValidUntil ||
        l.quoteValidUntil <= new Date()
      )
        return null;
      try {
        new LitigationWorkflow(l, null);
      } catch (error) {
        if (error instanceof InvalidCaseTransition) return null;
        throw error;
      }
      return build(
        l.quoteAmount,
        l.quoteCurrency,
        [l.updatedAt, l.assignedProviderId, l.quoteVersion, l.quoteAcceptedAt],
        sourceId,
        l.assignedProviderId,
        l.quoteVersion,
      );
    }
    case 'service': {
      const s = await tx.serviceRequest.findFirst({
        where: { ...where, status: 'quote_accepted' },
        include: { quote: true },
      });
      if (
        !s?.quote?.acceptedAt ||
        s.quote.status !== 'accepted' ||
        s.quote.providerId === userId ||
        s.quote.acceptedAt > new Date() ||
        s.quote.providerId !== s.assignedProviderId ||
        s.quote.validUntil <= new Date()
      )
        return null;
      return build(s.quote.amount, s.quote.currency, [
        s.updatedAt,
        s.quote.id,
        s.quote.updatedAt,
        s.quote.providerId,
      ]);
    }
  }
}
export async function postSource(
  tx: Tx,
  intent: PaymentIntent,
  source: NonNullable<Awaited<ReturnType<typeof snapshot>>>,
  transactionId: string,
  reference: string,
  verifiedAt: Date,
) {
  const { sourceType, sourceId, obligationId, userId, currency, amountMinor } =
    intent;
  const proof = {
    subscriberId: userId,
    amount: new Prisma.Decimal(amountMinor.toString()).div(100),
    currency,
    verifiedAt,
  };
  switch (sourceType) {
    case 'membership':
      await tx.membershipInvoice.update({
        where: { id: obligationId, status: { in: ['unpaid', 'overdue'] } },
        data: { status: 'paid' },
      });
      await tx.membershipPayment.update({
        where: { id: sourceId, status: 'pending', providerTxnId: null },
        data: { status: 'paid', providerTxnId: transactionId },
      });
      await tx.membershipPurchase.updateMany({
        where: {
          invoiceId: obligationId,
          paymentId: sourceId,
          state: 'pending',
        },
        data: { state: 'confirmed', nextCheck: verifiedAt, attempts: 0 },
      });
      break;
    case 'opinion':
      await tx.opinionSettlement.create({
        data: { ...proof, opinionId: sourceId, reference },
      });
      break;
    case 'litigation':
      await tx.litigationSettlement.create({
        data: {
          ...proof,
          caseId: sourceId,
          paymentReference: reference,
          providerId: source.providerId!,
          quoteVersion: source.quoteVersion!,
        },
      });
      break;
    case 'service':
      // Settlement and ledger are the receipt. Fulfilment remains a separate decision.
      break;
  }
  return tx.transactionLog.create({
    data: {
      userId,
      type: sourceType === 'membership' ? 'subscription' : 'service_payment',
      amount: proof.amount.toNumber(),
      currency,
      status: 'paid',
      reference: sourceId,
      metadata: { sourceType, settlementId: reference, environment: 'test' },
    },
  });
}
