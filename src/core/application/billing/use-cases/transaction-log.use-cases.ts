import type { AuthorizationActor } from '../../auth/authorization-actor';
import { BillingAccessPolicy, selfId } from '../policies/billing-access.policy';
import { requireSource } from '../policies/billing-ownership.policy';
// ============================================
// TRANSACTION LOG USE CASES
// src/core/application/billing/use-cases/transaction-log.use-cases.ts
// ============================================

import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { TransactionLog } from '../../../domain/billing/entities/transaction-log.entity';
import {
  Money,
  CurrencyEnum,
} from '../../../domain/billing/value-objects/money.vo';
import { TransactionTypeEnum } from '../../../domain/billing/value-objects/transaction-type.vo';
import { PaymentStatusEnum } from '../../../domain/billing/value-objects/payment-status.vo';
import {
  TransactionLogListOptions,
  TransactionSummary,
} from '../../../domain/billing/ports/transaction-log.repository';
import {
  CreateTransactionLogDto,
  CreateSubscriptionPaymentDto,
  CreateWalletTopupDto,
  CreateServicePaymentDto,
  ListTransactionLogsQueryDto,
} from '../dto/transaction-log.dto';

// ============================================
// CREATE TRANSACTION
// ============================================
@Injectable()
export class CreateSubscriptionPaymentUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    dto: CreateSubscriptionPaymentDto,
  ): Promise<TransactionLog> {
    return this.access.write(actor, 'transaction.subscription', async (db) => {
      const userId = dto.userId;
      if (!userId) throw new NotFoundException();
      await requireSource(db, 'membership', dto.membershipId, userId);
      const transaction = TransactionLog.createSubscriptionPayment({
        userId,
        amount: Money.create({
          amount: dto.amount,
          currency: dto.currency ?? CurrencyEnum.EGP,
        }),
        reference: dto.membershipId,
        metadata: {
          ...paymentMetadata(dto.metadata),
          membershipId: dto.membershipId,
        },
      });

      return await db.transactionLogs.create(transaction);
    });
  }
}

// ============================================
// CREATE WALLET TOPUP
// ============================================
@Injectable()
export class CreateWalletTopupUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    dto: CreateWalletTopupDto,
  ): Promise<TransactionLog> {
    return this.access.write(actor, 'transaction.topup', async (db) => {
      const userId = selfId(actor, dto.userId);
      await requireSource(db, 'payment_method', dto.paymentMethodId, userId);
      if (dto.currency !== undefined && dto.currency !== CurrencyEnum.EGP)
        throw new BadRequestException('Saved card requires EGP');
      const transaction = TransactionLog.createWalletTopup({
        userId,
        amount: Money.create({
          amount: dto.amount,
          currency: CurrencyEnum.EGP,
        }),
        reference: dto.paymentMethodId,
        metadata: {
          ...paymentMetadata(dto.metadata),
          paymentMethodId: dto.paymentMethodId,
        },
      });

      return await db.transactionLogs.create(transaction);
    });
  }
}

// ============================================
// CREATE SERVICE PAYMENT
// ============================================
@Injectable()
export class CreateServicePaymentUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    dto: CreateServicePaymentDto,
  ): Promise<TransactionLog> {
    return this.access.write(actor, 'transaction.service', async (db) => {
      const userId = selfId(actor, dto.userId);
      await requireSource(db, 'service_request', dto.serviceRequestId, userId);
      const transaction = TransactionLog.createServicePayment({
        userId,
        amount: Money.create({
          amount: dto.amount,
          currency: dto.currency ?? CurrencyEnum.EGP,
        }),
        reference: dto.serviceRequestId,
        metadata: {
          ...paymentMetadata(dto.metadata),
          serviceRequestId: dto.serviceRequestId,
        },
      });

      return await db.transactionLogs.create(transaction);
    });
  }
}

