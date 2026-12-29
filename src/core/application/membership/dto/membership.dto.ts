import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  QueryInteger,
  OptionalField,
  OrderedAfter,
  QueryBoolean,
  DateInput,
  BoundedMetadata,
} from '../../../../common/request-validation';
import {
  IsIn,
  IsString,
  Matches,
  IsNotEmpty,
  ValidateIf,
  IsNumber,
  IsBoolean,
  IsDate,
  Min,
  Max,
  IsObject,
  IsInt,
  IsPositive,
  ValidateNested,
  ArrayMaxSize,
  MaxLength,
  IsArray,
} from 'class-validator';
import { ExactInput } from '../../payments/exact-input';
// ============================================
// MEMBERSHIP DTOs
// core/application/membership/dto/
// ============================================

import { Type } from 'class-transformer';

export class TierQuotaDto {
  // Internal field names (full names)
  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  consultationsPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  opinionsPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  servicesPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  casesPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  callMinutesPerMonth?: number;

  // User-friendly aliases (short names)
  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  consultations?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  legalOpinions?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  services?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  litigationCases?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  callMinutes?: number;

  // Method to normalize to internal format
  toInternalFormat(): {
    consultationsPerMonth?: number;
    opinionsPerMonth?: number;
    servicesPerMonth?: number;
    casesPerMonth?: number;
    callMinutesPerMonth?: number;
  } {
    return {
      consultationsPerMonth: this.consultationsPerMonth ?? this.consultations,
      opinionsPerMonth: this.opinionsPerMonth ?? this.legalOpinions,
      servicesPerMonth: this.servicesPerMonth ?? this.services,
      casesPerMonth: this.casesPerMonth ?? this.litigationCases,
      callMinutesPerMonth: this.callMinutesPerMonth ?? this.callMinutes,
    };
  }
}

// ============================================
// CREATE MEMBERSHIP DTO
// ============================================

export class CreateMembershipDto {
  // Older clients may echo their own ID. Identity always comes from the session.
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  userId?: string;

  @ApiProperty()
  @IsInt()
  @Max(2147483647)
  @IsPositive()
  tierId: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  couponCode?: string;
}

// ============================================
// CANCEL MEMBERSHIP DTO
// ============================================

export class CancelMembershipDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  reason?: string;
}

// ============================================
// RENEW MEMBERSHIP DTO
// ============================================

export class RenewMembershipDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Min(1)
  @Max(12)
  durationInMonths?: number;
}

// ============================================
// TOGGLE AUTO RENEW DTO
// ============================================

export class ToggleAutoRenewDto {
  @ApiProperty()
  @IsBoolean()
  autoRenew: boolean;
}

// ============================================
// APPLY COUPON DTO
// ============================================

export class ApplyCouponDto {
  @ApiProperty()
  @IsString()
  couponCode: string;
}

// ============================================
// CONSUME QUOTA DTO
// ============================================

export class RecordMembershipUsageDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  serviceId: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  consultationId?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  legalOpinionId?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  serviceRequestId?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  litigationCaseId?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  callRequestId?: string;
}

export class TierSelectionDto {
  @ApiProperty()
  @IsInt()
  @Max(2147483647)
  @IsPositive()
  newTierId: number;
}

export class TierChangeRequestDto extends TierSelectionDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  reason?: string;
}

export class PauseMembershipRequestDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  reason?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @DateInput()
  @IsDate()
  pauseUntil?: Date;
}

export class ResumeMembershipRequestDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsBoolean()
  extendEndDate?: boolean;
}

export class ReactivateMembershipRequestDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(12)
  durationInMonths: number;
}

export class BillMembershipUsageDto {
  @ApiProperty()
  @ExactInput()
  @IsNumber()
  @Min(0)
  amount: number;

  @ApiPropertyOptional({ enum: ['SAR', 'USD', 'EUR', 'EGP'] })
  @OptionalField()
  @IsIn(['SAR', 'USD', 'EUR', 'EGP'])
  currency?: string;
}

