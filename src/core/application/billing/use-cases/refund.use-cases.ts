import type { AuthorizationActor } from '../../auth/authorization-actor';
import { BillingAccessPolicy, selfId } from '../policies/billing-access.policy';
import { requireRefundSource } from '../policies/billing-ownership.policy';
// ============================================
// REFUND USE CASES
// src/core/application/billing/use-cases/refund.use-cases.ts
// ============================================

import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Refund } from '../../../domain/billing/entities/refund.entity';
import { TransactionLog } from '../../../domain/billing/entities/transaction-log.entity';
import {
  Money,
  CurrencyEnum,
} from '../../../domain/billing/value-objects/money.vo';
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
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    dto: RequestRefundDto,
  ): Promise<Refund> {
    return this.access.write(actor, 'refund.request', async (db) => {
      const userId = selfId(actor, dto.userId);
      await requireRefundSource(db, dto, userId, true);
      const refund = Refund.create({
        userId,
        amount: Money.create({
          amount: dto.amount,
          currency: dto.currency ?? CurrencyEnum.SAR,
        }),
        reason: dto.reason,
        transactionLogId: dto.transactionLogId,
        paymentId: dto.paymentId,
      });

      return await db.refunds.create(refund);
    });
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
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ReviewRefundDto,
  ): Promise<Refund> {
    return this.access.write(actor, 'refund.approve', async (db) => {
      const refund = await db.refunds.findById(id);
      if (!refund) {
        throw new NotFoundException(`Refund with ID ${id} not found`);
      }

      if (!refund.status.canBeReviewed()) {
        throw new ConflictException(
          `Cannot approve refund. Current status: ${refund.status.getValue()}`,
        );
      }

      await requireRefundSource(db, refund, refund.userId);
      const updatedRefund = refund.approve({
        reviewedBy: actor.userId,
        reviewNotes: dto.reviewNotes,
      });

      return await db.refunds.update(updatedRefund);
    });
  }
}

// ============================================
// REJECT REFUND (Uses UoW for consistency)
// ============================================
@Injectable()
export class RejectRefundUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ReviewRefundDto,
  ): Promise<Refund> {
    return this.access.write(actor, 'refund.reject', async (db) => {
      const refund = await db.refunds.findById(id);
      if (!refund) {
        throw new NotFoundException(`Refund with ID ${id} not found`);
      }

      if (!refund.status.canBeReviewed()) {
        throw new ConflictException(
          `Cannot reject refund. Current status: ${refund.status.getValue()}`,
        );
      }

      await requireRefundSource(db, refund, refund.userId);
      const updatedRefund = refund.reject({
        reviewedBy: actor.userId,
        reviewNotes: dto.reviewNotes,
      });

      return await db.refunds.update(updatedRefund);
    });
  }
}

// ============================================
// PROCESS REFUND (Uses UoW for ACID guarantees)
// ============================================
@Injectable()
export class ProcessRefundUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: ProcessRefundDto,
  ): Promise<Refund> {
    return this.access.write(actor, 'refund.process', async (db) => {
      // 1. Find and validate refund
      const refund = await db.refunds.findById(id);
      if (!refund) {
        throw new NotFoundException(`Refund with ID ${id} not found`);
      }

      if (!refund.status.canBeProcessed()) {
        throw new ConflictException(
          `Cannot process refund. Current status: ${refund.status.getValue()}`,
        );
      }

      // 2. Update refund status
      const sourceId = await requireRefundSource(db, refund, refund.userId);
      const updatedRefund = refund.process(dto.refundReference);
      await db.refunds.update(updatedRefund);

      // 3. Create refund transaction log for audit trail
      const refundTransactionLog = TransactionLog.createRefundTransaction({
        userId: refund.userId,
        amount: refund.amount,
        originalTransactionId: sourceId,
        metadata: {
          refundId: refund.id,
          refundReference: dto.refundReference,
          reason: refund.reason,
        },
      });
      const createdLog = await db.transactionLogs.create(refundTransactionLog);

      // 4. Mark the refund transaction as paid (completed)
      const paidLog = createdLog.markAsPaid();
      await db.transactionLogs.update(paidLog);

      // 5. If there's an original transaction, mark it as refunded
      if (refund.transactionLogId) {
        const originalTransaction = await db.transactionLogs.findById(
          refund.transactionLogId,
          refund.userId,
        );
        if (!originalTransaction?.status.canBeRefunded())
          throw new ConflictException();
        await db.transactionLogs.update(originalTransaction.markAsRefunded());
      }

      return updatedRefund;
    });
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

// ============================================
// DELETE REFUND
// ============================================
@Injectable()
export class DeleteRefundUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<void> {
    await this.access.write(actor, 'refund.delete', async (db) => {
      const refund = await db.refunds.findById(id);
      if (!refund) {
        throw new NotFoundException(`Refund with ID ${id} not found`);
      }

      // Only allow deleting rejected refunds
      if (!refund.status.isRejected()) {
        throw new ConflictException('Only rejected refunds can be deleted');
      }

      await db.refunds.delete(id);
      return { id };
    });
  }
}
