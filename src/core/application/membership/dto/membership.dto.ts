import { ExactInput } from '../../payments/exact-input';
// ============================================
// MEMBERSHIP DTOs
// core/application/membership/dto/
// ============================================

import {
  IsString,
  IsNotEmpty,
  ValidateIf,
  IsNumber,
  IsBoolean,
  IsOptional,
  IsEnum,
  IsDate,
  Min,
  Max,
  IsInt,
  IsPositive,
  ValidateNested,
  IsArray,
} from 'class-validator';
import { Type } from 'class-transformer';

export class TierQuotaDto {
  // Internal field names (full names)
  @IsOptional()
  @IsInt()
  @Min(0)
  consultationsPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  opinionsPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  servicesPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  casesPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  callMinutesPerMonth?: number;

  // User-friendly aliases (short names)
  @IsOptional()
  @IsInt()
  @Min(0)
  consultations?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  legalOpinions?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  services?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  litigationCases?: number;

  @IsOptional()
  @IsInt()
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
  @IsOptional()
  @IsString()
  userId?: string;

  @IsInt()
  @IsPositive()
  tierId: number;

  @IsOptional()
  @IsString()
  couponCode?: string;
}

// ============================================
// CANCEL MEMBERSHIP DTO
// ============================================

export class CancelMembershipDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

// ============================================
// RENEW MEMBERSHIP DTO
// ============================================

export class RenewMembershipDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  durationInMonths?: number;
}

// ============================================
// TOGGLE AUTO RENEW DTO
// ============================================

export class ToggleAutoRenewDto {
  @IsBoolean()
  autoRenew: boolean;
}

// ============================================
// APPLY COUPON DTO
// ============================================

export class ApplyCouponDto {
  @IsString()
  couponCode: string;
}

// ============================================
// CONSUME QUOTA DTO
// ============================================

export class RecordMembershipUsageDto {
  @IsString()
  @IsNotEmpty()
  serviceId: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  consultationId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  legalOpinionId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  serviceRequestId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  litigationCaseId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  callRequestId?: string;
}

export class TierSelectionDto {
  @IsInt()
  @IsPositive()
  newTierId: number;
}

export class TierChangeRequestDto extends TierSelectionDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class PauseMembershipRequestDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  pauseUntil?: Date;
}

export class ResumeMembershipRequestDto {
  @IsOptional()
  @IsBoolean()
  extendEndDate?: boolean;
}

export class ReactivateMembershipRequestDto {
  @IsInt()
  @Min(1)
  @Max(12)
  durationInMonths: number;
}

export class BillMembershipUsageDto {
  @ExactInput()
  @IsNumber()
  @Min(0)
  amount: number;

  @IsOptional()
  @IsEnum(['SAR', 'USD', 'EUR', 'EGP'])
  currency?: string;
}

export class TierServiceTermsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  quotaPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  quotaPerYear?: number;

  @IsOptional()
  @IsBoolean()
  rolloverUnused?: boolean;

  @IsOptional()
  @ExactInput()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercent?: number;
}

export class AddTierServiceDto extends TierServiceTermsDto {
  @IsString()
  @IsNotEmpty()
  serviceId: string;
}

export class EditTierServiceDto extends TierServiceTermsDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ConsumeQuotaDto {
  @IsInt()
  @Min(1)
  amount: number;
}

// ============================================
// CREATE MEMBERSHIP TIER DTO
// ============================================

export class CreateMembershipTierDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  descriptionAr?: string;

  @ExactInput()
  @IsNumber()
  @Min(0)
  price: number;
  @IsOptional() @IsBoolean() freeEnrollment?: boolean;

  @IsOptional()
  @IsString()
  @IsEnum(['SAR', 'USD', 'EUR', 'EGP'])
  currency?: string;

  @IsString()
  @IsEnum(['monthly', 'quarterly', 'yearly'])
  billingCycle: string;

  // 👇 Changed from individual fields to nested quota object
  @IsOptional()
  @ValidateNested()
  @Type(() => TierQuotaDto)
  quota?: TierQuotaDto;

  // 👇 Changed from Record to array of strings
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  benefits?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// ============================================
// UPDATE MEMBERSHIP TIER DTO
// ============================================

export class UpdateMembershipTierDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  descriptionAr?: string;

  @IsOptional()
  @ExactInput()
  @IsNumber()
  @IsPositive()
  price?: number;

  @IsOptional()
  @IsString()
  @IsEnum(['SAR', 'USD', 'EUR', 'EGP'])
  currency?: string;

  @IsOptional()
  @IsString()
  @IsEnum(['monthly', 'quarterly', 'yearly'])
  billingCycle?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  consultationsPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  opinionsPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  servicesPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  casesPerMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  callMinutesPerMonth?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  benefits?: string[]; // ✅ Changed from Record<string, any>

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // 👇 Changed from individual fields to nested quota object
  @IsOptional()
  @ValidateNested()
  @Type(() => TierQuotaDto)
  quota?: TierQuotaDto;
}

// ============================================
// CREATE COUPON DTO
// ============================================

export class CreateCouponDto {
  @IsString()
  code: string;

  @ExactInput()
  @IsNumber()
  @Min(1)
  @Max(100)
  discountPercentage: number;

  @Type(() => Date)
  @IsDate()
  validFrom: Date;

  @Type(() => Date)
  @IsDate()
  validUntil: Date;

  @IsInt()
  @Min(1)
  usageLimit: number;
}

// ============================================
// UPDATE COUPON DTO
// ============================================

export class UpdateCouponDto {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @ExactInput()
  @IsNumber()
  @Min(1)
  @Max(100)
  discountPercentage?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  validFrom?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  validUntil?: Date;

  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number;
}

// ============================================
// CREATE PAYMENT DTO
// ============================================

export class CreatePaymentDto {
  @IsString()
  invoiceId: string;

  @IsOptional()
  @IsEnum(['paymob', 'moyasar', 'hyperpay', 'stripe', 'paypal'])
  provider: 'paymob' | 'moyasar' | 'hyperpay' | 'stripe' | 'paypal' = 'paymob';

  @ExactInput()
  @IsNumber()
  @IsPositive()
  amount: number;

  @IsString()
  @IsEnum(['SAR', 'USD', 'EUR', 'EGP'])
  currency: string;

  @IsOptional()
  metadata?: Record<string, any>;
}

// ============================================
// COMPLETE PAYMENT DTO
// ============================================

export class CompletePaymentDto {
  @IsString()
  providerTxnId: string;
}

// ============================================
// QUERY DTOs
// ============================================

export class ListMembershipsQueryDto {
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  tierId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 10;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;
}

export class ListTiersQueryDto {
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  isActive?: boolean;

  @IsOptional()
  @IsEnum(['monthly', 'quarterly', 'yearly'])
  billingCycle?: string;
}

export class ListCouponsQueryDto {
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  validAt?: Date;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 10;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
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
