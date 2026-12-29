// ============================================
// REFUND REPOSITORY PORT
// src/core/domain/billing/ports/refund.repository.ts
// ============================================

import { Refund } from '../entities/refund.entity';
import { RefundStatusEnum } from '../value-objects/refund-status.vo';

export interface RefundListOptions {
  userId?: string;
  status?: RefundStatusEnum;
  reviewedBy?: string;
  fromDate?: Date;
  toDate?: Date;
  limit?: number;
  offset?: number;
  orderBy?: 'createdAt' | 'amount' | 'reviewedAt' | 'processedAt';
  orderDir?: 'asc' | 'desc';
}

export interface RefundCountOptions {
  userId?: string;
  status?: RefundStatusEnum;
  reviewedBy?: string;
  fromDate?: Date;
  toDate?: Date;
}

export interface RefundStatistics {
  totalPending: number;
  totalApproved: number;
  totalRejected: number;
  totalProcessed: number;
  totalAmount: number;
  byCurrency?: {
    currency: string;
    confirmedMinor: string;
    unverifiedCount: number;
  }[];
  averageProcessingTime: number | null;
}

export interface IRefundRepository {
  // ============================================
  // READ
  // ============================================
  findById(id: string, ownerId?: string): Promise<Refund | null>;
  findByTransactionLogId(transactionLogId: string): Promise<Refund[]>;
  findByPaymentId(paymentId: string): Promise<Refund[]>;
  findByUserId(userId: string): Promise<Refund[]>;
  list(options?: RefundListOptions): Promise<Refund[]>;
  count(options?: RefundCountOptions): Promise<number>;

  // ============================================
  // BUSINESS QUERIES
  // ============================================
  findPendingRefunds(): Promise<Refund[]>;
  findApprovedButNotProcessed(): Promise<Refund[]>;
  findByReviewer(reviewedBy: string): Promise<Refund[]>;
  getStatistics(fromDate?: Date, toDate?: Date): Promise<RefundStatistics>;
  getTotalRefundedAmount(userId?: string): Promise<number>;
  getPendingRefundAmount(userId?: string): Promise<number>;
}
