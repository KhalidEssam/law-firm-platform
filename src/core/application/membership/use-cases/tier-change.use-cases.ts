import { major, units, roundRatio } from '../../../domain/payments/amount';
import { Membership } from '../../../domain/membership/entities/membership.entity';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import {
  MembershipAccessPolicy,
  requireMembershipStaff,
} from '../policies/membership-access.policy';
// ============================================
// TIER CHANGE USE CASES (UPGRADE/DOWNGRADE)
// core/application/membership/use-cases/tier-change.use-cases.ts
// ============================================

import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  MembershipChangeLog,
  MembershipChangeReason,
} from '../../../domain/membership/entities/membership-change-log.entity';
import { type IMembershipChangeLogRepository } from '../ports/repository';

// ============================================
// DTOs
// ============================================

export interface ChangeTierDto {
  membershipId: string;
  newTierId: number;
  reason?: string;
  applyImmediately?: boolean; // If false, applies at end of current billing period
}

export interface TierChangeResult {
  membershipId: string;
  oldTierId: number;
  newTierId: number;
  effectiveDate: Date;
  proratedAmount?: number;
  changeLogId: string;
}

export interface MembershipChangeLogResponseDto {
  id: string;
  membershipId: string;
  oldTierId: number | null;
  newTierId: number | null;
  reason: string | null;
  changedAt: Date;
  description: string;
}

// ============================================
// CHANGE MEMBERSHIP TIER USE CASE (UPGRADE/DOWNGRADE)
// ============================================

@Injectable()
export class ChangeMembershipTierUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    dto: ChangeTierDto,
    direction?: 'upgrade' | 'downgrade',
  ): Promise<TierChangeResult> {
    return this.access.run(
      actor,
      dto.membershipId,
      'changeTier',
      async (tx, membership) => {
        if (!membership.isActive) {
          throw new BadRequestException(
            'Cannot change tier on inactive membership',
          );
        }

        // Check if same tier
        if (membership.tierId === dto.newTierId) {
          throw new BadRequestException('New tier is the same as current tier');
        }

        // Get old and new tiers
        const oldTier = await tx.tiers.findById(membership.tierId);
        const newTier = await tx.tiers.findById(dto.newTierId);

        if (!newTier) {
          throw new NotFoundException('New tier not found');
        }

        if (!newTier.canBeSubscribed()) {
          throw new BadRequestException(
            'New tier is not available for subscription',
          );
        }

        if (oldTier && oldTier.price.currency !== newTier.price.currency)
          throw new BadRequestException('Cross-currency tier change');
        this.access.requireEntitlement(newTier.price.amount);
        // Determine if upgrade or downgrade
        if (
          direction &&
          (!oldTier ||
            (direction === 'upgrade'
              ? newTier.price.amount <= oldTier.price.amount
              : newTier.price.amount >= oldTier.price.amount))
        )
          throw new BadRequestException('Invalid tier change direction');
        const isUpgrade = newTier.price.amount > (oldTier?.price.amount || 0);
        const changeReason = isUpgrade
          ? MembershipChangeReason.UPGRADE
          : MembershipChangeReason.DOWNGRADE;

        // Calculate prorated amount (simplified - in real world you'd want more complex logic)
        let proratedAmount: number | undefined;
        if (dto.applyImmediately !== false && oldTier && membership.endDate) {
          const now = new Date();
          const remainingDays = Math.ceil(
            (membership.endDate.getTime() - now.getTime()) /
              (1000 * 60 * 60 * 24),
          );
          const totalDays = Math.ceil(
            (membership.endDate.getTime() - membership.startDate.getTime()) /
              (1000 * 60 * 60 * 24),
          );

          if (totalDays > 0 && remainingDays > 0) {
            const delta =
              units(newTier.price.amount) - units(oldTier.price.amount);
            proratedAmount = major(
              roundRatio(delta * BigInt(remainingDays), BigInt(totalDays)),
            );
          }
        }

        // Create change log
        const changeLog = MembershipChangeLog.create({
          membershipId: dto.membershipId,
          oldTierId: membership.tierId,
          newTierId: dto.newTierId,
          reason: dto.reason || changeReason,
          changedBy: actor.userId,
          metadata: {
            proratedAmount,
            applyImmediately: dto.applyImmediately !== false,
          },
        });

        await tx.changes.create(changeLog);

        await tx.memberships.update(
          Membership.rehydrate({ ...membership, tierId: dto.newTierId }),
        );

        return {
          membershipId: dto.membershipId,
          oldTierId: membership.tierId,
          newTierId: dto.newTierId,
          effectiveDate: new Date(),
          proratedAmount:
            proratedAmount && proratedAmount > 0 ? proratedAmount : undefined,
          changeLogId: changeLog.id,
        };
      },
    );
  }
}

