import type { AuthorizationActor } from '../../auth/authorization-actor';
import { BillingAccessPolicy, selfId } from '../policies/billing-access.policy';
import { requireMatter } from '../policies/billing-ownership.policy';
// ============================================
// DISPUTE USE CASES
// src/core/application/billing/use-cases/dispute.use-cases.ts
// ============================================

import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Dispute } from '../../../domain/billing/entities/dispute.entity';
import { DisputeStatusEnum } from '../../../domain/billing/value-objects/dispute-status.vo';
import {
  Priority,
  PriorityEnum,
} from '../../../domain/billing/value-objects/priority.vo';
import {
  DisputeListOptions,
  DisputeStatistics,
} from '../../../domain/billing/ports/dispute.repository';

import {
  CreateDisputeDto,
  EscalateDisputeDto,
  ResolveDisputeDto,
  UpdateDisputePriorityDto,
  AddDisputeEvidenceDto,
  ListDisputesQueryDto,
} from '../dto/dispute.dto';

// ============================================
// CREATE DISPUTE
// ============================================
@Injectable()
export class CreateDisputeUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    dto: CreateDisputeDto,
  ): Promise<Dispute> {
    return this.access.write(actor, 'dispute.create', async (db) => {
      const userId = selfId(actor, dto.userId);
      const { kind, id } = await requireMatter(db, dto, userId, true);
      if (await db.disputes.hasActiveDispute(kind, id))
        throw new ConflictException(
          'An active dispute already exists for this entity',
        );
      const dispute = Dispute.create({
        userId,
        reason: dto.reason,
        description: dto.description,
        relatedEntity: {
          consultationId: dto.consultationId,
          legalOpinionId: dto.legalOpinionId,
          serviceRequestId: dto.serviceRequestId,
          litigationCaseId: dto.litigationCaseId,
        },
        evidence: dto.evidence,
        priority: dto.priority
          ? Priority.create(dto.priority)
          : Priority.normal(),
      });

      return await db.disputes.create(dispute);
    });
  }
}

// ============================================
// GET DISPUTE BY ID
// ============================================
@Injectable()
export class GetDisputeByIdUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<Dispute> {
    const { db, ownerId } = this.access.read(actor, 'disputes');
    const dispute = await db.disputes.findById(id, ownerId);
    if (!dispute) {
      throw new NotFoundException();
    }
    return dispute;
  }
}

// ============================================
// LIST DISPUTES
// ============================================
@Injectable()
export class ListDisputesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    query: ListDisputesQueryDto,
  ): Promise<{
    disputes: Dispute[];
    total: number;
  }> {
    const db = this.access.staffRead(actor, 'disputes');
    const options: DisputeListOptions = {
      userId: query.userId,
      status: query.status as DisputeStatusEnum,
      priority: query.priority as PriorityEnum,
      resolvedBy: query.resolvedBy,
      escalatedTo: query.escalatedTo,
      consultationId: query.consultationId,
      legalOpinionId: query.legalOpinionId,
      serviceRequestId: query.serviceRequestId,
      litigationCaseId: query.litigationCaseId,
      fromDate: query.fromDate ? new Date(query.fromDate) : undefined,
      toDate: query.toDate ? new Date(query.toDate) : undefined,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      orderBy: query.orderBy as
        | 'createdAt'
        | 'priority'
        | 'resolvedAt'
        | 'escalatedAt',
      orderDir: query.orderDir as 'asc' | 'desc',
    };

    const [disputes, total] = await Promise.all([
      db.disputes.list(options),
      db.disputes.count(options),
    ]);

    return { disputes, total };
  }
}

// ============================================
// GET USER DISPUTES
// ============================================
@Injectable()
export class GetUserDisputesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, userId: string): Promise<Dispute[]> {
    const db = this.access.userRead(actor, 'disputes', userId);
    return await db.disputes.findByUserId(userId);
  }
}

// ============================================
// START DISPUTE REVIEW
// ============================================
@Injectable()
export class StartDisputeReviewUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<Dispute> {
    return this.access.write(actor, 'dispute.review', async (db) => {
      const dispute = await db.disputes.findById(id);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      if (!dispute.status.canBeReviewed()) {
        throw new ConflictException(
          `Cannot start review. Current status: ${dispute.status.getValue()}`,
        );
      }

      const updatedDispute = dispute.startReview();
      return await db.disputes.update(updatedDispute);
    });
  }
}

// ============================================
// ESCALATE DISPUTE (Uses UoW for consistency)
// ============================================
@Injectable()
export class EscalateDisputeUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: EscalateDisputeDto,
  ): Promise<Dispute> {
    return this.access.write(actor, 'dispute.escalate', async (db) => {
      const dispute = await db.disputes.findById(id);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      if (!dispute.status.canBeEscalated()) {
        throw new ConflictException(
          `Cannot escalate dispute. Current status: ${dispute.status.getValue()}`,
        );
      }

      const updatedDispute = dispute.escalate({
        escalatedTo: dto.escalatedTo,
      });

      return await db.disputes.update(updatedDispute);
    });
  }
}

