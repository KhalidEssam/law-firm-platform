import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { annualStart } from './membership-period';

export const serviceCodes: Record<string, string> = {
  consultationsPerMonth: 'CONSULTATION',
  opinionsPerMonth: 'LEGAL_OPINION',
  servicesPerMonth: 'SERVICE_REQUEST',
  casesPerMonth: 'LITIGATION',
  callMinutesPerMonth: 'CALL_REQUEST',
};
export type Selector = { serviceId: string } | { code: string };
export type Balance = {
  serviceId: string;
  code: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  isUnlimited: boolean;
  startsAt: Date;
  endsAt: Date;
};

// Shared by the transaction and the read-only customer projection.
export function effectiveLimit(
  w: { monthly: number | null; annual: number | null; used: number },
  yearUsed: number,
) {
  if (w.annual === null) return w.monthly;
  const cap = Math.max(0, w.annual - yearUsed + w.used);
  return w.monthly === null ? cap : Math.min(w.monthly, cap);
}

// Mutations are called with the membership row locked in the same transaction.
export async function windowBalance(
  tx: Prisma.TransactionClient,
  membershipId: string,
  selector: Selector,
  units = 0,
): Promise<Balance | null> {
  if (!Number.isSafeInteger(units) || units < 0 || units > 2147483647)
    throw new BadRequestException('Invalid units');
  const m = await tx.membership.findUniqueOrThrow({
    where: { id: membershipId },
  });
  if (m.lifecycle === 'legacy') return null;
  const now = new Date();
  if (
    m.lifecycle !== 'active' ||
    !m.isActive ||
    m.startDate > now ||
    !m.endDate ||
    now >= m.endDate ||
    ('code' in selector && !selector.code)
  )
    throw new ForbiddenException('No current coverage');
  const rows = await tx.membershipQuotaWindow.findMany({
    where: {
      ...selector,
      startsAt: { lte: now },
      endsAt: { gt: now },
      period: {
        membershipId,
        startsAt: { lte: now },
        endsAt: { gt: now },
        entitlement: {
          revokedAt: null,
          purchase: { userId: m.userId, tierId: m.tierId, state: 'applied' },
        },
      },
    },
    take: 2,
  });
  if (rows.length !== 1)
    throw new ForbiddenException('Service excluded or coverage ambiguous');
  const w = rows[0];
  let yearUsed = 0;
  if (w.annual !== null) {
    const year = annualStart(m.startDate, now);
    yearUsed =
      (
        await tx.membershipQuotaWindow.aggregate({
          where: {
            period: { membershipId },
            serviceId: w.serviceId,
            startsAt: { gte: year, lte: now },
          },
          _sum: { used: true },
        })
      )._sum.used ?? 0;
  }
  const limit = effectiveLimit(w, yearUsed);
  const used = w.used + units;
  if (units > 0) {
    if (used > 2147483647 || (limit !== null && used > limit))
      throw new BadRequestException('Insufficient quota');
    const changed = await tx.membershipQuotaWindow.updateMany({
      where: { id: w.id, used: w.used },
      data: { used: { increment: units } },
    });
    if (!changed.count) throw new ConflictException('Usage changed');
  }
  return {
    serviceId: w.serviceId,
    code: w.code,
    startsAt: w.startsAt,
    endsAt: w.endsAt,
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    isUnlimited: limit === null,
  };
}
