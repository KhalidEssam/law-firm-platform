import { units } from '../../../domain/payments/amount';
import { serviceCodes } from '../entitlements/membership-quota';
import { FinancialEvidencePolicy } from '../../auth/financial-evidence.policy';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import {
  ownUserId,
  MembershipAccessPolicy,
  requireMembershipStaff,
} from '../policies/membership-access.policy';
// ============================================
// MEMBERSHIP USE CASES - COMPLETE COLLECTION
// core/application/membership/use-cases/
// ============================================

import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { Membership } from '../../../domain/membership/entities/membership.entity';
import { MembershipTier } from '../../../domain/membership/entities/membership-tier.entity';
import { MembershipPayment } from '../../../domain/membership/entities/membership-payment.entity';
// import { MembershipCoupon } from '../../../domain/membership/entities/membership-coupon.entity';
import { MembershipQuotaUsage } from '../../../domain/membership/entities/membership-quota-usage.entity';
import { MembershipCouponRedemption } from '../../../domain/membership/entities/membership-coupon-redemption.entity';
import { QuotaResource } from '../../../domain/membership/value-objects/quota-resource.vo';
import { Money } from '../../../domain/membership/value-objects/money.vo';
import {
  type IMembershipRepository,
  type IMembershipTierRepository,
  // type IMembershipCouponRepository,
  // type IMembershipCouponRedemptionRepository,
} from '../ports/repository';
import {
  type IMembershipUnitOfWork,
  MEMBERSHIP_UNIT_OF_WORK,
} from '../../../domain/membership/ports/membership.uow';

// ============================================
// 1. CREATE MEMBERSHIP USE CASE
// ============================================

export interface CreateMembershipCommand {
  userId?: string;
  tierId: number;
  couponCode?: string;
}

@Injectable()
export class CreateMembershipUseCase {
  constructor(
    @Inject(MEMBERSHIP_UNIT_OF_WORK)
    private readonly store: IMembershipUnitOfWork,
    private readonly evidence: FinancialEvidencePolicy = new FinancialEvidencePolicy(),
  ) {}

  async execute(
    actor: AuthorizationActor,
    command: CreateMembershipCommand,
  ): Promise<Membership> {
    const userId = ownUserId(actor);
    if (command.userId !== undefined && command.userId !== userId)
      throw new ForbiddenException();
    return this.store.transaction(async (tx) => {
      // Check if user already has ANY membership (userId is unique in schema)
      const existingAny = await tx.memberships.findByUserId(userId);
      if (existingAny) {
        // If membership exists but is inactive/expired, suggest reactivation
        if (!existingAny.isActive) {
          throw new ConflictException(
            'User has an inactive membership. Please use the reactivate endpoint instead: POST /memberships/{id}/reactivate',
          );
        }
        throw new ConflictException('User already has an active membership');
      }

      // Get tier
      const tier = await tx.tiers.findById(command.tierId);
      if (!tier) {
        throw new NotFoundException('Membership tier not found');
      }

      if (!tier.canBeSubscribed()) {
        throw new BadRequestException(
          'This tier is not available for subscription',
        );
      }

      this.evidence.requireEntitlement(tier.price.amount);
      // Calculate end date based on billing cycle
      const startDate = new Date();
      const endDate = new Date(startDate);
      const cycleMonths = tier.billingCycle.getMonths();
      endDate.setMonth(endDate.getMonth() + cycleMonths);

      // Create membership
      const membership = Membership.create({
        userId: userId,
        tierId: command.tierId,
        price: tier.price,
        billingCycle: tier.billingCycle,
        startDate,
        endDate,
        isActive: true,
        autoRenew: true,
      });

      const created = await tx.memberships.create(membership);

      // Initialize quota usage
      await tx.quotaUsage.create(
        MembershipQuotaUsage.create({
          membershipId: created.id,
          periodStart: startDate,
          periodEnd: endDate,
        }),
      );

      await tx.audit(userId, 'create', created.id);
      return created;
    });
  }
}

// ============================================
// 2. GET MEMBERSHIP BY ID USE CASE
// ============================================

@Injectable()
export class GetMembershipByIdUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(actor: AuthorizationActor, id: string): Promise<Membership> {
    requireMembershipStaff(actor, 'read:memberships');
    return this.access.run(actor, id, 'read', async (_tx, membership) => {
      return membership;
    });
  }
}

