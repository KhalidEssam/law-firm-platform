import { Role } from '../../../../authorization/catalog';
import { formatUnits } from '../../../domain/payments/amount';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type {
  Prisma,
  Refund,
  PaymentSettlement,
  PaymentAttempt,
  PaymentIntent,
} from '@prisma/client';
import type { Account, Evidence } from '../../../domain/payments/gateway';

export type Tx = Prisma.TransactionClient;
export type Capture = PaymentSettlement & {
  attempt: PaymentAttempt;
  intent: PaymentIntent;
};
export const REFUND_GATEWAY = Symbol('test refund gateway');
export interface Instruction extends Account {
  requestId: string;
  parent: string;
  orderId: string;
  currency: string;
  amountMinor: bigint;
}
export interface Outcome extends Instruction {
  refundId: string;
  state: 'pending' | 'confirmed' | 'failed';
  totalMinor: bigint;
}
export interface RefundGateway {
  account: Account;

  submit(input: Instruction): Promise<void>;
  inquire(input: Instruction): Promise<Outcome | null>;
  parent(order: string, transaction: string): Promise<Evidence | null>;
}
export function accountMatches(
  s: Capture,
  g: RefundGateway | null,
): g is RefundGateway {
  return (
    process.env.NODE_ENV === 'test' &&
    !!g &&
    g.account.environment === 'test' &&
    g.account.provider === 'paymob' &&
    s.provider === g.account.provider &&
    s.environment === g.account.environment &&
    s.merchant === g.account.merchant &&
    s.attempt.integrationId === g.account.integrationId
  );
}
export const conflict = () =>
  new ConflictException('Refund requires reconciliation');
