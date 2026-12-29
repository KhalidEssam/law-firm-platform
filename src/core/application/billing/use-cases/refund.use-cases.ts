import type { AuthorizationActor } from '../../auth/authorization-actor';
import { BillingAccessPolicy } from '../policies/billing-access.policy';
import { RefundService } from '../refunds/refund.service';
import type { Refund as Row } from '@prisma/client';
function present(row: Row) {
  return Refund.rehydrate({
    ...row,
    transactionLogId: row.transactionLogId ?? undefined,
    paymentId: row.paymentId ?? undefined,
    reviewedBy: row.reviewedBy ?? undefined,
    reviewedAt: row.reviewedAt ?? undefined,
    reviewNotes: row.reviewNotes ?? undefined,
    processedAt: row.processedAt ?? undefined,
    refundReference: row.refundReference ?? undefined,
    amountMinor: row.amountMinor?.toString(),
  });
}
// ============================================
// REFUND USE CASES
// src/core/application/billing/use-cases/refund.use-cases.ts
// ============================================

import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Refund } from '../../../domain/billing/entities/refund.entity';

import { RefundStatusEnum } from '../../../domain/billing/value-objects/refund-status.vo';
import {
  RefundListOptions,
  RefundStatistics,
} from '../../../domain/billing/ports/refund.repository';

import {
  RequestRefundDto,
  ReviewRefundDto,
  ProcessRefundDto,
  ListRefundsQueryDto,
} from '../dto/refund.dto';

// ============================================
// REQUEST REFUND
// ============================================
@Injectable()
export class RequestRefundUseCase {
  constructor(private readonly refunds: RefundService) {}
  async execute(
    actor: AuthorizationActor,
    dto: RequestRefundDto,
  ): Promise<Refund> {
    return present(await this.refunds.request(actor, dto));
  }
}

// ============================================
// GET REFUND BY ID
// ============================================
@Injectable()
export class GetRefundByIdUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<Refund> {
    const { db, ownerId } = this.access.read(actor, 'refunds');
    const refund = await db.refunds.findById(id, ownerId);
    if (!refund) {
      throw new NotFoundException();
    }
    return refund;
  }
}

// ============================================
// LIST REFUNDS
// ============================================
@Injectable()
export class ListRefundsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    query: ListRefundsQueryDto,
  ): Promise<{
    refunds: Refund[];
    total: number;
  }> {
    const db = this.access.staffRead(actor, 'refunds');
    const options: RefundListOptions = {
      userId: query.userId,
      status: query.status as RefundStatusEnum,
      reviewedBy: query.reviewedBy,
      fromDate: query.fromDate ? new Date(query.fromDate) : undefined,
      toDate: query.toDate ? new Date(query.toDate) : undefined,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      orderBy: query.orderBy as
        | 'createdAt'
        | 'amount'
        | 'reviewedAt'
        | 'processedAt',
      orderDir: query.orderDir as 'asc' | 'desc',
    };

    const [refunds, total] = await Promise.all([
      db.refunds.list(options),
      db.refunds.count(options),
    ]);

    return { refunds, total };
  }
}

// ============================================
// GET USER REFUNDS
// ============================================
@Injectable()
export class GetUserRefundsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, userId: string): Promise<Refund[]> {
    const db = this.access.userRead(actor, 'refunds', userId);
    return await db.refunds.findByUserId(userId);
  }
}

// ============================================
// APPROVE REFUND (Uses UoW for consistency)
// ============================================
@Injectable()
export class ApproveRefundUseCase {
  constructor(private readonly refunds: RefundService) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ReviewRefundDto,
  ): Promise<Refund> {
    return present(await this.refunds.review(actor, id, dto, true));
  }
}

// ============================================
// REJECT REFUND (Uses UoW for consistency)
// ============================================
@Injectable()
export class RejectRefundUseCase {
  constructor(private readonly refunds: RefundService) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ReviewRefundDto,
  ): Promise<Refund> {
    return present(await this.refunds.review(actor, id, dto, false));
  }
}

// ============================================
// PROCESS REFUND (Uses UoW for ACID guarantees)
// ============================================
@Injectable()
export class ProcessRefundUseCase {
  constructor(private readonly refunds: RefundService) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ProcessRefundDto,
  ): Promise<Refund> {
    if (dto.refundReference !== undefined) throw new ForbiddenException();
    return present(await this.refunds.queue(actor, id));
  }
}

// ============================================
// GET PENDING REFUNDS
// ============================================
@Injectable()
export class GetPendingRefundsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Refund[]> {
    const db = this.access.staffRead(actor, 'refunds');
    return await db.refunds.findPendingRefunds();
  }
}

// ============================================
// GET APPROVED BUT NOT PROCESSED REFUNDS
// ============================================
@Injectable()
export class GetApprovedRefundsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<Refund[]> {
    const db = this.access.staffRead(actor, 'refunds');
    return await db.refunds.findApprovedButNotProcessed();
  }
}

// ============================================
// GET REFUND STATISTICS
// ============================================
@Injectable()
export class GetRefundStatisticsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    fromDate?: Date,
    toDate?: Date,
  ): Promise<RefundStatistics> {
    const db = this.access.staffRead(actor, 'refunds');
    return await db.refunds.getStatistics(fromDate, toDate);
  }
}

// ============================================
// GET TOTAL REFUNDED AMOUNT
// ============================================
@Injectable()
export class GetTotalRefundedAmountUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, userId?: string): Promise<number> {
    const db = this.access.staffRead(actor, 'refunds');
    return await db.refunds.getTotalRefundedAmount(userId);
  }
}

// ============================================
// GET PENDING REFUND AMOUNT
// ============================================
@Injectable()
export class GetPendingRefundAmountUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, userId?: string): Promise<number> {
    const db = this.access.staffRead(actor, 'refunds');
    return await db.refunds.getPendingRefundAmount(userId);
  }
}