// ============================================
// 3. GET ACTIVE MEMBERSHIP BY USER USE CASE
// ============================================

@Injectable()
export class GetActiveMembershipByUserUseCase {
  constructor(
    @Inject('IMembershipRepository')
    private readonly membershipRepo: IMembershipRepository,
  ) {}

  async execute(
    actor: AuthorizationActor,
    targetUserId?: string,
  ): Promise<Membership | null> {
    const userId = ownUserId(actor);
    if (targetUserId !== undefined) {
      requireMembershipStaff(actor, 'read:memberships');
      if (!targetUserId.trim())
        throw new NotFoundException('Membership not found');
    }
    return this.membershipRepo.findActiveByUserId(targetUserId ?? userId);
  }
}

// ============================================
// 4. CANCEL MEMBERSHIP USE CASE
// ============================================

@Injectable()
export class CancelMembershipUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
  ): Promise<Membership> {
    return this.access.run(
      actor,
      membershipId,
      'cancel',
      async (tx, membership) => {
        if (!membership.isActive) {
          throw new BadRequestException('Membership is already cancelled');
        }

        return await tx.memberships.cancel(membershipId);
      },
    );
  }
}

// ============================================
// 5. RENEW MEMBERSHIP USE CASE
// ============================================

export interface RenewMembershipCommand {
  membershipId: string;
  durationInMonths?: number;
}

@Injectable()
export class RenewMembershipUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    command: RenewMembershipCommand,
  ): Promise<Membership> {
    return this.access.run(
      actor,
      command.membershipId,
      'renew',
      async (tx, membership) => {
        // Get tier to determine billing cycle
        const tier = await tx.tiers.findById(membership.tierId);
        if (!tier) {
          throw new NotFoundException('Membership tier not found');
        }

        const duration =
          command.durationInMonths || tier.billingCycle.getMonths();
        return await tx.memberships.renew(command.membershipId, duration);
      },
    );
  }
}

// ============================================
// 6. TOGGLE AUTO RENEW USE CASE
// ============================================

@Injectable()
export class ToggleAutoRenewUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    autoRenew: boolean,
  ): Promise<Membership> {
    return this.access.run(actor, membershipId, 'autoRenew', async (tx) => {
      return await tx.memberships.toggleAutoRenew(membershipId, autoRenew);
    });
  }
}

// ============================================
// 7. APPLY COUPON USE CASE (Uses UoW for ACID guarantees)
// ============================================

@Injectable()
export class ApplyCouponUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  /**
   * Apply a coupon to a membership atomically.
   *
   * This operation:
   * 1. Validates membership exists
   * 2. Validates coupon is valid and can be redeemed
   * 3. Checks if user has already redeemed this coupon
   * 4. Creates redemption record
   * 5. Increments coupon usage count
   *
   * All operations are atomic with Serializable isolation
   * to prevent race conditions (e.g., double redemption).
   */
  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    couponCode: string,
  ): Promise<{ discountAmount: number; redemptionId: string }> {
    return this.access.run(
      actor,
      membershipId,
      'coupon',
      async (tx, membership) => {
        // 2. Validate coupon
        const validationResult = await tx.coupons.validateCoupon(couponCode);
        if (!validationResult.valid) {
          throw new BadRequestException(
            validationResult.reason || 'Invalid coupon',
          );
        }

        const coupon = validationResult.coupon!;

        // 3. Check if already redeemed (within transaction to prevent race condition)
        const alreadyRedeemed = await tx.redemptions.hasUserRedeemedCoupon(
          membershipId,
          coupon.id,
        );
        if (alreadyRedeemed) {
          throw new BadRequestException(
            'Coupon already redeemed for this membership',
          );
        }

        // 4. Get tier price
        const tier = await tx.tiers.findById(membership.tierId);
        if (!tier) {
          throw new NotFoundException('Membership tier not found');
        }

        // 5. Calculate discount
        const discountAmount = coupon.calculateDiscount(tier.price.amount);
        if (
          discountAmount <= 0 ||
          discountAmount >= tier.price.amount ||
          tier.price.currency !== 'EGP'
        )
          throw new BadRequestException(
            'Discount needs a positive EGP balance',
          );

        // 6. Create redemption record atomically
        const saved = await tx.redemptions.create(
          MembershipCouponRedemption.create({
            membershipId,
            couponId: coupon.id,
            terms: {
              tierId: membership.tierId,
              priceMinor: units(tier.price.amount),
              currency: 'EGP',
              discountAmountMinor: units(discountAmount),
            },
          }),
        );

        // 7. Increment coupon usage atomically
        await tx.coupons.incrementUsage(coupon.id);

        return { discountAmount, redemptionId: saved.id };
      },
    );
  }
}

