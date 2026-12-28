import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';

const optional = () => ValidateIf((_o, value) => value !== undefined);
const text = (limit = 160) =>
  applyDecorators(IsString(), Matches(/^\S(?:[\s\S]*\S)?$/), MaxLength(limit));
const hours = () => Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const years = () => applyDecorators(IsInt(), Min(0), Max(80));
const money = () =>
  applyDecorators(IsNumber({ maxDecimalPlaces: 2 }), Min(0), Max(100000000));
export class ProfileEdit {
  @optional() @text(2000) description?: string;
  @optional() @text(2000) descriptionAr?: string;
  @optional() @IsEmail() @MaxLength(254) businessEmail?: string;
  @optional() @Matches(/^\+?[\d ()-]{6,30}$/) businessPhone?: string;
  @optional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(500)
  website?: string;
}
export class ProfileCreate extends ProfileEdit {
  @text(200) organizationName!: string;
  @optional() @text(200) organizationNameAr?: string;
  @Matches(/^[a-zA-Z0-9-]{1,80}$/) licenseNumber!: string;
  @optional() @text(80) taxNumber?: string;
}
class Skills {
  @optional()
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^\S.{0,99}$/, { each: true })
  specializations?: string[];
}
export class TeamCreate extends Skills {
  @text() providerId!: string;
  @text() userId!: string;
  @IsIn(['lawyer', 'account_manager', 'assistant']) role!:
    | 'lawyer'
    | 'account_manager'
    | 'assistant';
}
export class TeamEdit extends Skills {
  @optional() @IsBoolean() canAcceptRequests?: boolean;
}
export class Price {
  @IsIn(['fixed', 'hourly', 'range']) type!: 'fixed' | 'hourly' | 'range';
  @IsIn(['SAR', 'USD', 'EUR', 'EGP']) currency!: string;
  @optional() @money() amount?: number;
  @optional() @money() minAmount?: number;
  @optional() @money() maxAmount?: number;
}
class Priced {
  @optional() @IsObject() @ValidateNested() @Type(() => Price) pricing?: Price;
}
export class ServiceCreate extends Priced {
  @text() providerId!: string;
  @text() serviceId!: string;
}
export class ServiceEdit extends Priced {
  @optional() @IsBoolean() isActive?: boolean;
}
export class ScheduleCreate {
  @text() providerId!: string;
  @IsInt() @Min(0) @Max(6) dayOfWeek!: number;
  @hours() startTime!: string;
  @hours() endTime!: string;
}
export class ScheduleEdit {
  @optional() @hours() startTime?: string;
  @optional() @hours() endTime?: string;
  @optional() @IsBoolean() isAvailable?: boolean;
}
class Descriptions {
  @optional() @text(1500) description?: string;
  @optional() @text(1500) descriptionAr?: string;
}
export class CatalogCreate extends Descriptions {
  @text() name!: string;
  @text() nameAr!: string;
  @text() category!: string;
}
export class CatalogEdit extends Descriptions {
  @optional() @text() name?: string;
  @optional() @text() nameAr?: string;
  @optional() @text() category?: string;
}
export class ExpertiseCreate {
  @text() providerId!: string;
  @text() specializationId!: string;
  @optional() @years() experienceYears?: number;
}
export class ExpertiseEdit {
  @years() experienceYears!: number;
}
export class Credential {
  @text(100) @Matches(/^[^/]+$/) name!: string;
  @text() issuingAuthority!: string;
  @text() certificateNumber!: string;
  @years() experienceYears!: number;
  @IsISO8601({ strict: true }) expiryDate!: string;
}
export class CaseResult {
  @text() caseId!: string;
}
export class Page {
  @optional() @Matches(/^(?:[1-9]\d?|100)$/) limit?: string;
  @optional() @Matches(/^\d{1,6}$/) offset?: string;
}
export class CatalogQuery extends Page {
  @optional() @text() category?: string;
  @optional() @text() searchTerm?: string;
}
export class ExpertiseQuery extends Page {
  @optional() @text() providerId?: string;
  @optional() @text() specializationId?: string;
  @optional() @IsIn(['true', 'false']) isCertified?: string;
  @optional() @Matches(/^(?:[0-7]?\d|80)$/) minExperienceYears?: string;
}
export class DayQuery {
  @optional() @Matches(/^[0-6]$/) dayOfWeek?: string;
}
export class Empty {
  @ValidateIf((_o, v) => v !== undefined) @IsIn([]) readonly unused?: never;
}
