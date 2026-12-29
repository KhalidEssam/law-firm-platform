// ============================================
// PAYMENT METHOD DTOs
// Request/Response Data Transfer Objects
// ============================================

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsObject,
  IsEmpty,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsNumber,
  IsEnum,
  Min,
  Max,
  IsDateString,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

// ============================================
// ADD PAYMENT METHOD
// ============================================

export class CardDetailsDto {
  @IsOptional() @IsString() cardNumber?: string;
  @IsOptional() @IsString() brand?: string;
  @IsOptional() @IsString() expiryMonth?: string;
  @IsOptional() @IsString() expiryYear?: string;
}
export class WalletDetailsDto {
  @IsOptional() @IsString() walletId?: string;
  @IsOptional() @IsString() walletProvider?: string;
}
export class BankTransferDetailsDto {
  @IsOptional() @IsString() accountNumber?: string;
  @IsOptional() @IsString() bankName?: string;
}
export class AddPaymentMethodDto {
  @ApiProperty({
    example: 'credit_card',
    enum: [
      'credit_card',
      'debit_card',
      'wallet',
      'bank_transfer',
      'apple_pay',
      'google_pay',
      'mada',
    ],
  })
  @IsString()
  type: string;

  // @ApiProperty({ type: 'object', description: 'Payment method details (varies by type)' })
  @IsObject()
  details: CardDetailsDto | WalletDetailsDto | BankTransferDetailsDto;

  @ApiPropertyOptional({ example: 'My Visa Card' })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  nickname?: string;

  @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @IsOptional()
  setAsDefault?: boolean;
}

// ============================================
// UPDATE PAYMENT METHOD
// ============================================

export class UpdatePaymentMethodDto {
  @ApiPropertyOptional({ example: 'My Primary Card' })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  nickname?: string;

  // @ApiPropertyOptional({ type: 'object', description: 'Updated card details (for card renewal)' })
  @IsObject()
  @IsOptional()
  details?: CardDetailsDto;
}

// ============================================
// VERIFY PAYMENT METHOD
// ============================================

export class VerifyPaymentMethodDto {
  @IsEmpty()
  verificationCode?: never;
}

// ============================================
// RESET FAILED ATTEMPTS
// ============================================

export class ResetFailedAttemptsDto {
  // No body required
}

// ============================================
// GET MY PAYMENT METHODS
// ============================================

export class GetMyPaymentMethodsDto {
  @ApiPropertyOptional({
    example: false,
    description: 'Include inactive payment methods',
  })
  @IsBoolean()
  @IsOptional()
  @Transform(({ obj, key }) =>
    obj[key] === 'false' ? false : obj[key] === 'true' ? true : obj[key],
  )
  includeInactive?: boolean;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ example: 10, default: 10 })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  @ApiPropertyOptional({ example: 'createdAt', default: 'createdAt' })
  @IsString()
  @IsOptional()
  sortBy?: string;

  @ApiPropertyOptional({
    example: 'desc',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  @IsEnum(['asc', 'desc'])
  @IsOptional()
  sortOrder?: 'asc' | 'desc';
}

// ============================================
// LIST PAYMENT METHODS (ADMIN)
// ============================================

export class ListPaymentMethodsDto {
  @IsOptional() @IsDateString() lastUsedFrom?: string;
  @IsOptional() @IsDateString() lastUsedTo?: string;
  @ApiPropertyOptional({ example: 'user-uuid-123' })
  @IsString()
  @IsOptional()
  userId?: string;

  @ApiPropertyOptional({
    example: 'credit_card',
    enum: [
      'credit_card',
      'debit_card',
      'wallet',
      'bank_transfer',
      'apple_pay',
      'google_pay',
      'mada',
    ],
  })
  @IsString()
  @IsOptional()
  type?: string;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  @Transform(({ obj, key }) =>
    obj[key] === 'false' ? false : obj[key] === 'true' ? true : obj[key],
  )
  isDefault?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  @Transform(({ obj, key }) =>
    obj[key] === 'false' ? false : obj[key] === 'true' ? true : obj[key],
  )
  isVerified?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  @Transform(({ obj, key }) =>
    obj[key] === 'false' ? false : obj[key] === 'true' ? true : obj[key],
  )
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'visa' })
  @IsString()
  @IsOptional()
  searchTerm?: string;

  @ApiPropertyOptional({ example: '2025-01-01T00:00:00Z' })
  @IsDateString()
  @IsOptional()
  createdFrom?: string;

  @ApiPropertyOptional({ example: '2025-12-31T23:59:59Z' })
  @IsDateString()
  @IsOptional()
  createdTo?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20 })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  @ApiPropertyOptional({ example: 'createdAt', default: 'createdAt' })
  @IsString()
  @IsOptional()
  sortBy?: string;

  @ApiPropertyOptional({
    example: 'desc',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  @IsEnum(['asc', 'desc'])
  @IsOptional()
  sortOrder?: 'asc' | 'desc';
}

// ============================================
// GET EXPIRING PAYMENT METHODS
// ============================================

export class GetExpiringPaymentMethodsDto {
  @ApiPropertyOptional({
    example: 30,
    default: 30,
    description: 'Days until expiry',
  })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(365)
  @Type(() => Number)
  days?: number;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20 })
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  @ApiPropertyOptional({ example: 'createdAt', default: 'createdAt' })
  @IsString()
  @IsOptional()
  sortBy?: string;

  @ApiPropertyOptional({
    example: 'desc',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  @IsEnum(['asc', 'desc'])
  @IsOptional()
  sortOrder?: 'asc' | 'desc';
}