// ============================================
// 8. CHECK QUOTA USE CASE
// ============================================

@Injectable()
export class CheckQuotaUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  // Map user-friendly names to internal QuotaResource values
  private normalizeResource(resource: string): QuotaResource {
    const friendlyNameMap: Record<string, QuotaResource> = {
      consultations: QuotaResource.CONSULTATIONS,
      opinions: QuotaResource.OPINIONS,
      legalOpinions: QuotaResource.OPINIONS,
      services: QuotaResource.SERVICES,
      cases: QuotaResource.CASES,
      litigationCases: QuotaResource.CASES,
      callMinutes: QuotaResource.CALL_MINUTES,
      // Also support full enum values
      [QuotaResource.CONSULTATIONS]: QuotaResource.CONSULTATIONS,
      [QuotaResource.OPINIONS]: QuotaResource.OPINIONS,
      [QuotaResource.SERVICES]: QuotaResource.SERVICES,
      [QuotaResource.CASES]: QuotaResource.CASES,
      [QuotaResource.CALL_MINUTES]: QuotaResource.CALL_MINUTES,
    };
    return friendlyNameMap[resource] || (resource as QuotaResource);
  }

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    resource: QuotaResource,
  ): Promise<{
    used: number;
    limit: number | null; // null = unlimited
    remaining: number | null;
  }> {
    return this.access.run(
      actor,
      membershipId,
      'read',
      async (tx, membership) => {
        const tier = await tx.tiers.findById(membership.tierId);
        if (!tier) {
          throw new NotFoundException('Membership tier not found');
        }

        // Normalize the resource name to handle user-friendly names
        const normalizedResource = this.normalizeResource(resource as string);

        const balance = await tx.window(membershipId, {
          code: serviceCodes[normalizedResource],
        });
        if (balance)
          return {
            used: balance.used,
            limit: balance.limit,
            remaining: balance.remaining,
          };
        this.access.requireEntitlement(0);

        const quotaUsage =
          await tx.quotaUsage.findCurrentByMembership(membershipId);
        const used = quotaUsage?.getUsage(normalizedResource) || 0;

        const resourceToQuotaField: Record<
          QuotaResource,
          keyof typeof tier.quota
        > = {
          [QuotaResource.CONSULTATIONS]: 'consultationsPerMonth',
          [QuotaResource.OPINIONS]: 'opinionsPerMonth',
          [QuotaResource.SERVICES]: 'servicesPerMonth',
          [QuotaResource.CASES]: 'casesPerMonth',
          [QuotaResource.CALL_MINUTES]: 'callMinutesPerMonth',
        };

        const quotaField = resourceToQuotaField[normalizedResource];
        const limit = quotaField
          ? (tier.getQuotaLimit(quotaField) ?? null)
          : null;
        const remaining = limit !== null ? Math.max(0, limit - used) : null;

        return { used, limit, remaining };
      },
    );
  }
}

// ============================================
// 9. CONSUME QUOTA USE CASE (Uses UoW for ACID guarantees)
// ============================================