export async function staffGrant(tx: Tx, userId: string, permission: string) {
  const role = await tx.userRole.findFirst({
    where: {
      userId,
      deletedAt: null,
      user: { deletedAt: null, profileStatus: 'active' },
      role: {
        name: { in: ['platform', Role.SYSTEM_ADMIN] },
        deletedAt: null,
        permissions: {
          some: {
            deletedAt: null,
            permission: { name: permission, deletedAt: null },
          },
        },
      },
    },
  });
  if (!role) throw new ForbiddenException();
}
export function independent(
  payer: string,
  actor: string,
  reviewer?: string | null,
) {
  if (payer === actor || reviewer === actor)
    throw new ForbiddenException('Independent staff member required');
}
export async function capture(tx: Tx, id: string, userId: string) {
  await tx.$queryRaw`SELECT id FROM "PaymentSettlement" WHERE id=${id} FOR UPDATE`;
  const s = await tx.paymentSettlement.findFirst({
    where: { id, userId },
    include: { intent: true, attempt: true },
  });
  if (!s) throw new NotFoundException();
  const { intent: i, attempt: a } = s;
  const amount = formatUnits(s.amountMinor);
  if (
    !a.orderId ||
    !s.transactionId ||
    s.currency !== 'EGP' ||
    s.provider !== 'paymob' ||
    s.environment !== 'test' ||
    s.verifiedAt > new Date() ||
    i.state !== 'settled' ||
    a.state !== 'settled' ||
    a.intentId !== i.id ||
    i.sourceType !== s.sourceType ||
    s.obligationId !== i.obligationId ||
    s.amountMinor !== i.amountMinor ||
    s.currency !== i.currency ||
    i.userId !== userId ||
    a.userId !== userId ||
    a.provider !== s.provider ||
    a.environment !== s.environment ||
    a.merchant !== s.merchant
  )
    throw conflict();
  const original = await tx.transactionLog.findFirst({
    where: {
      id: s.ledgerId,
      userId,
      reference: i.sourceId,
      amountMinor: s.amountMinor,
      currency: s.currency,
      type: s.sourceType === 'membership' ? 'subscription' : 'service_payment',
      status: { in: ['paid', 'partially_refunded'] },
    },
  });
  if (!original) throw new NotFoundException();
  if (
    !original.metadata ||
    typeof original.metadata !== 'object' ||
    Array.isArray(original.metadata) ||
    original.metadata.settlementId !== s.id ||
    original.metadata.sourceType !== s.sourceType ||
    original.metadata.environment !== s.environment
  )
    throw conflict();
  const where = { id: i.sourceId, subscriberId: userId, deletedAt: null };
  let owned;
  switch (s.sourceType) {
    case 'membership':
      owned = await tx.membershipPayment.findFirst({
        where: {
          id: i.sourceId,
          invoiceId: s.obligationId,
          amountMinor: s.amountMinor,
          currency: s.currency,
          provider: s.provider,
          providerTxnId: s.transactionId,
          status: original.status,
          invoice: {
            amountMinor: s.amountMinor,
            currency: s.currency,
            status: 'paid',
            membership: { userId },
          },
        },
      });
      break;
    case 'service':
      owned = await tx.serviceRequest.findFirst({ where });
      break;
    case 'opinion':
      owned = await tx.legalOpinionRequest.findFirst({
        where: {
          ...where,
          settlement: {
            reference: s.id,
            subscriberId: userId,
            reversedAt: null,
            amount,
            currency: s.currency,
          },
        },
      });
      break;
    case 'litigation':
      owned = await tx.litigationCase.findFirst({
        where: {
          ...where,
          settlement: {
            paymentReference: s.id,
            subscriberId: userId,
            reversedAt: null,
            refundedAt: null,
            amount,
            currency: s.currency,
          },
        },
      });
      break;
  }
  if (!owned) throw new NotFoundException();
  if (
    s.sourceType === 'membership' &&
    (await tx.membershipPurchase.findFirst({
      where: { paymentId: i.sourceId, state: { not: 'applied' } },
    }))
  )
    throw conflict();
  const aliases = [
    { transactionLogId: s.ledgerId },
    ...(s.sourceType === 'membership' ? [{ paymentId: i.sourceId }] : []),
  ];
  if (
    await tx.refund.findFirst({
      where: { stage: 'legacy', status: { not: 'rejected' }, OR: aliases },
    })
  )
    throw conflict();
  const totals = await tx.refund.groupBy({
    by: ['stage'],
    where: {
      settlementId: id,
      stage: { in: ['confirmed', 'reserved', 'queued', 'verifying', 'review'] },
    },
    _sum: { amountMinor: true },
  });
  const confirmed =
    totals.find((t) => t.stage === 'confirmed')?._sum.amountMinor ?? 0n;
  const available =
    s.amountMinor - totals.reduce((v, t) => v + (t._sum.amountMinor ?? 0n), 0n);
  if (
    available < 0n ||
    original.status !== (confirmed ? 'partially_refunded' : 'paid')
  )
    throw conflict();
  return { s, available, confirmed };
}
export async function audit(
  tx: Tx,
  row: Refund,
  actorId: string,
  kind: string,
  evidenceKey?: string,
) {
  await tx.refundEvent.create({
    data: { refundId: row.id, actorId, kind, evidenceKey },
  });
  await tx.auditLog.create({
    data: {
      entityId: row.id,
      action: 'billing.refund.' + kind,
      userId: actorId,
      details: {
        stage: row.stage,
        settlementId: row.settlementId,
        amountMinor: String(row.amountMinor),
        currency: row.currency,
      },
    },
  });
}

export async function providerBalance(g: RefundGateway, s: Capture) {
  const e = await g
    .parent(s.attempt.orderId!, s.transactionId)
    .catch(() => null);
  if (
    !e ||
    e.environment !== 'test' ||
    e.provider !== s.provider ||
    e.merchant !== s.merchant ||
    e.integrationId !== s.attempt.integrationId ||
    e.orderId !== s.attempt.orderId ||
    e.reference !== s.attemptId ||
    e.transactionId !== s.transactionId ||
    e.currency !== s.currency ||
    e.amountMinor !== s.amountMinor
  )
    return null;
  const total = e.refundedMinor ?? 0n;
  if (e.state === 'captured' && total === 0n) return total;
  if (e.state === 'partially_refunded' && total > 0n && total < s.amountMinor)
    return total;
  if (e.state === 'refunded' && total === s.amountMinor) return total;
  return null;
}
