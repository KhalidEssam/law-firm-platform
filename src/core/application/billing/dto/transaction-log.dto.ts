import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  QueryInteger,
  OptionalField,
  IsoDate,
  OrderedAfter,
  BoundedMetadata,
} from '../../../../common/request-validation';
import { ExactInput } from '../../payments/exact-input';
import { IsIn, IsString, IsNumber, IsPositive } from 'class-validator';
// ============================================
// TRANSACTION LOG DTOs
// src/core/application/billing/dto/transaction-log.dto.ts
// ============================================

// ============================================
// INPUT DTOs
// ============================================

export class CreateTransactionLogDto {
  @ApiProperty()
  @IsString()
  userId: string;

  @ApiProperty({
    enum: ['subscription', 'wallet_topup', 'service_payment', 'refund'],
  })
  @IsIn(['subscription', 'wallet_topup', 'service_payment', 'refund'])
  type: string;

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

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  reference?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @BoundedMetadata()
  metadata?: Record<string, unknown>;
}

export class CreateSubscriptionPaymentDto {
  @ApiProperty()
  @IsString()
  userId: string;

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
  membershipId: string;

  @ApiPropertyOptional()
  @OptionalField()
  @BoundedMetadata()
  metadata?: Record<string, unknown>;
}

export class CreateWalletTopupDto {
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
  paymentMethodId: string;

  @ApiPropertyOptional()
  @OptionalField()
  @BoundedMetadata()
  metadata?: Record<string, unknown>;
}

export class CreateServicePaymentDto {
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
  serviceRequestId: string;

  @ApiPropertyOptional()
  @OptionalField()
  @BoundedMetadata()
  metadata?: Record<string, unknown>;
}

export class ListTransactionLogsQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  userId?: string;

  @ApiPropertyOptional({
    enum: ['subscription', 'wallet_topup', 'service_payment', 'refund'],
  })
  @OptionalField()
  @IsIn(['subscription', 'wallet_topup', 'service_payment', 'refund'])
  type?: string;

  @ApiPropertyOptional({
    enum: ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'],
  })
  @OptionalField()
  @IsIn(['pending', 'paid', 'failed', 'refunded', 'partially_refunded'])
  status?: string;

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

  @ApiPropertyOptional({ enum: ['createdAt', 'amount'] })
  @OptionalField()
  @IsIn(['createdAt', 'amount'])
  orderBy?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @OptionalField()
  @IsIn(['asc', 'desc'])
  orderDir?: string;
}

// ============================================
// OUTPUT DTOs
// ============================================

export class TransactionLogResponseDto {
  id: string;
  userId: string;
  type: string;
  amount: number;
  amountMinor?: string;
  currency: string;
  status: string;
  reference?: string;
  metadata?: Record<string, unknown>;
  isCredit: boolean;
  isDebit: boolean;
  createdAt: string;
}

export class TransactionLogListResponseDto {
  transactions: TransactionLogResponseDto[];
  total: number;
  limit: number;
  offset: number;
}

export class TransactionSummaryResponseDto {
  currency: string | null;
  byCurrency: {
    currency: string;
    creditsMinor: string;
    debitsMinor: string;
    refundsMinor: string;
    topupsMinor: string;
    netMinor: string;
    transactionCount: number;
  }[];
  totalCredits: number | null;
  totalDebits: number | null;
  netAmount: number | null;
  transactionCount: number;
}
