import { LitigationWorkflow } from '../../../domain/litigation-case/entities/litigation-case.entity';
import { quarantine } from '../../membership/entitlements/membership-entitlement.service';
import { type Capture, type Tx } from './refund-policy';

// Only a confirmed cumulative full refund invalidates service eligibility.
export async function reconcileSource(
  tx: Tx,
  s: Capture,
  full: boolean,
  reference: string,
) {
  const status = full ? 'refunded' : 'partially_refunded';
  const id = s.intent.sourceId;
  await tx.transactionLog.update({
    where: { id: s.ledgerId, userId: s.userId },
    data: { status },
  });
  if (s.sourceType === 'membership') {
    await tx.membershipPayment.update({ where: { id }, data: { status } });
    if (full) await quarantine(tx, s.obligationId, 'confirmed_refund');
    return;
  }
  if (!full) return;
  if (s.sourceType === 'opinion') {
    await tx.opinionSettlement.update({
      where: { reference: s.id },
      data: { reversedAt: new Date() },
    });
    await tx.legalOpinionRequest.update({
      where: {
        id,
        subscriberId: s.userId,
        OR: [{ paymentReference: null }, { paymentReference: s.id }],
      },
      data: { paymentStatus: 'refunded', paymentReference: s.id },
    });
  }
  if (s.sourceType === 'litigation') {
    const current = await tx.litigationCase.findUniqueOrThrow({
      where: { id },
    });
    const proof = await tx.litigationSettlement.findUniqueOrThrow({
      where: { caseId: id },
    });
    if (current.paymentStatus === 'pending')
      new LitigationWorkflow(current, proof).markPaid(s.id);
    const updated = await tx.litigationSettlement.update({
      where: { caseId: id },
      data: {
        refundReference: reference,
        refundAmount: proof.amount,
        refundedAt: new Date(),
      },
    });
    new LitigationWorkflow(current, updated).refund(reference);
    await tx.litigationCase.update({
      where: { id },
      data: {
        paymentReference: s.id,
        paymentStatus: 'refunded',
        refundReference: reference,
        status: current.status,
      },
    });
  }
  // ServiceRequest has no standalone payment flag. Preserve work history.
}
