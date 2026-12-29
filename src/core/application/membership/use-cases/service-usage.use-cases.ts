import type { AuthorizationActor } from '../../auth/authorization-actor';
import {
  MembershipAccessPolicy,
  requireMembershipStaff,
} from '../policies/membership-access.policy';
import {
  MEMBERSHIP_UNIT_OF_WORK,
  type IMembershipUnitOfWork,
} from '../../../domain/membership/ports/membership.uow';
// ============================================
// SERVICE USAGE USE CASES
// core/application/membership/use-cases/service-usage.use-cases.ts
// ============================================

import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ServiceUsage } from '../../../domain/membership/entities/service-usage.entity';
import {
  type IServiceUsageRepository,
  ServiceUsageSummary,
} from '../ports/repository';

// ============================================
// DTOs
// ============================================

export interface RecordServiceUsageDto {
  membershipId: string;
  serviceId: string;
  consultationId?: string;
  legalOpinionId?: string;
  serviceRequestId?: string;
  litigationCaseId?: string;
  callRequestId?: string;
  chargedAmount?: number;
  currency?: string;
}

export interface ServiceUsageHistoryQueryDto {
  serviceId?: string;
  periodStart?: Date;
  periodEnd?: Date;
  limit?: number;
  offset?: number;
}

export interface ServiceUsageResponseDto {
  id: string;
  membershipId: string;
  serviceId: string;
  requestType: string | null;
  requestId: string | null;
  usedAt: Date;
  periodStart: Date;
  periodEnd: Date;
  chargedAmount: number | null;
  currency: string;
  isBilled: boolean;
}

// ============================================
// RECORD SERVICE USAGE USE CASE
// ============================================

@Injectable()
export class RecordServiceUsageUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    dto: RecordServiceUsageDto,
  ): Promise<ServiceUsage> {
    return this.access.run(
      actor,
      dto.membershipId,
      'recordUsage',
      async (tx, membership) => {
        if (!(await tx.ownsUsageReferences(membership.userId, dto)))
          throw new NotFoundException('Request not found');
        // Verify membership exists and is active

        if (!membership.isActive) {
          throw new BadRequestException('Membership is not active');
        }

        // Get current billing period
        const balance = await tx.window(
          membership.id,
          { serviceId: dto.serviceId },
          1,
        );
        if (!balance) this.access.requireEntitlement(0);
        const periodStart = balance?.startsAt ?? membership.startDate;
        const periodEnd =
          balance?.endsAt ||
          membership.endDate ||
          new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

        // Check quota if tier service exists
        const tierService = await tx.tierServices.findByTierAndService(
          membership.tierId,
          dto.serviceId,
        );
        if (!balance && tierService && tierService.quotaPerMonth !== null) {
          const currentMonthStart = new Date();
          currentMonthStart.setDate(1);
          currentMonthStart.setHours(0, 0, 0, 0);

          const currentMonthEnd = new Date(currentMonthStart);
          currentMonthEnd.setMonth(currentMonthEnd.getMonth() + 1);

          const usageCount = await tx.usage.countUsageInPeriod(
            dto.membershipId,
            dto.serviceId,
            currentMonthStart,
            currentMonthEnd,
          );

          if (usageCount >= tierService.quotaPerMonth) {
            throw new BadRequestException(
              `Monthly quota exceeded for this service (${tierService.quotaPerMonth} per month)`,
            );
          }
        }

        const serviceUsage = ServiceUsage.create({
          membershipId: dto.membershipId,
          serviceId: dto.serviceId,
          consultationId: dto.consultationId,
          legalOpinionId: dto.legalOpinionId,
          serviceRequestId: dto.serviceRequestId,
          litigationCaseId: dto.litigationCaseId,
          callRequestId: dto.callRequestId,
          periodStart,
          periodEnd,
          chargedAmount: dto.chargedAmount,
          currency: dto.currency,
        });

        return await tx.usage.create(serviceUsage);
      },
    );
  }
}

// ============================================
// GET SERVICE USAGE HISTORY USE CASE
// ============================================

@Injectable()
export class GetServiceUsageHistoryUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    query: ServiceUsageHistoryQueryDto,
  ): Promise<ServiceUsage[]> {
    return this.access.run(actor, membershipId, 'read', async (tx) => {
      return await tx.usage.findByMembershipId(membershipId, {
        serviceId: query.serviceId,
        periodStart: query.periodStart,
        periodEnd: query.periodEnd,
        limit: query.limit || 50,
        offset: query.offset || 0,
      });
    });
  }
}

