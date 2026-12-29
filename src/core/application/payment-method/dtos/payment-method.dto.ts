import {
  EmptyInput,
  QueryInteger,
  QueryBoolean,
  OptionalField,
  IsoDate,
  OrderedAfter,
} from '../../../../common/request-validation';
import { PaymentMethodType } from '@prisma/client';
import {
  IsIn,
  IsString,
  IsObject,
  ValidateNested,
  MaxLength,
  IsBoolean,
  IsEnum,
} from 'class-validator';
// ============================================
// PAYMENT METHOD DTOs
// Request/Response Data Transfer Objects
// ============================================

import {
  ApiExtraModels,
  getSchemaPath,
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';

// ============================================
// ADD PAYMENT METHOD
// ============================================

export class CardDetailsDto {
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare cardNumber?: string;
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare brand?: string;
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare expiryMonth?: string;
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare expiryYear?: string;
}
export class WalletDetailsDto {
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare walletId?: string;
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare walletProvider?: string;
}
export class BankTransferDetailsDto {
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare accountNumber?: string;
  @ApiPropertyOptional({ maxLength: 64 })
  @OptionalField()
  @IsString()
  @MaxLength(64)
  declare bankName?: string;
}
@ApiExtraModels(CardDetailsDto, WalletDetailsDto, BankTransferDetailsDto)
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
  @IsEnum(PaymentMethodType)
  type: string;

  @ApiProperty({
    oneOf: [CardDetailsDto, WalletDetailsDto, BankTransferDetailsDto].map(
      (model) => ({ $ref: getSchemaPath(model) }),
    ),
  })
  @ValidateNested()
  @Type((ctx) => {
    const type = ctx?.object?.type;
    if (type === 'bank_transfer') return BankTransferDetailsDto;
    if (['wallet', 'apple_pay', 'google_pay'].includes(type))
      return WalletDetailsDto;
    return CardDetailsDto;
  })
  @IsObject()
  details: CardDetailsDto | WalletDetailsDto | BankTransferDetailsDto;

  @ApiPropertyOptional({ example: 'My Visa Card' })
  @IsString()
  @OptionalField()
  @MaxLength(50)
  nickname?: string;

  @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @OptionalField()
  setAsDefault?: boolean;
}

// ============================================
// UPDATE PAYMENT METHOD
// ============================================

export class UpdatePaymentMethodDto {
  @ApiPropertyOptional({ example: 'My Primary Card' })
  @IsString()
  @OptionalField()
  @MaxLength(50)
  nickname?: string;

  // @ApiPropertyOptional({ type: 'object', description: 'Updated card details (for card renewal)' })
  @IsObject()
  @OptionalField()
  @ApiPropertyOptional({ type: CardDetailsDto })
  @ValidateNested()
  @Type(() => CardDetailsDto)
  details?: CardDetailsDto;
}

// ============================================
// VERIFY PAYMENT METHOD
// ============================================

export class VerifyPaymentMethodDto extends EmptyInput {}

// ============================================
// RESET FAILED ATTEMPTS
// ============================================

export class ResetFailedAttemptsDto {
  // No body required
}

// ============================================
// GET MY PAYMENT METHODS
// ============================================

const paymentSortFields = [
  'createdAt',
  'updatedAt',
  'lastUsedAt',
  'expiresAt',
  'type',
  'isDefault',
  'isActive',
];
export class GetMyPaymentMethodsDto {
  @ApiPropertyOptional({
    example: false,
    description: 'Include inactive payment methods',
  })
  @OptionalField()
  @QueryBoolean()
  includeInactive?: boolean;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @OptionalField()
  @QueryInteger(1, 10000)
  page?: number;

  @ApiPropertyOptional({ example: 10, default: 10 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;

  @ApiPropertyOptional({
    example: 'createdAt',
    default: 'createdAt',
    enum: paymentSortFields,
  })
  @IsString()
  @OptionalField()
  @IsIn(paymentSortFields)
  sortBy?: string;

  @ApiPropertyOptional({
    example: 'desc',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  @IsIn(['asc', 'desc'])
  @OptionalField()
  sortOrder?: 'asc' | 'desc';
}

// ============================================
// LIST PAYMENT METHODS (ADMIN)
// ============================================

export class ListPaymentMethodsDto {
  @OptionalField() @IsoDate() lastUsedFrom?: string;
  @OptionalField() @IsoDate() @OrderedAfter('lastUsedFrom') lastUsedTo?: string;
  @ApiPropertyOptional({ example: 'user-uuid-123' })
  @IsString()
  @OptionalField()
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
  @OptionalField()
  @IsEnum(PaymentMethodType)
  type?: string;

  @ApiPropertyOptional({ example: true })
  @OptionalField()
  @QueryBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ example: true })
  @OptionalField()
  @QueryBoolean()
  isVerified?: boolean;

  @ApiPropertyOptional({ example: true })
  @OptionalField()
  @QueryBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'visa' })
  @IsString()
  @OptionalField()
  searchTerm?: string;

  @ApiPropertyOptional({ example: '2025-01-01T00:00:00Z' })
  @IsoDate()
  @OptionalField()
  createdFrom?: string;

  @ApiPropertyOptional({ example: '2025-12-31T23:59:59Z' })
  @IsoDate()
  @OptionalField()
  @OrderedAfter('createdFrom')
  createdTo?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @OptionalField()
  @QueryInteger(1, 10000)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;

  @ApiPropertyOptional({
    example: 'createdAt',
    default: 'createdAt',
    enum: paymentSortFields,
  })
  @IsString()
  @OptionalField()
  @IsIn(paymentSortFields)
  sortBy?: string;

  @ApiPropertyOptional({
    example: 'desc',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  @IsIn(['asc', 'desc'])
  @OptionalField()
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
  @OptionalField()
  @QueryInteger(1, 365)
  days?: number;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @OptionalField()
  @QueryInteger(1, 10000)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;

  @ApiPropertyOptional({
    example: 'createdAt',
    default: 'createdAt',
    enum: paymentSortFields,
  })
  @IsString()
  @OptionalField()
  @IsIn(paymentSortFields)
  sortBy?: string;

  @ApiPropertyOptional({
    example: 'desc',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  @IsIn(['asc', 'desc'])
  @OptionalField()
  sortOrder?: 'asc' | 'desc';
}