// ============================================
// GET TRANSACTION BY ID
// ============================================
@Injectable()
export class GetTransactionLogByIdUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
  ): Promise<TransactionLog> {
    const { db, ownerId } = this.access.read(actor, 'transactions');
    const transaction = await db.transactionLogs.findById(id, ownerId);
    if (!transaction) {
      throw new NotFoundException();
    }
    return transaction;
  }
}

// ============================================
// GET TRANSACTION BY REFERENCE
// ============================================
@Injectable()
export class GetTransactionByReferenceUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    reference: string,
  ): Promise<TransactionLog> {
    const db = this.access.staffRead(actor, 'transactions');
    const transaction = await db.transactionLogs.findByReference(reference);
    if (!transaction) {
      throw new NotFoundException(
        `Transaction with reference ${reference} not found`,
      );
    }
    return transaction;
  }
}

// ============================================
// LIST TRANSACTIONS
// ============================================
@Injectable()
export class ListTransactionLogsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    query: ListTransactionLogsQueryDto,
  ): Promise<{
    transactions: TransactionLog[];
    total: number;
  }> {
    const db = this.access.staffRead(actor, 'transactions');
    const options: TransactionLogListOptions = {
      userId: query.userId,
      type: query.type as TransactionTypeEnum,
      status: query.status as PaymentStatusEnum,
      fromDate: query.fromDate ? new Date(query.fromDate) : undefined,
      toDate: query.toDate ? new Date(query.toDate) : undefined,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      orderBy: query.orderBy as 'createdAt' | 'amount',
      orderDir: query.orderDir as 'asc' | 'desc',
    };

    const [transactions, total] = await Promise.all([
      db.transactionLogs.list(options),
      db.transactionLogs.count(options),
    ]);

    return { transactions, total };
  }
}

// ============================================
// GET USER TRANSACTIONS
// ============================================
@Injectable()
export class GetUserTransactionsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    userId: string,
  ): Promise<TransactionLog[]> {
    const db = this.access.userRead(actor, 'transactions', userId);
    return await db.transactionLogs.findByUserId(userId);
  }
}

// ============================================
// MARK TRANSACTION AS PAID
// ============================================
@Injectable()
export class MarkTransactionPaidUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    reference?: string,
  ): Promise<TransactionLog> {
    return this.access.write(actor, 'transaction.pay', async (db) => {
      const transaction = await db.transactionLogs.findById(id);
      if (!transaction) {
        throw new NotFoundException(`Transaction with ID ${id} not found`);
      }

      if (!transaction.status.canBeRetried()) {
        throw new ConflictException(
          `Cannot mark transaction as paid. Current status: ${transaction.status.getValue()}`,
        );
      }

      // A pending transaction can outlive the relationship verified at creation.
      const type = transaction.type.getValue();
      if (type === TransactionTypeEnum.REFUND || !transaction.reference)
        throw new ConflictException('Transaction requires source review');
      const sources = {
        [TransactionTypeEnum.SERVICE_PAYMENT]: 'service_request',
        [TransactionTypeEnum.SUBSCRIPTION]: 'membership',
        [TransactionTypeEnum.WALLET_TOPUP]: 'payment_method',
      } as const;
      await requireSource(
        db,
        sources[type],
        transaction.reference,
        transaction.userId,
      );
      let updatedTransaction = transaction.markAsPaid();
      if (reference) {
        updatedTransaction = updatedTransaction.withReference(reference);
      }

      return await db.transactionLogs.update(updatedTransaction);
    });
  }
}

// ============================================
// MARK TRANSACTION AS FAILED
// ============================================
@Injectable()
export class MarkTransactionFailedUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    errorDetails?: Record<string, unknown>,
  ): Promise<TransactionLog> {
    return this.access.write(actor, 'transaction.fail', async (db) => {
      const transaction = await db.transactionLogs.findById(id);
      if (!transaction) {
        throw new NotFoundException(`Transaction with ID ${id} not found`);
      }

      if (transaction.status.isFinal()) {
        throw new ConflictException(
          `Cannot mark transaction as failed. Current status: ${transaction.status.getValue()}`,
        );
      }

      let updatedTransaction = transaction.markAsFailed();
      if (errorDetails) {
        updatedTransaction = updatedTransaction.withMetadata({
          error: errorDetails,
        });
      }

      return await db.transactionLogs.update(updatedTransaction);
    });
  }
}

