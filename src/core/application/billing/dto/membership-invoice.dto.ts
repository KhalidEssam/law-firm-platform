import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  QueryInteger,
  OptionalField,
  IsoDate,
  OrderedAfter,
} from '../../../../common/request-validation';
import { ExactInput } from '../../payments/exact-input';
import { IsIn, IsString, IsNumber, IsPositive } from 'class-validator';
// ============================================
// MEMBERSHIP INVOICE DTOs
// src/core/application/billing/dto/membership-invoice.dto.ts
// ============================================

// ============================================
// INPUT DTOs
// ============================================

export class CreateMembershipInvoiceDto {
  @ApiProperty()
  @IsString()
  membershipId: string;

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
  @IsoDate()
  dueDate: string;
}

export class ListMembershipInvoicesQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  membershipId?: string;

  @ApiPropertyOptional({ enum: ['unpaid', 'paid', 'overdue', 'cancelled'] })
  @OptionalField()
  @IsIn(['unpaid', 'paid', 'overdue', 'cancelled'])
  status?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('dueAfter')
  dueBefore?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  dueAfter?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number;

  @ApiPropertyOptional({ enum: ['createdAt', 'dueDate', 'amount'] })
  @OptionalField()
  @IsIn(['createdAt', 'dueDate', 'amount'])
  orderBy?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @OptionalField()
  @IsIn(['asc', 'desc'])
  orderDir?: string;
}

// ============================================
// OUTPUT DTOs
// ============================================

export class MembershipInvoiceResponseDto {
  id: string;
  membershipId: string;
  invoiceNumber: string;
  amount: number;
  amountMinor?: string;
  currency: string;
  dueDate: string;
  status: string;
  isOverdue: boolean;
  daysUntilDue: number;
  createdAt: string;
  updatedAt: string;
}

export class MembershipInvoiceListResponseDto {
  invoices: MembershipInvoiceResponseDto[];
  total: number;
  limit: number;
  offset: number;
}

export class InvoiceSummaryResponseDto {
  totalUnpaid: number;
  totalPaid: number;
  totalOverdue: number;
  totalAmount: number;
}
