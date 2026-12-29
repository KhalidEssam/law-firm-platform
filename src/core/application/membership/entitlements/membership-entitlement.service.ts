import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma, MembershipPurchase } from '@prisma/client';
import { GATEWAY, type Gateway } from '../../../domain/payments/gateway';
import { enabled } from '../../payments/payment.service';
import { MembershipEntitlementPolicy as Policy } from './membership-entitlement.policy';
import { coverage, allowances } from './membership-period';

type Tx = Prisma.TransactionClient;
export async function lockMembership(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Membership" WHERE id=${id} FOR UPDATE`;
  return tx.membership.findUniqueOrThrow({ where: { id } });
}
export async function event(
  tx: Tx,
  p: MembershipPurchase,
  kind: string,
  reason: string,
) {
  // Keep delivery retries separate from the immutable event.
  await tx.membershipEntitlementEvent.create({
    data: { purchaseId: p.id, kind, reason, delivery: { create: {} } },
  });
  await tx.auditLog.create({
    data: {
      userId: p.userId,
      action: 'membership.' + kind,
      entityId: p.membershipId,
      details: {
        purchaseId: p.id,
        source: p.source,
        operation: p.operation,
        reason,
      },
    },
  });
}

@Injectable()
export class MembershipEntitlementService {
  constructor(@Inject(GATEWAY) private readonly gateway: Gateway | null) {}
  async apply(tx: Tx, purchaseId: string) {
    const initial = await tx.membershipPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    const m = await lockMembership(tx, initial.membershipId);
    const p = await tx.membershipPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    if (p.state === 'applied') return p;
    const now = new Date();
    const account = enabled(this.gateway) ? this.gateway.account : null;
    const settlementId = await Policy.proof(tx, p, account);
    if (
      m.userId !== p.userId ||
      m.revision !== p.revision ||
      m.tierId !== p.tierId ||
      !(await tx.user.findFirst({
        where: { id: m.userId, deletedAt: null, profileStatus: 'active' },
      })) ||
      !(await tx.membershipTier.findFirst({
        where: { id: m.tierId, isActive: true },
      }))
    )
      throw new ConflictException('Recheck coverage');
    Policy.operation(m, p.operation, p.source, now);
    const { startsAt, endsAt, startDate, anchorDay, windows } = coverage(
      m,
      p.operation,
      p.billingCycle,
      now,
    );
    if (
      await tx.membershipPeriod.findFirst({
        where: {
          membershipId: m.id,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
          entitlement: { revokedAt: null },
        },
      })
    )
      throw new ConflictException('Overlapping membership');
    const services = allowances(p.terms);
    const grant = await tx.membershipEntitlement.create({
      data: {
        source: p.source,
        purchaseId: p.id,
        settlementId,
        grantedAt: now,
      },
    });
    const period = await tx.membershipPeriod.create({
      data: {
        membershipId: m.id,
        entitlementId: grant.id,
        startsAt,
        endsAt,
        anchorDay,
      },
    });
    if (services.length)
      await tx.membershipQuotaWindow.createMany({
        data: services.flatMap((service) =>
          windows.map((w) => ({ ...service, ...w, periodId: period.id })),
        ),
      });
    await tx.membership.update({
      where: { id: m.id, revision: p.revision },
      data: {
        lifecycle: 'active',
        isActive: true,
        startDate,
        endDate: endsAt,
        revision: { increment: 1 },
      },
    });
    const applied = await tx.membershipPurchase.update({
      where: { id: p.id, state: p.state },
      data: { state: 'applied' },
    });
    await event(tx, p, 'entitlement_granted', p.operation);
    return applied;
  }
}

// Called in the financial review transaction. Never issue credit or a refund here.
export async function quarantine(tx: Tx, invoiceId: string, reason: string) {
  const p = await tx.membershipPurchase.findUnique({
    where: { invoiceId },
    include: { grant: true },
  });
  if (!p || p.state === 'review') return;
  const refundedAt = reason === 'confirmed_refund' ? new Date() : null;
  await lockMembership(tx, p.membershipId);
  if (p.grant && !p.grant.revokedAt) {
    const now = new Date();
    await tx.membershipEntitlement.update({
      where: { id: p.grant.id },
      data: { revokedAt: now },
    });
    const period = await tx.membershipPeriod.findUniqueOrThrow({
      where: { entitlementId: p.grant.id },
    });
    if (refundedAt)
      await tx.membershipPeriod.update({
        where: { id: period.id },
        data: { refundedAt },
      });
    if (period.endsAt > now) {
      const periods = await tx.membershipPeriod.findMany({
        where: {
          membershipId: p.membershipId,
          endsAt: { gt: now },
          entitlement: { revokedAt: null },
        },
        orderBy: { startsAt: 'asc' },
      });

      const current = periods.find((x) => x.startsAt <= now);
      const last = periods.at(-1);
      await tx.membership.update({
        where: { id: p.membershipId },
        data: {
          ...(last
            ? {
                endDate: last.endsAt,
                ...(!current ? { startDate: periods[0].startsAt } : {}),
              }
            : { isActive: false, lifecycle: 'revoked', autoRenew: false }),
          revision: { increment: 1 },
        },
      });
    }
  }
  await tx.membershipPurchase.update({
    where: { id: p.id },
    data: { state: 'review', refundedAt },
  });
  await event(
    tx,
    p,
    refundedAt ? 'entitlement_refunded' : 'entitlement_review',
    reason,
  );
}