export class TierServiceTermsDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  quotaPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  quotaPerYear?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsBoolean()
  rolloverUnused?: boolean;

  @ApiPropertyOptional()
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercent?: number;
}

export class AddTierServiceDto extends TierServiceTermsDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  serviceId: string;
}

export class EditTierServiceDto extends TierServiceTermsDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsBoolean()
  isActive?: boolean;
}

export class ConsumeQuotaDto {
  @ApiProperty()
  @IsInt()
  @Max(2147483647)
  @Min(1)
  amount: number;
}

// ============================================
// CREATE MEMBERSHIP TIER DTO
// ============================================

export class CreateMembershipTierDto {
  @ApiProperty()
  @IsString()
  @Matches(/\S/)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  nameAr?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  descriptionAr?: string;

  @ApiProperty()
  @ExactInput()
  @IsNumber()
  @Min(0)
  price: number;
  @ApiPropertyOptional() @OptionalField() @IsBoolean() freeEnrollment?: boolean;

  @ApiPropertyOptional({ enum: ['SAR', 'USD', 'EUR', 'EGP'] })
  @OptionalField()
  @IsString()
  @IsIn(['SAR', 'USD', 'EUR', 'EGP'])
  currency?: string;

  @ApiProperty({ enum: ['monthly', 'quarterly', 'yearly'] })
  @IsString()
  @IsIn(['monthly', 'quarterly', 'yearly'])
  billingCycle: string;

  // 👇 Changed from individual fields to nested quota object
  @ApiPropertyOptional()
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => TierQuotaDto)
  quota?: TierQuotaDto;

  // 👇 Changed from Record to array of strings
  @ApiPropertyOptional({ type: [String] })
  @OptionalField()
  @IsArray()
  @ArrayMaxSize(100)
  @MaxLength(500, { each: true })
  @IsString({ each: true })
  benefits?: string[];

  @ApiPropertyOptional()
  @OptionalField()
  @IsBoolean()
  isActive?: boolean;
}

// ============================================
// UPDATE MEMBERSHIP TIER DTO
// ============================================

export class UpdateMembershipTierDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @Matches(/\S/)
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  nameAr?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  descriptionAr?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @IsPositive()
  price?: number;

  @ApiPropertyOptional({ enum: ['SAR', 'USD', 'EUR', 'EGP'] })
  @OptionalField()
  @IsString()
  @IsIn(['SAR', 'USD', 'EUR', 'EGP'])
  currency?: string;

  @ApiPropertyOptional({ enum: ['monthly', 'quarterly', 'yearly'] })
  @OptionalField()
  @IsString()
  @IsIn(['monthly', 'quarterly', 'yearly'])
  billingCycle?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  consultationsPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  opinionsPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  servicesPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  casesPerMonth?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(0)
  callMinutesPerMonth?: number;

  @ApiPropertyOptional({ type: [String] })
  @OptionalField()
  @IsArray()
  @ArrayMaxSize(100)
  @MaxLength(500, { each: true })
  @IsString({ each: true })
  benefits?: string[]; // ✅ Changed from Record<string, any>

  @ApiPropertyOptional()
  @OptionalField()
  @IsBoolean()
  isActive?: boolean;

  // 👇 Changed from individual fields to nested quota object
  @ApiPropertyOptional()
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => TierQuotaDto)
  quota?: TierQuotaDto;
}

// ============================================
// CREATE COUPON DTO
// ============================================

export class CreateCouponDto {
  @ApiProperty()
  @IsString()
  code: string;

  @ApiProperty()
  @ExactInput()
  @IsNumber()
  @Min(1)
  @Max(100)
  discountPercentage: number;

  @ApiProperty()
  @DateInput()
  @IsDate()
  validFrom: Date;

  @ApiProperty()
  @DateInput()
  @IsDate()
  @OrderedAfter('validFrom')
  validUntil: Date;