// ============================================
// MARK TRANSACTION AS REFUNDED
// ============================================
@Injectable()
export class MarkTransactionRefundedUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    refundReference?: string,
  ): Promise<TransactionLog> {
    return this.access.write(actor, 'transaction.refund', async (db) => {
      const transaction = await db.transactionLogs.findById(id);
      if (!transaction) {
        throw new NotFoundException(`Transaction with ID ${id} not found`);
      }

      if (!transaction.status.canBeRefunded()) {
        throw new ConflictException(
          `Cannot mark transaction as refunded. Current status: ${transaction.status.getValue()}`,
        );
      }

      let updatedTransaction = transaction.markAsRefunded();
      if (refundReference) {
        updatedTransaction = updatedTransaction.withMetadata({
          refundReference,
        });
      }

      return await db.transactionLogs.update(updatedTransaction);
    });
  }
}

// ============================================
// GET USER TRANSACTION SUMMARY
// ============================================
@Injectable()
export class GetUserTransactionSummaryUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    userId: string,
    fromDate?: Date,
    toDate?: Date,
  ): Promise<TransactionSummary> {
    const db = this.access.userRead(actor, 'transactions', userId);
    return await db.transactionLogs.getUserTransactionSummary(
      userId,
      fromDate,
      toDate,
    );
  }
}

// ============================================
// GET PENDING TRANSACTIONS
// ============================================
@Injectable()
export class GetPendingTransactionsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    userId?: string,
  ): Promise<TransactionLog[]> {
    const db = this.access.staffRead(actor, 'transactions');
    return await db.transactionLogs.findPendingTransactions(userId);
  }
}

// ============================================
// GET FAILED TRANSACTIONS
// ============================================
@Injectable()
export class GetFailedTransactionsUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    userId?: string,
  ): Promise<TransactionLog[]> {
    const db = this.access.staffRead(actor, 'transactions');
    return await db.transactionLogs.findFailedTransactions(userId);
  }
}

// ============================================
// GET TOTAL SPENT
// ============================================
@Injectable()
export class GetTotalSpentUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    userId: string,
    fromDate?: Date,
    toDate?: Date,
  ): Promise<number> {
    const db = this.access.userRead(actor, 'transactions', userId);
    return await db.transactionLogs.getTotalSpent(userId, fromDate, toDate);
  }
}

@Injectable()
export class CreateTransactionLogUseCase {
  constructor(
    private readonly subscription: CreateSubscriptionPaymentUseCase,
    private readonly topup: CreateWalletTopupUseCase,
    private readonly service: CreateServicePaymentUseCase,
  ) {}
  async execute(
    actor: AuthorizationActor,
    dto: CreateTransactionLogDto,
  ): Promise<TransactionLog> {
    if (!dto.reference)
      throw new BadRequestException('A payment reference is required');
    switch (dto.type) {
      case 'subscription':
        return this.subscription.execute(actor, {
          ...dto,
          membershipId: dto.reference,
        });
      case 'wallet_topup':
        return this.topup.execute(actor, {
          ...dto,
          paymentMethodId: dto.reference,
        });
      case 'service_payment':
        return this.service.execute(actor, {
          ...dto,
          serviceRequestId: dto.reference,
        });
      default:
        throw new BadRequestException(
          'Use the refund processing workflow for refunds',
        );
    }
  }
}

function paymentMetadata(metadata?: Record<string, unknown>) {
  // Resource references are populated only from the verified source.
  return Object.fromEntries(
    Object.entries(metadata ?? {}).filter(
      ([key]) =>
        ![
          'userId',
          'membershipId',
          'serviceRequestId',
          'paymentMethodId',
          'paymentId',
          'transactionLogId',
          'originalTransactionId',
          'refundId',
          'funding',
          'settlementId',
          'amountMinor',
          'providerKey',
          'environment',
        ].includes(key),
    ),
  );
}
