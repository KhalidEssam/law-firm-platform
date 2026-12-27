import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type {
  BillingSource,
  BillingTransaction,
  Matter,
} from '../../../domain/billing/ports/billing.uow';
import type { DisputeRelatedEntity } from '../../../domain/billing/entities/dispute.entity';

export async function requireSource(
  tx: BillingTransaction,
  kind: BillingSource,
  id: string,
  ownerId?: string,
) {
  if (!id?.trim() || !(await tx.lockSource(kind, id, ownerId)))
    throw new NotFoundException();
}

const sources: Record<keyof DisputeRelatedEntity, Matter> = {
  consultationId: 'consultation',
  legalOpinionId: 'legal_opinion',
  serviceRequestId: 'service_request',
  litigationCaseId: 'litigation_case',
};

export async function requireMatter(
  tx: BillingTransaction,
  source: DisputeRelatedEntity,
  userId: string,
  creating = false,
) {
  const keys = (Object.keys(sources) as (keyof DisputeRelatedEntity)[]).filter(
    (k) => source[k] != null,
  );
  if (keys.length !== 1 || !source[keys[0]]?.trim()) {
    if (creating)
      throw new BadRequestException('Exactly one related entity is required');
    throw new NotFoundException();
  }
  const kind = sources[keys[0]];
  const id = source[keys[0]]!;
  await requireSource(tx, kind, id, userId);
  return { kind, id };
}

// The two ledgers have no unique shared purchase key. A matching payer alone
// cannot establish that two records describe the same purchase.
export async function requireRefundSource(
  tx: BillingTransaction,
  source: { transactionLogId?: string; paymentId?: string },
  userId: string,
  creating = false,
) {
  const { transactionLogId, paymentId } = source;
  const id = transactionLogId ?? paymentId;
  if (!id?.trim() || (transactionLogId != null && paymentId != null)) {
    if (creating)
      throw new BadRequestException(
        'Exactly one payment or transaction is required',
      );
    throw new ConflictException('Refund requires source review');
  }
  const status = await tx.lockPayment(
    transactionLogId != null ? 'transaction' : 'payment',
    id,
    userId,
  );
  if (!status) throw new NotFoundException();
  if (status !== 'paid' && status !== 'partially_refunded')
    throw new ConflictException('Payment is not refundable');
  return id;
}