@Injectable()
export class ConsumeQuotaUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  // Map user-friendly names to internal QuotaResource values
  private normalizeResource(resource: string): QuotaResource {
    const friendlyNameMap: Record<string, QuotaResource> = {
      consultations: QuotaResource.CONSULTATIONS,
      opinions: QuotaResource.OPINIONS,
      legalOpinions: QuotaResource.OPINIONS,
      services: QuotaResource.SERVICES,
      cases: QuotaResource.CASES,
      litigationCases: QuotaResource.CASES,
      callMinutes: QuotaResource.CALL_MINUTES,
      // Also support full enum values
      [QuotaResource.CONSULTATIONS]: QuotaResource.CONSULTATIONS,
      [QuotaResource.OPINIONS]: QuotaResource.OPINIONS,
      [QuotaResource.SERVICES]: QuotaResource.SERVICES,
      [QuotaResource.CASES]: QuotaResource.CASES,
      [QuotaResource.CALL_MINUTES]: QuotaResource.CALL_MINUTES,
    };
    return friendlyNameMap[resource] || (resource as QuotaResource);
  }

  /**
   * Consume quota atomically with race condition prevention.
   *
   * This operation:
   * 1. Validates membership exists and is active
   * 2. Gets tier to check quota limits
   * 3. Checks current usage against limit
   * 4. Increments usage atomically
   *
   * All operations are atomic with Serializable isolation
   * to prevent race conditions where concurrent requests
   * could exceed quota limits.
   */
  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    resource: QuotaResource,
    amount: number,
  ): Promise<void> {
    return this.access.run(
      actor,
      membershipId,
      'consume',
      async (tx, membership) => {
        if (!membership.isActive) {
          throw new BadRequestException('Membership is not active');
        }

        // 2. Get tier to check limits
        const tier = await tx.tiers.findById(membership.tierId);
        if (!tier) {
          throw new NotFoundException('Membership tier not found');
        }

        // Normalize the resource name to handle user-friendly names
        const normalizedResource = this.normalizeResource(resource as string);
        if (!Number.isSafeInteger(amount) || amount <= 0)
          throw new BadRequestException('Invalid units');
        const balance = await tx.window(
          membershipId,
          { code: serviceCodes[normalizedResource] },
          amount,
        );
        if (balance) return;
        this.access.requireEntitlement(0);

        // 3. Get tier limit
        const resourceToQuotaField: Record<
          QuotaResource,
          keyof typeof tier.quota
        > = {
          [QuotaResource.CONSULTATIONS]: 'consultationsPerMonth',
          [QuotaResource.OPINIONS]: 'opinionsPerMonth',
          [QuotaResource.SERVICES]: 'servicesPerMonth',
          [QuotaResource.CASES]: 'casesPerMonth',
          [QuotaResource.CALL_MINUTES]: 'callMinutesPerMonth',
        };

        const quotaField = resourceToQuotaField[normalizedResource];
        const limit = quotaField ? tier.getQuotaLimit(quotaField) : undefined;

        // 4. Check quota within transaction (prevents race conditions)
        const hasQuota = await tx.quotaUsage.hasAvailableQuota(
          membershipId,
          normalizedResource,
          amount,
          limit,
        );
        if (!hasQuota) {
          throw new BadRequestException(`Insufficient quota for ${resource}`);
        }

        // 5. Consume quota atomically
        await tx.quotaUsage.incrementUsage(
          membershipId,
          normalizedResource,
          amount,
        );
      },
    );
  }
}

// ============================================
// 10. LIST TIERS USE CASE
// ============================================

@Injectable()
export class ListMembershipTiersUseCase {
  constructor(
    @Inject('IMembershipTierRepository') // 👈 ADD THIS
    private readonly tierRepo: IMembershipTierRepository,
  ) {}

  async execute(): Promise<MembershipTier[]> {
    return this.tierRepo.findAll({ isActive: true });
  }
}

// ============================================
// 11. CREATE PAYMENT USE CASE
// ============================================

export interface CreatePaymentCommand {
  invoiceId: string;
  provider: 'paymob' | 'moyasar' | 'hyperpay' | 'stripe' | 'paypal';
  amount: number;
  currency: string;
  metadata?: Record<string, any>;
}

@Injectable()
export class CreatePaymentUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    command: CreatePaymentCommand,
  ): Promise<MembershipPayment> {
    return this.access.run(
      actor,
      membershipId,
      'payment',
      async (tx, membership) => {
        const invoice = await tx.lockInvoice(membership.id, command.invoiceId);
        if (!invoice) throw new NotFoundException('Invoice not found');
        if (
          !['unpaid', 'overdue'].includes(invoice.status) ||
          invoice.amount !== command.amount ||
          invoice.currency !== command.currency
        )
          throw new BadRequestException(
            'Payment does not match an outstanding invoice',
          );
        const payment = MembershipPayment.create({
          invoiceId: command.invoiceId,
          provider: command.provider ?? 'paymob',
          amount: Money.create({
            amount: command.amount,
            currency: command.currency,
          }),
          metadata: command.metadata,
        });

        return await tx.payments.create(payment);
      },
    );
  }
}