  @ApiProperty()
  @IsInt()
  @Max(2147483647)
  @Min(1)
  usageLimit: number;
}

// ============================================
// UPDATE COUPON DTO
// ============================================

export class UpdateCouponDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  code?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(1)
  @Max(100)
  discountPercentage?: number;

  @ApiPropertyOptional()
  @OptionalField()
  @DateInput()
  @IsDate()
  validFrom?: Date;

  @ApiPropertyOptional()
  @OptionalField()
  @DateInput()
  @IsDate()
  @OrderedAfter('validFrom')
  validUntil?: Date;

  @ApiPropertyOptional()
  @OptionalField()
  @IsInt()
  @Max(2147483647)
  @Min(1)
  usageLimit?: number;
}

// ============================================
// CREATE PAYMENT DTO
// ============================================

export class CreatePaymentDto {
  @ApiProperty()
  @IsString()
  invoiceId: string;

  @ApiPropertyOptional({
    enum: ['paymob', 'moyasar', 'hyperpay', 'stripe', 'paypal'],
  })
  @OptionalField()
  @IsIn(['paymob', 'moyasar', 'hyperpay', 'stripe', 'paypal'])
  provider: 'paymob' | 'moyasar' | 'hyperpay' | 'stripe' | 'paypal' = 'paymob';

  @ApiProperty()
  @ExactInput()
  @IsNumber()
  @IsPositive()
  amount: number;

  @ApiProperty({ enum: ['SAR', 'USD', 'EUR', 'EGP'] })
  @IsString()
  @IsIn(['SAR', 'USD', 'EUR', 'EGP'])
  currency: string;

  @ApiPropertyOptional()
  @OptionalField()
  @BoundedMetadata()
  metadata?: Record<string, any>;
}

// ============================================
// COMPLETE PAYMENT DTO
// ============================================

export class CompletePaymentDto {
  @ApiProperty()
  @IsString()
  providerTxnId: string;
}

// ============================================
// QUERY DTOs
// ============================================

export class ListMembershipsQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @QueryBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @OptionalField()
  @QueryInteger()
  tierId?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number = 10;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number = 0;
}

export class ListTiersQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @QueryBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: ['monthly', 'quarterly', 'yearly'] })
  @OptionalField()
  @IsIn(['monthly', 'quarterly', 'yearly'])
  billingCycle?: string;
}

export class ListCouponsQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @QueryBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @OptionalField()
  @DateInput()
  @IsDate()
  validAt?: Date;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number = 10;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number = 0;
}

// ============================================
// RESPONSE DTOs
// ============================================

export class MembershipResponseDto {
  id: string;
  userId: string;
  tierId: number;
  startDate: Date;
  endDate?: Date;
  isActive: boolean;
  autoRenew: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export class MembershipTierResponseDto {
  id: number;
  name: string;
  nameAr?: string;
  description?: string;
  descriptionAr?: string;
  price: number;
  priceMinor?: string;
  currency: string;
  billingCycle: string;
  quota?: Pick<
    TierQuotaDto,
    | 'consultationsPerMonth'
    | 'opinionsPerMonth'
    | 'servicesPerMonth'
    | 'casesPerMonth'
    | 'callMinutesPerMonth'
  >;
  benefits?: string[];
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export class QuotaResponseDto {
  used: number;
  limit: number | null;
  remaining: number | null;
}

export class PaymentResponseDto {
  id: string;
  invoiceId: string;
  provider: string;
  providerTxnId?: string;
  amount: number;
  amountMinor?: string;
  currency: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export class CouponResponseDto {
  id: string;
  code: string;
  discountPercentage: number;
  validFrom: Date;
  validUntil: Date;
  usageLimit: number;
  usedCount: number;
  isActive: boolean;
}

export class ApplyCouponResponseDto {
  redemptionId: string;
  currency: string;
  discountAmount: number;
  discountAmountMinor?: string;
  message: string;
}
