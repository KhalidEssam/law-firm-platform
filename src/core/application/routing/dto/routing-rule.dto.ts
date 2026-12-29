import {
  IsString,
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { QueryInteger } from '../../../../common/request-validation';
import { applyDecorators } from '@nestjs/common';
import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { RequestType } from '../../../domain/routing/value-objects/request-type.vo';
import { RoutingStrategy } from '../../../domain/routing/value-objects/routing-strategy.vo';

const optional = () => ValidateIf((_, value) => value !== undefined);
// Disable implicit primitive coercion for JSON. In particular, Boolean("false") is true.
const strict = () => Type(() => Object);
const text = (limit = 100) =>
  applyDecorators(
    strict(),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    IsString(),
    Matches(/\S/),
    MaxLength(limit),
  );
const list = (ids = false) =>
  applyDecorators(
    optional(),
    IsArray(),
    ArrayNotEmpty(),
    ArrayMaxSize(50),
    ArrayUnique(),
    IsString({ each: true }),
    MaxLength(100, { each: true }),
    ids
      ? IsUUID('all', { each: true })
      : Matches(/^\S(?:.*\S)?$/, { each: true }),
  );
const amount = () =>
  applyDecorators(optional(), strict(), IsNumber(), Min(0), Max(1e12));
const versionField = () => applyDecorators(IsInt(), Min(1), Max(2147483646));

class Conditions {
  @list() categories?: string[];
  @list() excludeCategories?: string[];
  @list() urgencies?: string[];
  @list() subscriberTiers?: string[];
  @list() regions?: string[];
  @list() specializations?: string[];
  @amount() minAmount?: number;
  @amount() maxAmount?: number;
}
class Targets {
  @list(true) providerIds?: string[];
  @list(true) excludeProviderIds?: string[];
  @list() specializations?: string[];
  @list() regions?: string[];
  @optional() @strict() @IsNumber() @Min(1) @Max(5) minRating?: number;
  @optional() @strict() @IsInt() @Min(1) @Max(10000) maxActiveRequests?: number;
  @optional() @strict() @IsBoolean() requireCertification?: boolean;
  @optional() @strict() @IsInt() @Min(0) @Max(100) minExperienceYears?: number;
}

export class CreateRoutingRuleDto {
  @text(150) name!: string;
  @IsEnum(RequestType) requestType!: RequestType;
  @IsEnum(RoutingStrategy) routingStrategy!: RoutingStrategy;
  @optional() @strict() @IsInt() @Min(0) @Max(10000) priority?: number;
  @optional()
  @IsObject()
  @ValidateNested()
  @Type(() => Conditions)
  conditions?: Conditions;
  @optional()
  @IsObject()
  @ValidateNested()
  @Type(() => Targets)
  targetProviders?: Targets;
}
export class UpdateRoutingRuleDto extends PartialType(CreateRoutingRuleDto, {
  skipNullProperties: false,
}) {
  @strict() @versionField() version!: number;
}
export class RuleVersionDto {
  @strict() @versionField() version!: number;
}
export class DeleteRuleQuery {
  @versionField() @QueryInteger() version!: number;
}
export class FilterRoutingRulesDto {
  @optional() @IsEnum(RequestType) requestType?: RequestType;
  @optional() @IsIn(['true', 'false']) isActive?: string;
  @optional() @text() search?: string;
  @optional() @QueryInteger(1, 100) limit?: number;
  @optional() @QueryInteger(0, 100000) offset?: number;
}
export class TestRoutingRuleDto {
  @IsEnum(RequestType) requestType!: RequestType;
  @optional() @text() category?: string;
  @optional() @text() urgency?: string;
  @optional() @text() subscriberTier?: string;
  @amount() amount?: number;
  @optional() @text() region?: string;
  @list() specializations?: string[];
}
export class AutoAssignRequestDto {
  @strict() @IsUUID() requestId!: string;
  @IsEnum(RequestType) requestType!: RequestType;
}
export class ReassignRequestDto extends AutoAssignRequestDto {
  @strict() @IsUUID() newProviderId!: string;
  @text(500) reason!: string;
}
export interface AssignmentResult {
  success: boolean;
  requestId: string;
  providerId?: string;
  ruleId?: string;
  strategy?: string;
  reason?: string;
}

/**
 * Provider workload information
 */
export interface ProviderWorkload {
  providerId: string;
  providerName: string;
  activeRequests: number;
  pendingRequests: number;
  inProgressRequests: number;
  completedToday: number;
  rating?: number;
  specializations?: string[];
  isAvailable: boolean;
}
