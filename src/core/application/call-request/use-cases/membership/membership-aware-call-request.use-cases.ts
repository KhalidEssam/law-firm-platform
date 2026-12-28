import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { requireCallCreator } from '../../call-request-access.policy';
// ============================================
// MEMBERSHIP-AWARE CALL REQUEST USE CASES
// Wraps call request use cases with membership validation
// src/core/application/call-request/use-cases/membership/membership-aware-call-request.use-cases.ts
// ============================================

import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import {
  MembershipIntegrationService,
  ServiceType,
} from '../../../membership/services/membership-integration.service';
import { CreateCallRequestUseCase } from '../request/create-call-request.use-case';
import { EndCallUseCase } from '../session/end-call.use-case';

import { CreateCallRequestDto } from '../../dto/call-request.dto';

// ============================================
// CREATE CALL REQUEST WITH MEMBERSHIP CHECK
// ============================================

export interface CreateCallRequestWithMembershipResult {
  callRequest: Awaited<ReturnType<CreateCallRequestUseCase['execute']>>;
  membershipInfo?: {
    membershipId: string;
    tierName: string | null;
    quotaRemaining: number | null;
    isUnlimited: boolean;
  };
}

@Injectable()
export class CreateCallRequestWithMembershipUseCase {
  constructor(
    private readonly membershipService: MembershipIntegrationService,
    private readonly createCallRequestUseCase: CreateCallRequestUseCase,
  ) {}

  async execute(
    actor: AuthorizationActor,
    dto: CreateCallRequestDto,
  ): Promise<CreateCallRequestWithMembershipResult> {
    requireCallCreator(actor);
    const validation =
      await this.membershipService.validateMembershipForService(
        actor.userId,
        ServiceType.CALL,
      );
    if (!validation.isValid)
      throw new BadRequestException(
        validation.errorMessage || 'Call membership required',
      );
    const callRequest = await this.createCallRequestUseCase.execute(actor, dto);
    return {
      callRequest,
      membershipInfo: validation.membershipId
        ? {
            membershipId: validation.membershipId,
            tierName: validation.tierName,
            quotaRemaining: validation.quotaRemaining,
            isUnlimited: validation.isUnlimited,
          }
        : undefined,
    };
  }
}

// ============================================
// END CALL WITH USAGE TRACKING
// Records actual call minutes used against quota
// ============================================

export interface EndCallWithUsageResult {
  callRequest: Awaited<ReturnType<EndCallUseCase['execute']>>;
  usageRecorded: boolean;
  minutesUsed: number;
  quotaRemaining: number | null;
}

@Injectable()
export class EndCallWithUsageTrackingUseCase {
  private readonly logger = new Logger(EndCallWithUsageTrackingUseCase.name);

  constructor(
    private readonly membershipService: MembershipIntegrationService,
    private readonly endCallUseCase: EndCallUseCase,
  ) {}

  async execute(
    actor: AuthorizationActor,
    callRequestId: string,
    recordingUrl?: string,
  ): Promise<EndCallWithUsageResult> {
    // 1. End the call
    const callRequest = await this.endCallUseCase.execute(
      actor,
      callRequestId,
      {
        recordingUrl,
      },
    );

    let usageRecorded = false;
    let quotaRemaining: number | null = null;

    // 2. Calculate minutes used
    const minutesUsed = callRequest.actualDuration ?? 0;

    // 3. Record usage against quota
    if (minutesUsed > 0) {
      try {
        const result = await this.membershipService.recordServiceUsage({
          userId: callRequest.subscriberId,
          serviceType: ServiceType.CALL,
          requestId: callRequest.id,
          chargedAmount: 0, // Call minutes are counted, not charged per minute typically
        });

        usageRecorded = true;
        quotaRemaining = result.quotaRemaining;
      } catch (error) {
        this.logger.error('Failed to record call usage:', error);
      }
    }

    return {
      callRequest,
      usageRecorded,
      minutesUsed,
      quotaRemaining,
    };
  }
}

// ============================================
// CHECK CALL QUOTA
// ============================================

@Injectable()
export class CheckCallQuotaUseCase {
  constructor(
    private readonly membershipService: MembershipIntegrationService,
  ) {}

  async execute(actor: AuthorizationActor): Promise<{
    canCreate: boolean;
    minutesUsed: number;
    minutesLimit: number | null;
    minutesRemaining: number | null;
    isUnlimited: boolean;
    membershipTier: string | null;
    errorMessage?: string;
  }> {
    requireCallCreator(actor);
    const userId = actor.userId;

    const validation =
      await this.membershipService.validateMembershipForService(
        userId,
        ServiceType.CALL,
      );

    return {
      canCreate: validation.isValid,
      minutesUsed: validation.quotaUsed,
      minutesLimit: validation.quotaLimit,
      minutesRemaining: validation.quotaRemaining,
      isUnlimited: validation.isUnlimited,
      membershipTier: validation.tierName,
      errorMessage: validation.errorMessage,
    };
  }
}