// ============================================
// RESOLVE DISPUTE (Uses UoW for ACID guarantees)
// ============================================
@Injectable()
export class ResolveDisputeUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ResolveDisputeDto,
  ): Promise<Dispute> {
    return this.access.write(actor, 'dispute.resolve', async (db) => {
      const dispute = await db.disputes.findById(id);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      if (!dispute.status.canBeResolved()) {
        throw new ConflictException(
          `Cannot resolve dispute. Current status: ${dispute.status.getValue()}`,
        );
      }

      const updatedDispute = dispute.resolve({
        resolvedBy: actor.userId,
        resolution: dto.resolution,
      });

      return await db.disputes.update(updatedDispute);
    });
  }
}

// ============================================
// CLOSE DISPUTE (Uses UoW for consistency)
// ============================================
@Injectable()
export class CloseDisputeUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<Dispute> {
    return this.access.write(actor, 'dispute.close', async (db) => {
      const dispute = await db.disputes.findById(id);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      if (!dispute.status.canBeClosed()) {
        throw new ConflictException(
          `Cannot close dispute. Current status: ${dispute.status.getValue()}`,
        );
      }

      const updatedDispute = dispute.close();
      return await db.disputes.update(updatedDispute);
    });
  }
}

// ============================================
// UPDATE DISPUTE PRIORITY
// ============================================
@Injectable()
export class UpdateDisputePriorityUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: UpdateDisputePriorityDto,
  ): Promise<Dispute> {
    return this.access.write(actor, 'dispute.priority', async (db) => {
      const dispute = await db.disputes.findById(id);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      if (dispute.status.isFinal()) {
        throw new ConflictException(
          'Cannot update priority of a finalized dispute',
        );
      }

      const newPriority = Priority.create(dto.priority);
      const updatedDispute = dispute.updatePriority(newPriority);

      return await db.disputes.update(updatedDispute);
    });
  }
}

// ============================================
// ADD DISPUTE EVIDENCE
// ============================================
@Injectable()
export class AddDisputeEvidenceUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: AddDisputeEvidenceDto,
  ): Promise<Dispute> {
    return this.access.write(actor, 'dispute.evidence', async (db, ownerId) => {
      const dispute = await db.disputes.findById(id, ownerId);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      if (dispute.status.isFinal()) {
        throw new ConflictException(
          'Cannot add evidence to a finalized dispute',
        );
      }

      const updatedDispute = dispute.addEvidence(dto.evidence);
      return await db.disputes.update(updatedDispute);
    });
  }
}

// ============================================
// GET OPEN DISPUTES
// ============================================
@Injectable()
export class GetOpenDisputesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Dispute[]> {
    const db = this.access.staffRead(actor, 'disputes');
    return await db.disputes.findOpenDisputes();
  }
}

// ============================================
// GET ACTIVE DISPUTES
// ============================================
@Injectable()
export class GetActiveDisputesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Dispute[]> {
    const db = this.access.staffRead(actor, 'disputes');
    return await db.disputes.findActiveDisputes();
  }
}

// ============================================
// GET ESCALATED DISPUTES
// ============================================
@Injectable()
export class GetEscalatedDisputesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Dispute[]> {
    const db = this.access.staffRead(actor, 'disputes');
    return await db.disputes.findEscalatedDisputes();
  }
}

// ============================================
// GET HIGH PRIORITY DISPUTES
// ============================================
@Injectable()
export class GetHighPriorityDisputesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Dispute[]> {
    const db = this.access.staffRead(actor, 'disputes');
    return await db.disputes.findHighPriorityDisputes();
  }
}

// ============================================
// GET DISPUTES REQUIRING ATTENTION
// ============================================
@Injectable()
export class GetDisputesRequiringAttentionUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Dispute[]> {
    const db = this.access.staffRead(actor, 'disputes');
    return await db.disputes.findDisputesRequiringAttention();
  }
}

// ============================================
// GET DISPUTE STATISTICS
// ============================================
@Injectable()
export class GetDisputeStatisticsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    fromDate?: Date,
    toDate?: Date,
  ): Promise<DisputeStatistics> {
    const db = this.access.staffRead(actor, 'disputes');
    return await db.disputes.getStatistics(fromDate, toDate);
  }
}

// ============================================
// DELETE DISPUTE
// ============================================
@Injectable()
export class DeleteDisputeUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<void> {
    await this.access.write(actor, 'dispute.delete', async (db) => {
      const dispute = await db.disputes.findById(id);
      if (!dispute) throw new NotFoundException();
      await requireMatter(db, dispute, dispute.userId);

      // Only allow deleting closed disputes
      if (!dispute.status.isClosed()) {
        throw new ConflictException('Only closed disputes can be deleted');
      }

      await db.disputes.delete(id);
      return { id };
    });
  }
}
