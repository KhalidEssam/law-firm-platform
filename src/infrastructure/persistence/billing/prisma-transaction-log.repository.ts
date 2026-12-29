import { ConflictException } from '@nestjs/common';
import {
  majorChecked,
  compatibilityAmount,
} from '../../../core/domain/payments/amount';
// ============================================
// PRISMA TRANSACTION LOG REPOSITORY
// src/infrastructure/persistence/billing/prisma-transaction-log.repository.ts
// ============================================

import { Prisma } from '@prisma/client';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { TransactionLog } from '../../../core/domain/billing/entities/transaction-log.entity';
import { PaymentStatusEnum } from '../../../core/domain/billing/value-objects/payment-status.vo';
import {
  ITransactionLogRepository,
  TransactionLogListOptions,
  TransactionLogCountOptions,
  TransactionSummary,
} from '../../../core/domain/billing/ports/transaction-log.repository';
import {
  TransactionTypeMapper,
  PaymentStatusMapper,
  CurrencyMapper,
} from './billing-enum.mapper';

@Injectable()
export class PrismaTransactionLogRepository
  implements ITransactionLogRepository
{
  constructor(
    @Inject(PrismaService) private readonly prisma: Prisma.TransactionClient,
  ) {}

  // ============================================
  // CREATE
  // ============================================
  async create(transaction: TransactionLog): Promise<TransactionLog> {
    const created = await this.prisma.transactionLog.create({
      data: {
        id: transaction.id,
        userId: transaction.userId,
        type: TransactionTypeMapper.toPrisma(transaction.type.getValue()),
        amount: transaction.amount.amount,
        amountMinor: transaction.amount.amountMinor,
        currency: CurrencyMapper.toPrisma(transaction.amount.currency),
        status: PaymentStatusMapper.toPrisma(transaction.status.getValue()),
        reference: transaction.reference,
        metadata: transaction.metadata as any,
        createdAt: transaction.createdAt,
      },
    });
    return this.toDomain(created);
  }

  // ============================================
  // READ
  // ============================================
  async findById(id: string, ownerId?: string): Promise<TransactionLog | null> {
    const found = await this.prisma.transactionLog.findUnique({
      where: { userId: ownerId, id },
    });
    return found ? this.toDomain(found) : null;
  }

  async findByReference(reference: string): Promise<TransactionLog | null> {
    const found = await this.prisma.transactionLog.findFirst({
      where: { reference },
    });
    return found ? this.toDomain(found) : null;
  }

  async findByUserId(userId: string): Promise<TransactionLog[]> {
    const found = await this.prisma.transactionLog.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return found.map((record) => this.toDomain(record));
  }

  async list(options?: TransactionLogListOptions): Promise<TransactionLog[]> {
    const found = await this.prisma.transactionLog.findMany({
      where: this.buildWhereClause(options),
      take: options?.limit ?? 20,
      skip: options?.offset ?? 0,
      orderBy: {
        [options?.orderBy ?? 'createdAt']: options?.orderDir ?? 'desc',
      },
    });
    return found.map((record) => this.toDomain(record));
  }

  async count(options?: TransactionLogCountOptions): Promise<number> {
    return await this.prisma.transactionLog.count({
      where: this.buildWhereClause(options),
    });
  }

  // ============================================
  // UPDATE
  // ============================================
  async update(transaction: TransactionLog): Promise<TransactionLog> {
    const updated = await this.prisma.transactionLog.update({
      where: { id: transaction.id },
      data: {
        status: PaymentStatusMapper.toPrisma(transaction.status.getValue()),
        reference: transaction.reference,
        metadata: transaction.metadata as any,
      },
    });
    return this.toDomain(updated);
  }

  async markAsPaid(id: string): Promise<TransactionLog> {
    const updated = await this.prisma.transactionLog.update({
      where: { id },
      data: {
        status: PaymentStatusMapper.toPrisma(PaymentStatusEnum.PAID),
      },
    });
    return this.toDomain(updated);
  }

  async markAsFailed(id: string): Promise<TransactionLog> {
    const updated = await this.prisma.transactionLog.update({
      where: { id },
      data: {
        status: PaymentStatusMapper.toPrisma(PaymentStatusEnum.FAILED),
      },
    });
    return this.toDomain(updated);
  }

  async markAsRefunded(id: string): Promise<TransactionLog> {
    const updated = await this.prisma.transactionLog.update({
      where: { id },
      data: {
        status: PaymentStatusMapper.toPrisma(PaymentStatusEnum.REFUNDED),
      },
    });
    return this.toDomain(updated);
  }

  async markAsPartiallyRefunded(id: string): Promise<TransactionLog> {
    const updated = await this.prisma.transactionLog.update({
      where: { id },
      data: {
        status: PaymentStatusMapper.toPrisma(
          PaymentStatusEnum.PARTIALLY_REFUNDED,
        ),
      },
    });
    return this.toDomain(updated);
  }

  // ============================================
  // DELETE
  // ============================================
  async delete(id: string): Promise<void> {
    await this.prisma.transactionLog.delete({
      where: { id },
    });
  }

  // ============================================
  // BUSINESS QUERIES
  // ============================================
  async findPendingTransactions(userId?: string): Promise<TransactionLog[]> {
    const found = await this.prisma.transactionLog.findMany({
      where: {
        ...(userId && { userId }),
        status: PaymentStatusMapper.toPrisma(PaymentStatusEnum.PENDING),
      },
      orderBy: { createdAt: 'desc' },
    });
    return found.map((record) => this.toDomain(record));
  }

  async findFailedTransactions(userId?: string): Promise<TransactionLog[]> {
    const found = await this.prisma.transactionLog.findMany({
      where: {
        ...(userId && { userId }),
        status: PaymentStatusMapper.toPrisma(PaymentStatusEnum.FAILED),
      },
      orderBy: { createdAt: 'desc' },
    });
    return found.map((record) => this.toDomain(record));
  }

  async findSuccessfulTransactions(
    userId: string,
    fromDate?: Date,
    toDate?: Date,
  ): Promise<TransactionLog[]> {
    const found = await this.prisma.transactionLog.findMany({
      where: {
        userId,
        status: PaymentStatusMapper.toPrisma(PaymentStatusEnum.PAID),
        ...(fromDate || toDate
          ? {
              createdAt: {
                ...(fromDate && { gte: fromDate }),
                ...(toDate && { lte: toDate }),
              },
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return found.map((record) => this.toDomain(record));
  }

  async getUserTransactionSummary(
    userId: string,
    fromDate?: Date,
    toDate?: Date,
  ): Promise<TransactionSummary> {
    const dateFilter =
      fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate && { gte: fromDate }),
              ...(toDate && { lte: toDate }),
            },
          }
        : {};

    const groups = await this.prisma.transactionLog.groupBy({
      by: ['currency', 'type'],
      where: {
        userId,
        ...dateFilter,
        OR: [
          { status: 'paid' },
          {
            status: { in: ['partially_refunded', 'refunded'] },
            type: { in: ['service_payment', 'subscription'] },
          },
        ],
      },
      _count: { _all: true, amountMinor: true },
      _sum: { amountMinor: true },
    });
    const buckets = new Map<
      string,
      { debits: bigint; refunds: bigint; topups: bigint; count: number }
    >();
    for (const row of groups) {
      if (row._count._all !== row._count.amountMinor)
        throw new ConflictException('Ledger requires reconciliation');
      const b = buckets.get(row.currency) ?? {
        debits: 0n,
        refunds: 0n,
        topups: 0n,
        count: 0,
      };
      const n = row._sum.amountMinor ?? 0n;
      if (row.type === 'refund') b.refunds += n;
      else if (row.type === 'wallet_topup') b.topups += n;
      else b.debits += n;
      b.count += row._count._all;
      buckets.set(row.currency, b);
    }
    const byCurrency = [...buckets]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, b]) => ({
        currency,
        creditsMinor: String(b.topups + b.refunds),
        refundsMinor: String(b.refunds),
        topupsMinor: String(b.topups),
        debitsMinor: String(b.debits),
        netMinor: String(b.topups + b.refunds - b.debits),
        transactionCount: b.count,
      }));
    const scalar = (n?: string) =>
      byCurrency.length > 1 ? null : compatibilityAmount(BigInt(n ?? '0'));
    return {
      byCurrency,
      currency: byCurrency.length === 1 ? byCurrency[0].currency : null,
      totalCredits: scalar(byCurrency[0]?.creditsMinor),
      totalDebits: scalar(byCurrency[0]?.debitsMinor),
      netAmount: scalar(byCurrency[0]?.netMinor),
      transactionCount: byCurrency.reduce((s, b) => s + b.transactionCount, 0),
    };
  }
  async getTotalSpent(userId: string, fromDate?: Date, toDate?: Date) {
    const { totalDebits } = await this.getUserTransactionSummary(
      userId,
      fromDate,
      toDate,
    );
    if (totalDebits === null)
      throw new ConflictException('Use totals by currency');
    return totalDebits;
  }
  async getTotalRefunded(userId: string, fromDate?: Date, toDate?: Date) {
    const { byCurrency } = await this.getUserTransactionSummary(
      userId,
      fromDate,
      toDate,
    );
    if (byCurrency.length > 1)
      throw new ConflictException('Use totals by currency');
    return majorChecked(BigInt(byCurrency[0]?.refundsMinor ?? '0'));
  }

  private buildWhereClause(
    options?: TransactionLogListOptions | TransactionLogCountOptions,
  ) {
    const where: any = {};

    if (options?.userId) {
      where.userId = options.userId;
    }

    if (options?.type) {
      where.type = TransactionTypeMapper.toPrisma(options.type);
    }

    if (options?.status) {
      where.status = PaymentStatusMapper.toPrisma(options.status);
    }

    if (options?.fromDate || options?.toDate) {
      where.createdAt = {};
      if (options?.fromDate) {
        where.createdAt.gte = options.fromDate;
      }
      if (options?.toDate) {
        where.createdAt.lte = options.toDate;
      }
    }

    return where;
  }

  private toDomain(record: any): TransactionLog {
    return TransactionLog.rehydrate({
      id: record.id,
      userId: record.userId,
      type: TransactionTypeMapper.toDomain(record.type),
      amount: majorChecked(record.amountMinor),
      currency: CurrencyMapper.toDomain(record.currency),
      status: PaymentStatusMapper.toDomain(record.status),
      reference: record.reference ?? undefined,
      metadata: record.metadata ?? undefined,
      createdAt: record.createdAt,
    });
  }
}
