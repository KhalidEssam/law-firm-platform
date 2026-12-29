import { major } from '../../../domain/payments/amount';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import {
  Prisma,
  type PurchaseOperation,
  type MembershipPurchase,
} from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { ownUserId } from '../policies/membership-access.policy';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { GATEWAY, type Gateway } from '../../../domain/payments/gateway';
import { enabled } from '../../payments/payment.service';
import {
  event,
  lockMembership,
  MembershipEntitlementService,
} from './membership-entitlement.service';
import { MembershipEntitlementPolicy as Policy } from './membership-entitlement.policy';
import { allowances } from './membership-period';

function view(p: MembershipPurchase) {
  const {
    id,
    membershipId,
    operation,
    state,
    tierId,
    tierName,
    currency,
    billingCycle,
    source,
    invoiceId,
    paymentId,
    expiresAt,
  } = p;
  return {
    id,
    membershipId,
    operation,
    state: p.refundedAt ? 'refunded' : state,
    tierId,
    tierName,
    currency,
    billingCycle,
    source,
    invoiceId,
    paymentId,
    expiresAt,
    amountMinor: p.amountMinor.toString(),
  };
}
@Injectable()
export class MembershipPurchaseService {
  constructor(
    private readonly db: PrismaService,
    private readonly grants: MembershipEntitlementService,
    @Inject(GATEWAY) private readonly gateway: Gateway | null,
  ) {}
  async get(actor: AuthorizationActor, id: string) {
    const p = await this.db.membershipPurchase.findFirst({
      where: { id, userId: ownUserId(actor) },
    });
    if (!p) throw new NotFoundException();
    return view(p);
  }
  async create(
    actor: AuthorizationActor,
    tierId: number,
    operation: PurchaseOperation,
    requestKey: string,
  ) {
    const userId = ownUserId(actor);
    if (!isUUID(requestKey, '4'))
      throw new BadRequestException('UUID v4 Idempotency-Key required');
    const where = { userId_requestKey: { userId, requestKey } };
    const replay = (p: MembershipPurchase) => {
      if (p.tierId !== tierId || p.operation !== operation)
        throw new ConflictException('Key already used');
      return view(p);
    };
    try {
      return await this.db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
          if (
            !(await tx.user.findFirst({
              where: { id: userId, deletedAt: null, profileStatus: 'active' },
            }))
          )
            throw new ForbiddenException();
          const prior = await tx.membershipPurchase.findUnique({ where });
          if (prior) return replay(prior);
          const tier = await tx.membershipTier.findFirst({
            where: { id: tierId, isActive: true },
          });
          if (!tier) throw new NotFoundException();
          const source = tier.freeEnrollment ? 'free' : 'paid';
          let amountMinor = tier.priceMinor;
          if (
            amountMinor === null ||
            (source === 'free'
              ? amountMinor !== 0n
              : amountMinor <= 0n || tier.currency !== 'EGP')
          )
            throw new ConflictException('Tier cannot be purchased');
          if (source === 'paid' && !enabled(this.gateway))
            throw new ServiceUnavailableException('Paid enrollment disabled');
          const current = await tx.membership.findUnique({ where: { userId } });
          if (!current && operation !== 'activate')
            throw new NotFoundException();
          const m = current
            ? await lockMembership(tx, current.id)
            : await tx.membership.create({
                data: {
                  tierId,
                  userId,
                  isActive: false,
                  autoRenew: false,
                  lifecycle: 'pending_payment',
                },
              });
          if (
            m.tierId !== tierId ||
            (await tx.membershipPurchase.findFirst({
              where: {
                membershipId: m.id,
                refundedAt: null,
                state: { in: ['pending', 'confirmed', 'review'] },
              },
            }))
          )
            throw new ConflictException('Resolve current membership first');
          Policy.operation(m, operation, source, new Date());
          const reservation = await tx.membershipCouponRedemption.findFirst({
            where: {
              membershipId: m.id,
              priceMinor: { not: null },
              purchaseId: null,
            },
          });
          if (reservation) {
            const reduction = reservation.discountAmountMinor;
            if (
              source !== 'paid' ||
              reservation.tierId !== tierId ||
              reservation.currency !== tier.currency ||
              reservation.priceMinor !== amountMinor ||
              !reduction ||
              reduction <= 0n ||
              reduction >= amountMinor
            )
              throw new ConflictException('Reconcile reserved discount');
            amountMinor -= reduction;
          }
          const services = await tx.tierService.findMany({
            where: { tierId, isActive: true, service: { isActive: true } },
            include: { service: { select: { code: true } } },
          });
          const terms = allowances(
            services.map((s) => ({
              serviceId: s.serviceId,
              code: s.service.code,
              monthly: s.quotaPerMonth,
              annual: s.quotaPerYear,
            })),
          );
          const expiresAt = new Date(Date.now() + 30 * 60000);
          let invoiceId: string | undefined, paymentId: string | undefined;
          if (source === 'paid') {
            const amount = major(amountMinor),
              currency = tier.currency;
            const invoice = await tx.membershipInvoice.create({
              data: {
                membershipId: m.id,
                invoiceNumber: 'MEM-' + randomUUID(),
                amount,
                amountMinor,
                currency,
                dueDate: expiresAt,
              },
            });
            invoiceId = invoice.id;
            paymentId = (
              await tx.membershipPayment.create({
                data: {
                  invoiceId,
                  amount,
                  amountMinor,
                  currency,
                  provider: 'paymob',
                },
              })
            ).id;
          }
          const p = await tx.membershipPurchase.create({
            data: {
              userId,
              requestKey,
              operation,
              source,
              tierId,
              membershipId: m.id,
              revision: m.revision,
              tierName: tier.name,
              billingCycle: tier.billingCycle,
              amountMinor,
              currency: tier.currency,
              terms,
              invoiceId,
              paymentId,
              expiresAt,
            },
          });
          if (
            reservation &&
            (
              await tx.membershipCouponRedemption.updateMany({
                where: { id: reservation.id, purchaseId: null },
                data: { purchaseId: p.id },
              })
            ).count !== 1
          )
            throw new ConflictException('Discount already used');
          await event(tx, p, 'purchase_created', operation);
          return view(
            source === 'free' ? await this.grants.apply(tx, p.id) : p,
          );
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(e.code)
      ) {
        const p = await this.db.membershipPurchase.findUnique({ where });
        if (p) return replay(p);
        throw new ConflictException(
          'Membership changed. Retry with the same key.',
        );
      }
      throw e;
    }
  }
}