// ============================================
// GET SERVICE USAGE BY ID USE CASE
// ============================================

@Injectable()
export class GetServiceUsageByIdUseCase {
  constructor(
    @Inject('IServiceUsageRepository')
    private readonly serviceUsageRepo: IServiceUsageRepository,
  ) {}

  async execute(actor: AuthorizationActor, id: string): Promise<ServiceUsage> {
    requireMembershipStaff(actor, 'read:memberships');
    const usage = await this.serviceUsageRepo.findById(id);
    if (!usage) {
      throw new NotFoundException('Service usage not found');
    }
    return usage;
  }
}

// ============================================
// GET SERVICE USAGE SUMMARY USE CASE
// ============================================

@Injectable()
export class GetServiceUsageSummaryUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    periodStart?: Date,
    periodEnd?: Date,
  ): Promise<ServiceUsageSummary[]> {
    return this.access.run(actor, membershipId, 'read', async (tx) => {
      return await tx.usage.getUsageSummaryByService(
        membershipId,
        periodStart,
        periodEnd,
      );
    });
  }
}

// ============================================
// GET TOTAL USAGE COUNT USE CASE
// ============================================

@Injectable()
export class GetTotalUsageCountUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<number> {
    return this.access.run(actor, membershipId, 'read', async (tx) => {
      return await tx.usage.getTotalUsageCount(
        membershipId,
        periodStart,
        periodEnd,
      );
    });
  }
}

// ============================================
// MARK USAGE AS BILLED USE CASE
// ============================================

@Injectable()
export class MarkUsageAsBilledUseCase {
  constructor(
    @Inject(MEMBERSHIP_UNIT_OF_WORK)
    private readonly store: IMembershipUnitOfWork,
  ) {}

  async execute(
    actor: AuthorizationActor,
    id: string,
    amount: number,
    currency: string = 'EGP',
  ): Promise<ServiceUsage> {
    requireMembershipStaff(actor, 'update:service-usage');
    return this.store.transaction(async (tx) => {
      const usage = await tx.usage.findById(id);
      if (!usage) {
        throw new NotFoundException('Service usage not found');
      }

      if (usage.isBilled) {
        throw new BadRequestException('Service usage already billed');
      }

      await tx.audit(actor.userId, 'MarkUsageAsBilled', id);
      return await tx.usage.markAsBilled(id, amount, currency);
    });
  }
}

// ============================================
// GET UNBILLED USAGE USE CASE
// ============================================

@Injectable()
export class GetUnbilledUsageUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
  ): Promise<ServiceUsage[]> {
    return this.access.run(actor, membershipId, 'unbilled', async (tx) => {
      return await tx.usage.getUnbilledUsage(membershipId);
    });
  }
}

// ============================================
// CHECK REMAINING QUOTA USE CASE
// ============================================

@Injectable()
export class CheckRemainingServiceQuotaUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    serviceId: string,
  ): Promise<{
    used: number;
    limit: number | null;
    remaining: number | null;
    isUnlimited: boolean;
  }> {
    return this.access.run(
      actor,
      membershipId,
      'read',
      async (tx, membership) => {
        const balance = await tx.window(membership.id, { serviceId });
        if (balance)
          return {
            used: balance.used,
            limit: balance.limit,
            remaining: balance.remaining,
            isUnlimited: balance.isUnlimited,
          };
        this.access.requireEntitlement(0);
        const tierService = await tx.tierServices.findByTierAndService(
          membership.tierId,
          serviceId,
        );

        // Get current month usage
        const currentMonthStart = new Date();
        currentMonthStart.setDate(1);
        currentMonthStart.setHours(0, 0, 0, 0);

        const currentMonthEnd = new Date(currentMonthStart);
        currentMonthEnd.setMonth(currentMonthEnd.getMonth() + 1);

        const used = await tx.usage.countUsageInPeriod(
          membershipId,
          serviceId,
          currentMonthStart,
          currentMonthEnd,
        );

        const limit = tierService?.quotaPerMonth ?? null;
        const isUnlimited = limit === null;
        const remaining = isUnlimited ? null : Math.max(0, limit - used);

        return { used, limit, remaining, isUnlimited };
      },
    );
  }
}