// ============================================
// 12. COMPLETE PAYMENT USE CASE
// ============================================

@Injectable()
export class CompletePaymentUseCase {
  constructor(
    @Inject(MEMBERSHIP_UNIT_OF_WORK)
    private readonly store: IMembershipUnitOfWork,
    private readonly evidence: FinancialEvidencePolicy = new FinancialEvidencePolicy(),
  ) {}

  async execute(
    actor: AuthorizationActor,
    paymentId: string,
    providerTxnId: string,
  ): Promise<MembershipPayment> {
    requireMembershipStaff(actor, 'complete:membership-payments');
    return this.store.transaction(async (tx) => {
      const payment = await tx.payments.findById(paymentId);
      if (!payment) {
        throw new NotFoundException('Payment not found');
      }

      if (payment.isSuccessful()) {
        throw new BadRequestException('Payment already completed');
      }

      this.evidence.requireSettlement();
      await tx.audit(actor.userId, 'CompletePayment', paymentId);
      return await tx.payments.markAsCompleted(paymentId, providerTxnId);
    });
  }
}

// ============================================
// TIER USE CASES
// core/application/membership/use-cases/tier.use-cases.ts
// ============================================

import { BillingCycle } from '../../../domain/membership/value-objects/billing-cycle.vo';
import {
  CreateMembershipTierDto,
  UpdateMembershipTierDto,
} from '../dto/index.dto';

// ============================================
// CREATE MEMBERSHIP TIER USE CASE
// ============================================
@Injectable()
export class CreateMembershipTierUseCase {
  constructor(
    @Inject('IMembershipTierRepository') // 👈 ADD THIS
    private readonly tierRepository: IMembershipTierRepository,
  ) {}

  async execute(
    actor: AuthorizationActor,
    dto: CreateMembershipTierDto,
  ): Promise<MembershipTier> {
    requireMembershipStaff(actor, 'create:tiers', true);
    // Check if tier with same name already exists
    if ((dto.price === 0) !== (dto.freeEnrollment === true))
      throw new BadRequestException(
        'Free enrollment must be explicit and zero priced',
      );
    const existingTier = await this.tierRepository.findByName(dto.name);
    if (existingTier) {
      throw new BadRequestException(
        `Tier with name "${dto.name}" already exists`,
      );
    }

    // Normalize quota field names (support both user-friendly and internal names)
    const normalizedQuota = dto.quota
      ? {
          consultationsPerMonth:
            (dto.quota as any).consultationsPerMonth ??
            (dto.quota as any).consultations,
          opinionsPerMonth:
            (dto.quota as any).opinionsPerMonth ??
            (dto.quota as any).legalOpinions,
          servicesPerMonth:
            (dto.quota as any).servicesPerMonth ?? (dto.quota as any).services,
          casesPerMonth:
            (dto.quota as any).casesPerMonth ??
            (dto.quota as any).litigationCases,
          callMinutesPerMonth:
            (dto.quota as any).callMinutesPerMonth ??
            (dto.quota as any).callMinutes,
        }
      : {};

    // Create tier entity
    const tier = MembershipTier.create({
      freeEnrollment: dto.freeEnrollment === true,
      name: dto.name,
      nameAr: dto.nameAr,
      description: dto.description,
      descriptionAr: dto.descriptionAr,
      price: Money.create({
        amount: dto.price,
        currency: dto.currency || 'EGP',
      }),
      billingCycle: BillingCycle.fromValue(dto.billingCycle),
      quota: normalizedQuota,
      benefits: dto.benefits || [],
      isActive: dto.isActive !== undefined ? dto.isActive : true,
    });

    // Persist to database
    return await this.tierRepository.create(tier);
  }
}

// ============================================
// GET MEMBERSHIP TIER BY ID USE CASE
// ============================================
@Injectable()
export class GetMembershipTierByIdUseCase {
  constructor(
    @Inject('IMembershipTierRepository') // 👈 ADD THIS
    private readonly tierRepository: IMembershipTierRepository,
  ) {}

