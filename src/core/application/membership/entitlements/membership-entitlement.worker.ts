import {
  Injectable,
  Logger,
  ConflictException,
  ForbiddenException,
  Inject,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../../prisma/prisma.service';
import {
  event,
  lockMembership,
  MembershipEntitlementService,
  quarantine,
} from './membership-entitlement.service';
import { GATEWAY, type Gateway } from '../../../domain/payments/gateway';
import { enabled } from '../../payments/payment.service';

export const MEMBERSHIP_EVENTS = Symbol('membership event dispatcher');
export interface MembershipEventDispatcher {
  deliver(eventId: string, purchaseId: string, kind: string): Promise<void>;
}
@Injectable()
export class MembershipEntitlementWorker {
  private readonly logger = new Logger(MembershipEntitlementWorker.name);
  constructor(
    private readonly db: PrismaService,
    private readonly grants: MembershipEntitlementService,
    @Inject(MEMBERSHIP_EVENTS)
    private readonly dispatcher: MembershipEventDispatcher | null,
    @Inject(GATEWAY) private readonly gateway: Gateway | null,
  ) {}
  // Expiry only changes managed memberships. No collection or auto-renewal.
  async expire() {
    const rows = await this.db.membership.findMany({
      where: { lifecycle: 'active', endDate: { lte: new Date() } },
      orderBy: { endDate: 'asc' },
      take: 50,
    });
    const membershipIds: string[] = [];
    for (const row of rows) {
      const expired = await this.db.$transaction(async (tx) => {
        const m = await lockMembership(tx, row.id);
        if (m.lifecycle !== 'active' || !m.endDate || m.endDate > new Date())
          return false;
        await tx.membership.update({
          where: { id: m.id },
          data: { isActive: false, lifecycle: 'expired' },
        });
        await tx.membershipChangeLog.create({
          data: {
            membershipId: m.id,
            oldTierId: m.tierId,
            reason: 'expiration',
          },
        });
        await tx.auditLog.create({
          data: {
            action: 'membership.expired',
            entityId: m.id,
            userId: m.userId,
          },
        });
        return true;
      });
      if (expired) membershipIds.push(row.id);
    }
    return { expired: membershipIds.length, membershipIds };
  }
  @Cron('*/30 * * * * *')
  async run() {
    await this.processPurchases();

    await this.deliverEvents();
  }
  // Missing counters cannot safely be recreated at zero. Quarantine for review.
  @Cron('0 */15 * * * *')
  async reconcileWindows() {
    const rows = await this.db.$queryRaw<
      { id: string; membershipId: string }[]
    >`
   SELECT p.id,p."membershipId" FROM "MembershipPurchase" p
   JOIN "MembershipEntitlement" g ON g."purchaseId"=p.id
   LEFT JOIN "MembershipPeriod" r ON r."entitlementId"=g.id
   WHERE p.state='applied' AND g."revokedAt" IS NULL AND
   (r.id IS NULL OR (r."endsAt">CURRENT_TIMESTAMP AND
   (SELECT count(*) FROM "MembershipQuotaWindow" w WHERE w."periodId"=r.id)
    <> jsonb_array_length(p.terms)*CASE p."billingCycle" WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 ELSE 12 END))
   ORDER BY p.id LIMIT 25`;
    for (const row of rows) {
      await this.db.$transaction(
        async (tx) => {
          const m = await lockMembership(tx, row.membershipId);
          const p = await tx.membershipPurchase.findFirst({
            where: { id: row.id, state: 'applied', grant: { revokedAt: null } },
            include: { grant: true },
          });
          if (!p?.grant) return;
          await tx.membership.update({
            where: { id: m.id },
            data: {
              lifecycle: 'revoked',
              isActive: false,
              autoRenew: false,
              revision: { increment: 1 },
            },
          });
          await tx.membershipEntitlement.update({
            where: { id: p.grant.id },
            data: { revokedAt: new Date() },
          });
          await tx.membershipPurchase.update({
            where: { id: p.id },
            data: { state: 'review' },
          });
          await event(tx, p, 'entitlement_review', 'allocation_mismatch');
        },
        { isolationLevel: 'Serializable' },
      );
    }
  }
  async deliverEvents() {
    if (!this.dispatcher) return;
    const now = new Date();
    const jobs = await this.db.membershipEventDelivery.findMany({
      where: {
        deliveredAt: null,
        attempts: { lt: 8 },
        nextCheck: { lte: now },
      },
      orderBy: { nextCheck: 'asc' },
      take: 50,
      include: { event: true },
    });
    for (const { eventId, event, attempts } of jobs) {
      const claim = await this.db.membershipEventDelivery.updateMany({
        where: {
          eventId,
          attempts,
          deliveredAt: null,
          nextCheck: { lte: now },
        },
        data: {
          attempts: { increment: 1 },
          nextCheck: new Date(
            Date.now() + Math.min(3600000, 60000 * 2 ** attempts),
          ),
        },
      });
      if (!claim.count) continue;
      try {
        await this.dispatcher.deliver(eventId, event.purchaseId, event.kind);
        await this.db.membershipEventDelivery.updateMany({
          where: { eventId, attempts: attempts + 1 },
          data: { deliveredAt: new Date() },
        });
      } catch {
        this.logger.warn('Membership event deferred ' + eventId);
      }
    }
  }
  private async processPurchases() {
    await this.expire();
    if (!enabled(this.gateway)) return;
    const now = new Date();
    const jobs = await this.db.membershipPurchase.findMany({
      where: {
        source: 'paid',
        nextCheck: { lte: now },
        OR: [
          { state: 'confirmed' },
          { state: 'pending', expiresAt: { lte: now } },
        ],
      },
      take: 25,
      orderBy: { nextCheck: 'asc' },
    });
    for (const job of jobs) {
      const { id, attempts, state, invoiceId } = job;
      if (!invoiceId) continue;
      const claim = await this.db.membershipPurchase.updateMany({
        where: { id, state, attempts, nextCheck: { lte: now } },
        data: {
          attempts: { increment: 1 },
          nextCheck: new Date(
            Date.now() + Math.min(3600000, 60000 * 2 ** attempts),
          ),
        },
      });
      if (!claim.count) continue;
      try {
        await this.db.$transaction(
          async (tx) => {
            await lockMembership(tx, job.membershipId);
            const p = await tx.membershipPurchase.findFirst({
              where: { id, state, attempts: attempts + 1 },
            });
            if (!p) return;
            if (attempts >= 8)
              return quarantine(tx, invoiceId, 'retry_exhausted');
            if (state === 'confirmed') {
              await this.grants.apply(tx, id);
              return;
            }
            const unresolved = await tx.paymentIntent.findFirst({
              where: {
                sourceType: 'membership',
                obligationId: invoiceId,
                state: { notIn: ['failed', 'expired', 'cancelled'] },
              },
            });
            if (unresolved)
              return quarantine(tx, invoiceId, 'expired_with_attempt');
            await tx.membershipInvoice.update({
              where: { id: invoiceId, status: { in: ['unpaid', 'overdue'] } },
              data: { status: 'cancelled' },
            });
            await tx.membershipPayment.updateMany({
              where: { invoiceId, status: 'pending' },
              data: { status: 'failed' },
            });
            await tx.membershipPurchase.update({
              where: { id },
              data: { state: 'expired' },
            });
            await event(tx, p, 'purchase_expired', 'unpaid');
          },
          { isolationLevel: 'Serializable' },
        );
      } catch (e) {
        if (e instanceof ConflictException || e instanceof ForbiddenException) {
          await this.db.$transaction(
            (tx) => quarantine(tx, invoiceId, 'eligibility_mismatch'),
            { isolationLevel: 'Serializable' },
          );
        } else this.logger.warn('Entitlement retry scheduled ' + id);
      }
    }
  }
}
