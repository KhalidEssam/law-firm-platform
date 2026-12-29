import {
  OrderedAfter,
  QueryInteger,
  EmptyInput,
} from '../../../common/request-validation';
import { ExactInput } from '../payments/exact-input';
import { Type, Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
  ArrayMaxSize,
} from 'class-validator';
import {
  CaseTypeEnum,
  CaseStatusEnum,
} from '../../domain/litigation-case/value-objects/litigation-case.vo';
import type { Currency } from '@prisma/client';

const OptionalField = () =>
  ValidateIf((_, value: unknown) => value !== undefined);
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const currencies = ['SAR', 'USD', 'EUR', 'EGP'];
class Contact {
  @OptionalField() @IsString() @Length(1, 254) email?: string;
  @OptionalField() @IsString() @Length(1, 40) phone?: string;
  @OptionalField() @IsString() @Length(1, 500) address?: string;
}
class Representative {
  @IsString() @Length(1, 200) name: string;
  @OptionalField() @IsString() @Length(1, 100) licenseNumber?: string;
  @OptionalField() @IsString() @Length(1, 254) contact?: string;
}
class Party {
  @IsString() @Length(1, 200) name: string;
  @OptionalField() @IsString() @Length(1, 200) nameAr?: string;
  @IsIn(['individual', 'company', 'government']) type: string;
  @OptionalField() @IsString() @Length(1, 100) idNumber?: string;
  @OptionalField() @IsString() @Length(1, 100) commercialRegister?: string;
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => Contact)
  contact?: Contact;
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => Representative)
  legalRepresentative?: Representative;
}
class CaseDetailsDto {
  @OptionalField() @IsString() @Length(1, 100) courtFileNumber?: string;
  @OptionalField() @IsString() @Length(1, 200) courtName?: string;
  @OptionalField() @IsString() @Length(1, 500) courtLocation?: string;
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => Party)
  plaintiff?: Party;
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => Party)
  defendant?: Party;
  @OptionalField()
  @IsArray()
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => Party)
  witnesses?: Party[];
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  claimAmount?: number;
  @OptionalField() @IsIn(currencies) claimCurrency?: Currency;
  @OptionalField() @IsISO8601({ strict: true }) filingDate?: string;
  @OptionalField()
  @IsArray()
  @ArrayMaxSize(100)
  @IsISO8601({ strict: true }, { each: true })
  hearingDates?: string[];
}
class QuoteItem {
  @IsString() @Length(1, 200) item: string;
  @ExactInput() @IsNumber() @Min(0) amount: number;
  @OptionalField() @IsString() @Length(1, 1000) description?: string;
}
class QuoteDetailsDto {
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  baseAmount?: number;
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  courtFees?: number;
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  expertFees?: number;
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  administrativeFees?: number;
  @OptionalField() @IsBoolean() contingencyFee?: boolean;
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0)
  @Max(100)
  contingencyPercentage?: number;
  @OptionalField() @IsString() @Length(1, 3000) notes?: string;
  @OptionalField()
  @IsArray()
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => QuoteItem)
  breakdown?: QuoteItem[];
}
class EditableDetails {
  @OptionalField()
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  courtName?: string;
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => CaseDetailsDto)
  caseDetails?: CaseDetailsDto;
}
export class CreateCaseDto extends EditableDetails {
  @IsEnum(CaseTypeEnum) caseType: CaseTypeEnum;
  @OptionalField()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  caseSubtype?: string;
  @Transform(trim) @IsString() @Length(10, 200) title: string;
  @Transform(trim) @IsString() @Length(50, 5000) description: string;
}
export class UpdateCaseDto extends EditableDetails {
  @OptionalField() @Transform(trim) @IsString() @Length(10, 200) title?: string;
  @OptionalField()
  @Transform(trim)
  @IsString()
  @Length(50, 5000)
  description?: string;
}
export class AssignCaseDto {
  @IsUUID() providerId: string;
}
export class SendQuoteDto {
  @ExactInput()
  @IsNumber()
  @Min(0.01)
  @Max(999999999999)
  amount: number;
  @IsIn(currencies) currency: Currency;
  @IsISO8601({ strict: true }) validUntil: string;
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => QuoteDetailsDto)
  quoteDetails?: QuoteDetailsDto;
}
export class AcceptQuoteDto {
  @IsInt() @Min(1) quoteVersion: number;
}
export class PaidDto {
  @IsString() @Matches(/^\S{1,200}$/) paymentReference: string;
  @OptionalField()
  @ExactInput()
  @IsNumber()
  @Min(0.01)
  amount?: number;
  @OptionalField() @IsIn(currencies) currency?: Currency;
}
export class RefundDto {
  @IsString() @Matches(/^\S{1,200}$/) refundReference: string;
}
export class ReasonDto {
  @OptionalField() @Transform(trim) @IsString() @Length(1, 500) reason?: string;
}
export class EmptyCaseDto extends EmptyInput {}
export class CaseQuery {
  @OptionalField() @IsUUID() subscriberId?: string;
  @OptionalField() @IsUUID() assignedProviderId?: string;
  @OptionalField() @IsEnum(CaseTypeEnum) caseType?: CaseTypeEnum;
  @OptionalField() @IsEnum(CaseStatusEnum, { each: true }) status?:
    | CaseStatusEnum
    | CaseStatusEnum[];
  @OptionalField()
  @IsIn(['pending', 'paid', 'refunded', 'failed', 'reconciliation_required'])
  paymentStatus?:
    | 'pending'
    | 'paid'
    | 'refunded'
    | 'failed'
    | 'reconciliation_required';
  @OptionalField() @IsString() @Length(1, 150) searchTerm?: string;
  @OptionalField() @IsISO8601({ strict: true }) submittedFrom?: string;
  @OptionalField()
  @IsISO8601({ strict: true })
  @OrderedAfter('submittedFrom')
  submittedTo?: string;
  @OptionalField() @IsISO8601({ strict: true }) closedFrom?: string;
  @OptionalField()
  @IsISO8601({ strict: true })
  @OrderedAfter('closedFrom')
  closedTo?: string;
  @OptionalField()
  @QueryInteger(1, 10000)
  page?: number;
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;
  @OptionalField()
  @IsIn([
    'createdAt',
    'updatedAt',
    'submittedAt',
    'closedAt',
    'caseNumber',
    'status',
    'title',
  ])
  sortBy?: string;
  @OptionalField() @IsIn(['asc', 'desc']) sortOrder?: 'asc' | 'desc';
}
