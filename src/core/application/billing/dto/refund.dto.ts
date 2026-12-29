import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  QueryInteger,
  OptionalField,
  IsoDate,
  OrderedAfter,
} from '../../../../common/request-validation';
import { ExactInput } from '../../payments/exact-input';
import {
  IsIn,
  IsString,
  IsNumber,
  IsUUID,
  IsPositive,
  MinLength,
} from 'class-validator';
// ============================================
// REFUND DTOs
// src/core/application/billing/dto/refund.dto.ts
// ============================================

// ============================================
// INPUT DTOs
// ============================================

export class RequestRefundDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  requestKey: string;
  // Legacy clients may echo the authenticated account.
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  userId?: string;

  @ApiProperty()
  @ExactInput()
  @IsNumber()
  @IsPositive()
  amount: number;

  @ApiPropertyOptional({ enum: ['EGP', 'USD', 'EUR', 'SAR'] })
  @OptionalField()
  @IsString()
  @IsIn(['EGP', 'USD', 'EUR', 'SAR'])
  currency?: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  reason: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  transactionLogId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  paymentId?: string;
}

export class ReviewRefundDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  reviewNotes?: string;
}

export class ProcessRefundDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  refundReference?: string;
}

export class ListRefundsQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  userId?: string;

  @ApiPropertyOptional({
    enum: ['pending', 'approved', 'rejected', 'processed'],
  })
  @OptionalField()
  @IsIn(['pending', 'approved', 'rejected', 'processed'])
  status?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  reviewedBy?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  fromDate?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('fromDate')
  toDate?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number;

  @ApiPropertyOptional({
    enum: ['createdAt', 'amount', 'reviewedAt', 'processedAt'],
  })
  @OptionalField()
  @IsIn(['createdAt', 'amount', 'reviewedAt', 'processedAt'])
  orderBy?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @OptionalField()
  @IsIn(['asc', 'desc'])
  orderDir?: string;
}

// ============================================
// OUTPUT DTOs
// ============================================

export class RefundResponseDto {
  stage?: string;
  amountMinor?: string;
  id: string;
  userId: string;
  transactionLogId?: string;
  paymentId?: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  processedAt?: string;
  refundReference?: string;
  createdAt: string;
  updatedAt: string;
}

export class RefundListResponseDto {
  refunds: RefundResponseDto[];
  total: number;
  limit: number;
  offset: number;
}

export class RefundStatisticsResponseDto {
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
