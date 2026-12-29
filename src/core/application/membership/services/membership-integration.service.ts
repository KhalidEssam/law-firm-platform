// ============================================
// MEMBERSHIP INTEGRATION SERVICE
// Provides cross-module integration for quota checking and service usage tracking
// src/core/application/membership/services/membership-integration.service.ts
// ============================================

import { ForbiddenException } from '@nestjs/common';
import {
  MEMBERSHIP_UNIT_OF_WORK,
  type IMembershipUnitOfWork,
} from '../../../domain/membership/ports/membership.uow';
import { serviceCodes } from '../entitlements/membership-quota';
import {
  Injectable,
  Inject,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { QuotaResource } from '../../../domain/membership/value-objects/quota-resource.vo';
import {
  type IMembershipRepository,
  type IMembershipTierRepository,
  type IServiceUsageRepository,
  // type ITierServiceRepository,
} from '../ports/repository';
import { ServiceUsage } from '../../../domain/membership/entities/service-usage.entity';

// ============================================
// SERVICE TYPES
// ============================================
export enum ServiceType {
  CONSULTATION = 'consultation',
  LEGAL_OPINION = 'legal_opinion',
  LITIGATION = 'litigation',
  CALL = 'call',
  SERVICE_REQUEST = 'service_request',
}

// Map service types to quota resources
const SERVICE_TO_QUOTA: Record<ServiceType, QuotaResource> = {
  [ServiceType.CONSULTATION]: QuotaResource.CONSULTATIONS,
  [ServiceType.LEGAL_OPINION]: QuotaResource.OPINIONS,
  [ServiceType.LITIGATION]: QuotaResource.CASES,
  [ServiceType.CALL]: QuotaResource.CALL_MINUTES,
  [ServiceType.SERVICE_REQUEST]: QuotaResource.SERVICES,
};

// ============================================
// DTOs
// ============================================
export interface MembershipValidationResult {
  isValid: boolean;
  membershipId: string | null;
  tierId: number | null;
  tierName: string | null;
  hasQuota: boolean;
  quotaRemaining: number | null;
  quotaLimit: number | null;
  quotaUsed: number;
  isUnlimited: boolean;
  errorMessage?: string;
}

export interface RecordUsageDto {
  userId: string;
  serviceType: ServiceType;
  requestId: string;
  chargedAmount?: number;
  currency?: string;
}

export interface UsageRecordResult {
  serviceUsageId: string;
  membershipId: string;
  quotaRemaining: number | null;
  wasCharged: boolean;
  chargedAmount: number;
}

// ============================================
// MEMBERSHIP INTEGRATION SERVICE
// ============================================

@Injectable()
export class MembershipIntegrationService {
  constructor(
    @Inject('IMembershipRepository')
    private readonly membershipRepo: IMembershipRepository,
    @Inject('IMembershipTierRepository')
    private readonly tierRepo: IMembershipTierRepository,
    @Inject(MEMBERSHIP_UNIT_OF_WORK)
    private readonly store: IMembershipUnitOfWork,
    @Inject('IServiceUsageRepository')
    private readonly serviceUsageRepo: IServiceUsageRepository,
    // @Inject('ITierServiceRepository')
    // private readonly tierServiceRepo: ITierServiceRepository,
  ) {}

  // ============================================
  // VALIDATE MEMBERSHIP FOR SERVICE
  // Check if user can use a service based on membership and quota
  // ============================================
  async validateMembershipForService(
    userId: string,
    serviceType: ServiceType,
  ): Promise<MembershipValidationResult> {
    // 1. Find active membership
    const membership = await this.membershipRepo.findActiveByUserId(userId);

    if (!membership) {
      return {
        isValid: false,
        membershipId: null,
        tierId: null,
        tierName: null,
        hasQuota: false,
        quotaRemaining: null,
        quotaLimit: null,
        quotaUsed: 0,
        isUnlimited: false,
        errorMessage:
          'No active membership found. Please subscribe to a membership plan.',
      };
    }

    if (!membership.isActive) {
      return {
        isValid: false,
        membershipId: membership.id,
        tierId: membership.tierId,
        tierName: null,
        hasQuota: false,
        quotaRemaining: null,
        quotaLimit: null,
        quotaUsed: 0,
        isUnlimited: false,
        errorMessage:
          'Your membership is not active. Please renew your subscription.',
      };
    }

    // Check if membership is expired
    if (membership.endDate && membership.endDate < new Date()) {
      return {
        isValid: false,
        membershipId: membership.id,
        tierId: membership.tierId,
        tierName: null,
        hasQuota: false,
        quotaRemaining: null,
        quotaLimit: null,
        quotaUsed: 0,
        isUnlimited: false,
        errorMessage:
          'Your membership has expired. Please renew your subscription.',
      };
    }

    // 2. Get tier details
    const tier = await this.tierRepo.findById(membership.tierId);
    if (!tier) {
      return {
        isValid: false,
        membershipId: membership.id,
        tierId: membership.tierId,
        tierName: null,
        hasQuota: false,
        quotaRemaining: null,
        quotaLimit: null,
        quotaUsed: 0,
        isUnlimited: false,
        errorMessage: 'Membership tier configuration not found.',
      };
    }

    // 3. Get quota information
    const balance = await this.store
      .transaction((tx) =>
        tx.window(membership.id, {
          code: serviceCodes[SERVICE_TO_QUOTA[serviceType]],
        }),
      )
      .catch((err: unknown) => {
        if (err instanceof ForbiddenException) return null;
        throw err;
      });
    const allowed =
      !!balance && (balance.remaining === null || balance.remaining > 0);
    return {
      isValid: allowed,
      membershipId: membership.id,
      tierId: tier.id,
      tierName: tier.name,
      hasQuota: allowed,
      quotaRemaining: balance ? balance.remaining : 0,
      quotaLimit: balance ? balance.limit : 0,
      quotaUsed: balance?.used ?? 0,
      isUnlimited: balance?.isUnlimited ?? false,
      errorMessage: allowed ? undefined : 'Service excluded or quota exhausted',
    };
  }

  // ============================================
  // RECORD SERVICE USAGE
  // Record when a service is consumed and update quota
  // ============================================
  async recordServiceUsage(dto: RecordUsageDto): Promise<UsageRecordResult> {
    // 1. Find active membership
    const membership = await this.membershipRepo.findActiveByUserId(dto.userId);
    if (!membership) {
      throw new NotFoundException('No active membership found for user');
    }

    // 2. Get tier for pricing info
    return this.store.transaction(async (tx) => {
      const current = await tx.lockMembership(membership.id, dto.userId, true);
      if (!current?.isActive || !dto.requestId) throw new ForbiddenException();
      const requestTypeMap: Record<
        ServiceType,
        'consultation' | 'legal_opinion' | 'service' | 'litigation' | 'call'
      > = {
        [ServiceType.CONSULTATION]: 'consultation',
        [ServiceType.LEGAL_OPINION]: 'legal_opinion',
        [ServiceType.LITIGATION]: 'litigation',
        [ServiceType.CALL]: 'call',
        [ServiceType.SERVICE_REQUEST]: 'service',
      };

      const alreadyRecorded = await tx.usage.hasUsageForRequest(
        requestTypeMap[dto.serviceType],
        dto.requestId,
      );

      if (alreadyRecorded) {
        throw new BadRequestException(
          'Service usage already recorded for this request',
        );
      }

      // 4. Calculate period dates
      const balance = await tx.window(
        membership.id,
        { code: serviceCodes[SERVICE_TO_QUOTA[dto.serviceType]] },
        1,
      );
      if (!balance) throw new ForbiddenException();
      const {
        startsAt: periodStart,
        endsAt: periodEnd,
        remaining: quotaRemaining,
      } = balance;
      const serviceUsageData: Parameters<typeof ServiceUsage.create>[0] = {
        membershipId: membership.id,
        serviceId: balance.serviceId,
        periodStart,
        periodEnd,
        chargedAmount: dto.chargedAmount || 0,
        currency: dto.currency || 'EGP',
      };

      // Set the appropriate request ID
      switch (dto.serviceType) {
        case ServiceType.CONSULTATION:
          serviceUsageData.consultationId = dto.requestId;
          break;
        case ServiceType.LEGAL_OPINION:
          serviceUsageData.legalOpinionId = dto.requestId;
          break;
        case ServiceType.LITIGATION:
          serviceUsageData.litigationCaseId = dto.requestId;
          break;
        case ServiceType.CALL:
          serviceUsageData.callRequestId = dto.requestId;
          break;
        case ServiceType.SERVICE_REQUEST:
          serviceUsageData.serviceRequestId = dto.requestId;
          break;
      }

      if (
        !(await tx.ownsUsageReferences(dto.userId, {
          consultationId: serviceUsageData.consultationId ?? undefined,
          legalOpinionId: serviceUsageData.legalOpinionId ?? undefined,
          litigationCaseId: serviceUsageData.litigationCaseId ?? undefined,
          callRequestId: serviceUsageData.callRequestId ?? undefined,
          serviceRequestId: serviceUsageData.serviceRequestId ?? undefined,
        }))
      )
        throw new ForbiddenException();
      const serviceUsage = ServiceUsage.create(serviceUsageData);

      // 6. Save usage record
      const savedUsage = await tx.usage.create(serviceUsage);
      return {
        serviceUsageId: savedUsage.id,
        membershipId: membership.id,
        quotaRemaining,
        wasCharged: (dto.chargedAmount || 0) > 0,
        chargedAmount: dto.chargedAmount || 0,
      };
    });
  }

  // ============================================
  // GET MEMBERSHIP STATUS
  // Quick check of user's membership status
  // ============================================
  async getMembershipStatus(userId: string): Promise<{
    hasMembership: boolean;
    isActive: boolean;
    membershipId: string | null;
    tierName: string | null;
    expiresAt: Date | null;
    daysUntilExpiry: number | null;
  }> {
    const membership = await this.membershipRepo.findActiveByUserId(userId);

    if (!membership) {
      return {
        hasMembership: false,
        isActive: false,
        membershipId: null,
        tierName: null,
        expiresAt: null,
        daysUntilExpiry: null,
      };
    }

    const tier = await this.tierRepo.findById(membership.tierId);
    const now = new Date();
    const daysUntilExpiry = membership.endDate
      ? Math.ceil(
          (membership.endDate.getTime() - now.getTime()) /
            (1000 * 60 * 60 * 24),
        )
      : null;

    return {
      hasMembership: true,
      isActive:
        membership.isActive &&
        (!membership.endDate || membership.endDate > now),
      membershipId: membership.id,
      tierName: tier?.name ?? null,
      expiresAt: membership.endDate ?? null,
      daysUntilExpiry,
    };
  }

  // ============================================
  // GET QUOTA SUMMARY
  // Get all quota information for a user
  // ============================================
  async getQuotaSummary(userId: string): Promise<{
    membershipId: string;
    tierName: string;
    quotas: {
      serviceType: ServiceType;
      used: number;
      limit: number | null;
      remaining: number | null;
      isUnlimited: boolean;
    }[];
  } | null> {
    const membership = await this.membershipRepo.findActiveByUserId(userId);
    if (!membership) {
      return null;
    }

    const tier = await this.tierRepo.findById(membership.tierId);
    if (!tier) {
      return null;
    }

    const quotas = await Promise.all(
      Object.values(ServiceType).map(async (serviceType) => {
        const result = await this.validateMembershipForService(
          userId,
          serviceType,
        );
        return {
          serviceType,
          used: result.quotaUsed,
          limit: result.quotaLimit,
          remaining: result.quotaRemaining,
          isUnlimited: result.isUnlimited,
        };
      }),
    );
    return { membershipId: membership.id, tierName: tier.name, quotas };
  }

  // ============================================
  // CHECK CAN USE SERVICE (Simple boolean check)
  // ============================================
  async canUseService(
    userId: string,
    serviceType: ServiceType,
  ): Promise<boolean> {
    const validation = await this.validateMembershipForService(
      userId,
      serviceType,
    );
    return validation.isValid;
  }

  // ============================================
  // GET UNBILLED USAGE FOR BILLING
  // ============================================
  async getUnbilledUsage(membershipId: string): Promise<ServiceUsage[]> {
    return await this.serviceUsageRepo.getUnbilledUsage(membershipId);
  }

  // ============================================
  // MARK USAGE AS BILLED
  // ============================================
  async markUsageAsBilled(
    usageId: string,
    amount: number,
    currency: string,
  ): Promise<ServiceUsage> {
    return await this.serviceUsageRepo.markAsBilled(usageId, amount, currency);
  }
}
