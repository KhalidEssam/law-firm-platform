import { ConflictException, ForbiddenException } from '@nestjs/common';
import type {
  Membership,
  MembershipGrantSource,
  MembershipPurchase,
  PurchaseOperation,
  Prisma,
} from '@prisma/client';
import type { Account } from '../../../domain/payments/gateway';

export class MembershipEntitlementPolicy {
  static operation(
    m: Membership,
    operation: PurchaseOperation,
    source: MembershipGrantSource,
    now: Date,
  ) {
    const expired = !!m.endDate && m.endDate <= now;
    switch (operation) {
      case 'activate':
        if (m.lifecycle === 'pending_payment' && !m.isActive) return;
        break;
      case 'renew':
        if (
          ((m.lifecycle === 'active' && m.isActive) ||
            (m.lifecycle === 'expired' && expired)) &&
          m.endDate &&
          (source === 'paid' || expired)
        )
          return;
        break;
      case 'reactivate':
        if (
          m.lifecycle === 'cancelled' &&
          !m.isActive &&
          (source === 'paid' || expired)
        )
          return;
        break;
    }
    throw new ConflictException('Purchase does not match membership state');
  }
  static async proof(
    tx: Prisma.TransactionClient,
    p: MembershipPurchase,
    account: Account | null,
  ) {
    if (
      p.source === 'free' &&
      p.amountMinor === 0n &&
      p.state === 'pending' &&
      !p.paymentId &&
      !p.invoiceId
    ) {
      const free = await tx.membershipTier.findFirst({
        where: { id: p.tierId, isActive: true, freeEnrollment: true, price: 0 },
      });
      if (free) return null;
    }
    if (
      p.source !== 'paid' ||
      !account ||
      account.environment !== 'test' ||
      account.provider !== 'paymob' ||
      p.state !== 'confirmed' ||
      !p.paymentId ||
      !p.invoiceId
    )
      throw new ForbiddenException('Unavailable grant source');
    const s = await tx.paymentSettlement.findFirst({
      where: {
        sourceType: 'membership',
        obligationId: p.invoiceId,
        userId: p.userId,
        currency: p.currency,
        amountMinor: p.amountMinor,
        provider: account.provider,
        environment: account.environment,
        merchant: account.merchant,
        intent: {
          sourceType: 'membership',
          sourceId: p.paymentId,
          obligationId: p.invoiceId,
          userId: p.userId,
          currency: p.currency,
          amountMinor: p.amountMinor,
          state: 'settled',
        },
        attempt: {
          provider: account.provider,
          environment: account.environment,
          merchant: account.merchant,
          state: 'settled',
          integrationId: account.integrationId,
          userId: p.userId,
        },
        grant: null,
      },
    });
    if (
      !s ||
      s.verifiedAt < p.createdAt ||
      s.verifiedAt > p.expiresAt ||
      s.verifiedAt > new Date()
    )
      throw new ConflictException('Unverified settlement');
    const amountMinor = p.amountMinor;
    const paid = await tx.membershipPayment.findFirst({
      where: {
        id: p.paymentId,
        provider: 'paymob',
        providerTxnId: s.transactionId,
        status: 'paid',
        amountMinor,
        currency: p.currency,
        invoice: {
          id: p.invoiceId,
          membershipId: p.membershipId,
          status: 'paid',
          amountMinor,
          currency: p.currency,
        },
      },
    });
    if (!paid) throw new ConflictException('Invoice mismatch');
    return s.id;
  }
}
