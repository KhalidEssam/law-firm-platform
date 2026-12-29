import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  QueryInteger,
  OptionalField,
  QueryBoolean,
} from '../src/common/request-validation';
import {
  IsIn,
  IsString,
  IsEmail,
  IsUrl,
  IsNotEmpty,
  MinLength,
  MaxLength,
  Matches,
  ValidateIf,
  IsArray,
  ArrayMaxSize,
} from 'class-validator';

export class CreateProviderProfileDtos {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  userId: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  organizationName: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(200)
  organizationNameAr?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  licenseNumber: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  taxNumber?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(1000)
  descriptionAr?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsEmail()
  businessEmail?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  businessPhone?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsUrl()
  website?: string;
}

export class UpdateProviderProfileDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(1000)
  descriptionAr?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsEmail()
  businessEmail?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  businessPhone?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsUrl()
  website?: string;
}

// ============================================
// USER DTOs
// presentation/http/dtos/user/
// ============================================

import { Transform } from 'class-transformer';

// ============================================
// UPDATE USER PROFILE DTO
// ============================================

export class UpdateUserProfileDto {
  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  fullName?: string;

  @ApiPropertyOptional({
    enum: ['male', 'female', 'other', 'prefer_not_to_say'],
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['male', 'female', 'other', 'prefer_not_to_say'])
  gender?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  biography?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  profession?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  photo?: string;

  @ApiPropertyOptional({
    enum: ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'],
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['18-24', '25-34', '35-44', '45-54', '55-64', '65+'])
  ageGroup?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  nationality?: string;

  @ApiPropertyOptional({
    enum: [
      'public',
      'private',
      'self_employed',
      'unemployed',
      'student',
      'retired',
    ],
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsIn([
    'public',
    'private',
    'self_employed',
    'unemployed',
    'student',
    'retired',
  ])
  employmentSector?: string;
}

// ============================================
// UPDATE PROFILE STATUS DTO
// ============================================

export class UpdateProfileStatusDto {
  @ApiProperty({ enum: ['pending', 'active', 'suspended', 'inactive'] })
  @IsIn(['pending', 'active', 'suspended', 'inactive'])
  status: 'pending' | 'active' | 'suspended' | 'inactive';
}

// ============================================
// LIST USERS QUERY DTO
// ============================================

export class ListUsersQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number = 10;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number = 0;

  @ApiPropertyOptional()
  @OptionalField()
  @QueryBoolean()
  emailVerified?: boolean;

  @ApiPropertyOptional()
  @OptionalField()
  @QueryBoolean()
  mobileVerified?: boolean;

  @ApiPropertyOptional({
    enum: ['male', 'female', 'other', 'prefer_not_to_say'],
  })
  @OptionalField()
  @IsIn(['male', 'female', 'other', 'prefer_not_to_say'])
  gender?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  nationality?: string;

  @ApiPropertyOptional({
    enum: ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'],
  })
  @OptionalField()
  @IsIn(['18-24', '25-34', '35-44', '45-54', '55-64', '65+'])
  ageGroup?: string;
}

// ============================================
// SEARCH USERS QUERY DTO
// ============================================

export class SearchUsersQueryDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  query: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number = 10;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number = 0;

  @ApiPropertyOptional()
  @OptionalField()
  @IsIn(['email', 'username', 'fullName'], { each: true })
  @Transform(({ value }) => (typeof value === 'string' ? [value] : value))
  @IsArray()
  @ArrayMaxSize(3)
  fields?: ('email' | 'username' | 'fullName')[];
}

// ============================================
// CHECK AVAILABILITY DTO
// ============================================

export class CheckEmailDto {
  @ApiProperty()
  @IsEmail()
  email: string;
}

export class CheckUsernameDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  username: string;
}

// ============================================
// RESPONSE DTOs
// ============================================

export class UserResponseDto {
  id: string;
  email: string;
  username: string;
  /** @deprecated Read-only active primary subject. Use the local user ID. */
  auth0Id?: string;
  fullName?: string;
  gender?: string;
  city?: string;
  biography?: string;
  profession?: string;
  photo?: string;
  ageGroup?: string;
  nationality?: string;
  employmentSector?: string;
  emailVerified: boolean;
  mobileVerified: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export class ListUsersResponseDto {
  users: UserResponseDto[];
  total: number;
  limit: number;
  offset: number;
}

export class AvailabilityResponseDto {
  available: boolean;
}

// ============================================
// MOBILE OTP DTOs
// ============================================

export class SendMobileOtpDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @Matches(/^\+?[1-9]\d{9,14}$/, {
    message:
      'Phone number must be in international format (e.g., +966501234567)',
  })
  phoneNumber: string;
}

export class VerifyMobileOtpDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @Matches(/^\+?[1-9]\d{9,14}$/, {
    message:
      'Phone number must be in international format (e.g., +966501234567)',
  })
  phoneNumber: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  @MaxLength(6)
  @Matches(/^\d{6}$/, {
    message: 'OTP must be a 6-digit number',
  })
  otpCode: string;
}

export class SendOtpResponseDto {
  success: boolean;
  message: string;
  expiresAt: Date;
}

export class VerifyOtpResponseDto {
  success: boolean;
  message: string;
  user: UserResponseDto;
}

export class WhatsAppStatusResponseDto {
  connected: boolean;
  qrCode?: string;
}
