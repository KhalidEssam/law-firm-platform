import {
  type AuthorizationActor,
  requirePermission,
} from '../../auth/authorization-actor';
import type { CreateCaseDto } from '../litigation.dtos';
// ============================================
// MEMBERSHIP-AWARE LITIGATION USE CASES
// Wraps litigation use cases with membership validation
// ============================================

import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import {
  MembershipIntegrationService,
  ServiceType,
} from '../../membership/services/membership-integration.service';
import {
  CreateLitigationCaseUseCase,
  CloseCaseUseCase,
} from './litigation-case.use-cases';

// ============================================
// CREATE LITIGATION CASE WITH MEMBERSHIP CHECK
// ============================================

@Injectable()
export class CreateLitigationWithMembershipUseCase {
  private readonly logger = new Logger(
    CreateLitigationWithMembershipUseCase.name,
  );

  constructor(
    private readonly membershipService: MembershipIntegrationService,
    private readonly createLitigationUseCase: CreateLitigationCaseUseCase,
  ) {}

  async execute(actor: AuthorizationActor, input: CreateCaseDto) {
    requirePermission(actor, ['subscriber'], 'case:create');
    // 1. Validate membership and quota
    const validation =
      await this.membershipService.validateMembershipForService(
        actor.userId,
        ServiceType.LITIGATION,
      );

    if (!validation.isValid) {
      throw new BadRequestException(
        validation.errorMessage ||
          'Cannot create litigation case: membership validation failed',
      );
    }

    // 2. Create the litigation case using injected use case
    const litigationCase = await this.createLitigationUseCase.execute(
      actor,
      input,
    );

    // 3. Record the service usage
    try {
      await this.membershipService.recordServiceUsage({
        userId: actor.userId,
        serviceType: ServiceType.LITIGATION,
        requestId: litigationCase.id,
      });
    } catch (error: unknown) {
      // Log error but don't fail the request
      this.logger.error(
        'Failed to record service usage',
        error instanceof Error ? error.stack : String(error),
      );
    }

    // 4. Return case with membership info
    return {
      ...litigationCase,
      membershipInfo: {
        membershipId: validation.membershipId!,
        tierName: validation.tierName,
        quotaRemaining:
          validation.quotaRemaining !== null
            ? validation.quotaRemaining - 1
            : null,
        isUnlimited: validation.isUnlimited,
      },
    };
  }
}

// ============================================
// CHECK LITIGATION QUOTA
// ============================================

@Injectable()
export class CheckLitigationQuotaUseCase {
  constructor(
    private readonly membershipService: MembershipIntegrationService,
  ) {}

  async execute(actor: AuthorizationActor) {
    requirePermission(actor, ['subscriber'], 'case:create');
    const userId = actor.userId;
    const validation =
      await this.membershipService.validateMembershipForService(
        userId,
        ServiceType.LITIGATION,
      );

    return {
      canCreate: validation.isValid,
      quotaUsed: validation.quotaUsed,
      quotaLimit: validation.quotaLimit,
      quotaRemaining: validation.quotaRemaining,
      isUnlimited: validation.isUnlimited,
      membershipTier: validation.tierName,
      errorMessage: validation.errorMessage,
    };
  }
}

// ============================================
// CLOSE LITIGATION WITH USAGE TRACKING
// ============================================

@Injectable()
export class CloseLitigationWithUsageTrackingUseCase {
  private readonly logger = new Logger(
    CloseLitigationWithUsageTrackingUseCase.name,
  );

  constructor(
    private readonly membershipService: MembershipIntegrationService,
    private readonly closeCaseUseCase: CloseCaseUseCase,
  ) {}

  async execute(actor: AuthorizationActor, caseId: string) {
    requirePermission(actor, ['platform', 'admin'], 'update:service-usage');
    const closedCase = await this.closeCaseUseCase.execute(actor, caseId, {});
    const { subscriberId, quoteAmount } = closedCase;
    if (quoteAmount) {
      try {
        // Get membership for this user
        const status =
          await this.membershipService.getMembershipStatus(subscriberId);
        if (status.membershipId) {
          const unbilledUsage = await this.membershipService.getUnbilledUsage(
            status.membershipId,
          );
          const usageForCase = unbilledUsage.find(
            (u) => u.litigationCaseId === caseId,
          );
          if (usageForCase) {
            await this.membershipService.markUsageAsBilled(
              usageForCase.id,
              quoteAmount.amount,
              quoteAmount.currency,
            );
          }
        }
      } catch (error: unknown) {
        this.logger.error(
          'Failed to update usage billing',
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    return closedCase;
  }
}