  async execute(tierId: number): Promise<MembershipTier> {
    const tier = await this.tierRepository.findById(tierId);

    if (!tier?.isActive) {
      throw new NotFoundException(
        `Membership tier with ID ${tierId} not found`,
      );
    }

    return tier;
  }
}

// ============================================
// UPDATE MEMBERSHIP TIER USE CASE
// ============================================
@Injectable()
export class UpdateMembershipTierUseCase {
  constructor(
    @Inject('IMembershipTierRepository') // 👈 ADD THIS
    private readonly tierRepository: IMembershipTierRepository,
  ) {}

  async execute(
    actor: AuthorizationActor,
    tierId: number,
    dto: UpdateMembershipTierDto,
  ): Promise<MembershipTier> {
    requireMembershipStaff(actor, 'update:tiers', true);
    // Find existing tier
    const existingTier = await this.tierRepository.findById(tierId);
    if (!existingTier) {
      throw new NotFoundException(
        `Membership tier with ID ${tierId} not found`,
      );
    }

    // Check if name is being changed and if new name conflicts
    if (dto.name && dto.name !== existingTier.name) {
      const conflictingTier = await this.tierRepository.findByName(dto.name);
      if (conflictingTier && conflictingTier.id !== tierId) {
        throw new BadRequestException(
          `Tier with name "${dto.name}" already exists`,
        );
      }
    }

    // Update tier properties
    if (dto.name !== undefined) {
      existingTier.name = dto.name;
    }
    if (dto.nameAr !== undefined) {
      existingTier.nameAr = dto.nameAr;
    }
    if (dto.description !== undefined) {
      existingTier.description = dto.description;
    }
    if (dto.descriptionAr !== undefined) {
      existingTier.descriptionAr = dto.descriptionAr;
    }
    if (dto.price !== undefined) {
      if (existingTier.freeEnrollment)
        throw new BadRequestException('Create a paid tier separately');
      existingTier.price = Money.create({
        amount: dto.price,
        currency: dto.currency || existingTier.price.currency,
      });
    }
    if (dto.billingCycle !== undefined) {
      existingTier.billingCycle = BillingCycle.fromValue(dto.billingCycle);
    }
    if (dto.quota !== undefined) {
      // Normalize quota field names (support both user-friendly and internal names)
      existingTier.quota = {
        consultationsPerMonth:
          (dto.quota as any).consultationsPerMonth ??
          (dto.quota as any).consultations,
        opinionsPerMonth:
          (dto.quota as any).opinionsPerMonth ??
          (dto.quota as any).legalOpinions,
        servicesPerMonth:
          (dto.quota as any).servicesPerMonth ?? (dto.quota as any).services,
        casesPerMonth:
          (dto.quota as any).casesPerMonth ??
          (dto.quota as any).litigationCases,
        callMinutesPerMonth:
          (dto.quota as any).callMinutesPerMonth ??
          (dto.quota as any).callMinutes,
      };
    }
    if (dto.benefits !== undefined) {
      existingTier.benefits = dto.benefits;
    }
    if (dto.isActive !== undefined) {
      existingTier.isActive = dto.isActive;
    }

    // Update timestamp
    existingTier.updatedAt = new Date();

    // Persist changes
    return await this.tierRepository.update(existingTier);
  }
}

// ============================================
// DELETE MEMBERSHIP TIER USE CASE
// ============================================
@Injectable()
export class DeleteMembershipTierUseCase {
  constructor(
    @Inject('IMembershipTierRepository') // 👈 ADD THIS
    private readonly tierRepository: IMembershipTierRepository,
  ) {}

  async execute(actor: AuthorizationActor, tierId: number): Promise<void> {
    requireMembershipStaff(actor, 'delete:tiers', true);
    // Find existing tier
    const tier = await this.tierRepository.findById(tierId);
    if (!tier) {
      throw new NotFoundException(
        `Membership tier with ID ${tierId} not found`,
      );
    }

    // Check if tier has active memberships
    const hasActiveMemberships =
      await this.tierRepository.hasActiveMemberships(tierId);
    if (hasActiveMemberships) {
      throw new BadRequestException(
        'Cannot delete tier with active memberships. Please deactivate the tier instead.',
      );
    }

    // Soft delete the tier
    await this.tierRepository.delete(tierId);
  }
}