// ============================================
// UPGRADE MEMBERSHIP USE CASE (CONVENIENCE)
// ============================================

@Injectable()
export class UpgradeMembershipUseCase {
  constructor(private readonly changeTier: ChangeMembershipTierUseCase) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    newTierId: number,
  ): Promise<TierChangeResult> {
    return this.changeTier.execute(
      actor,
      {
        membershipId,
        newTierId,
        reason: MembershipChangeReason.UPGRADE,
        applyImmediately: true,
      },
      'upgrade',
    );
  }
}

// ============================================
// DOWNGRADE MEMBERSHIP USE CASE (CONVENIENCE)
// ============================================

@Injectable()
export class DowngradeMembershipUseCase {
  constructor(private readonly changeTier: ChangeMembershipTierUseCase) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    newTierId: number,
  ): Promise<TierChangeResult> {
    return this.changeTier.execute(
      actor,
      {
        membershipId,
        newTierId,
        reason: MembershipChangeReason.DOWNGRADE,
        applyImmediately: true,
      },
      'downgrade',
    );
  }
}

// ============================================
// GET MEMBERSHIP CHANGE HISTORY USE CASE
// ============================================

@Injectable()
export class GetMembershipChangeHistoryUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
    options?: { limit?: number; offset?: number; orderBy?: 'asc' | 'desc' },
  ): Promise<MembershipChangeLog[]> {
    return this.access.run(actor, membershipId, 'read', async (tx) => {
      return await tx.changes.findByMembershipId(membershipId, options);
    });
  }
}

// ============================================
// GET LATEST MEMBERSHIP CHANGE USE CASE
// ============================================

@Injectable()
export class GetLatestMembershipChangeUseCase {
  constructor(private readonly access: MembershipAccessPolicy) {}

  async execute(
    actor: AuthorizationActor,
    membershipId: string,
  ): Promise<MembershipChangeLog | null> {
    return this.access.run(actor, membershipId, 'read', async (tx) => {
      return await tx.changes.getLatestChange(membershipId);
    });
  }
}

// ============================================
// GET TIER CHANGE STATISTICS USE CASE
// ============================================

@Injectable()
export class GetTierChangeStatisticsUseCase {
  constructor(
    @Inject('IMembershipChangeLogRepository')
    private readonly changeLogRepo: IMembershipChangeLogRepository,
  ) {}

  async execute(
    actor: AuthorizationActor,
    startDate: Date,
    endDate: Date,
  ): Promise<{
    upgrades: number;
    downgrades: number;
    cancellations: number;
    reactivations: number;
    total: number;
  }> {
    requireMembershipStaff(actor, 'read:statistics');
    if (!(startDate <= endDate))
      throw new BadRequestException(
        'Provide a valid startDate and endDate in order',
      );
    const stats = await this.changeLogRepo.getTierChangeStats(
      startDate,
      endDate,
    );
    return {
      ...stats,
      total:
        stats.upgrades +
        stats.downgrades +
        stats.cancellations +
        stats.reactivations,
    };
  }
}
