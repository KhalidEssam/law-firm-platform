import { OrderedAfter } from '../../../../common/request-validation';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { TicketCategoryEnum } from '../../../domain/support-ticket/value-objects/ticket-category.vo';
import { TicketStatusEnum } from '../../../domain/support-ticket/value-objects/ticket-status.vo';
import { PriorityEnum } from '../../../domain/billing/value-objects/priority.vo';

// Read the original value so implicit conversion cannot turn "false" into true,
// a numeric subject into text, or an empty query parameter into zero.
function original({ obj, key }: TransformFnParams): unknown {
  return (obj as Record<string, unknown>)[key];
}
function text(p: TransformFnParams) {
  const v = original(p);
  return typeof v === 'string' ? v.trim() : v;
}
function integer(p: TransformFnParams) {
  const v = original(p);
  return typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
}
function optional() {
  return ValidateIf((_, value: unknown) => value !== undefined);
}
export class CreateSupportTicketDto {
  @Transform(text) @IsString() @Length(5, 200) subject: string;
  @Transform(text) @IsString() @Length(20, 10000) description: string;
  @Transform(original) @IsEnum(TicketCategoryEnum) category: TicketCategoryEnum;
}
export class UpdateSupportTicketDto {
  @optional() @Transform(text) @IsString() @Length(5, 200) subject?: string;
  @optional()
  @Transform(text)
  @IsString()
  @Length(20, 10000)
  description?: string;
}
export class AssignTicketDto {
  @Transform(original) @IsUUID() assignedTo: string;
}
export class UpdateTicketPriorityDto {
  @Transform(original) @IsEnum(PriorityEnum) priority: PriorityEnum;
}
export class PageDto {
  @optional() @Transform(integer) @IsInt() @Min(1) @Max(100) limit?: number;
  @optional() @Transform(integer) @IsInt() @Min(0) @Max(100000) offset?: number;
}
export class OverdueDto extends PageDto {
  @optional()
  @Transform(integer)
  @IsInt()
  @Min(1)
  @Max(3650)
  maxAgeDays?: number;
}
export class PeriodDto {
  @optional()
  @Transform(original)
  @IsISO8601({ strict: true, strictSeparator: true })
  fromDate?: string;
  @optional()
  @Transform(original)
  @IsISO8601({ strict: true, strictSeparator: true })
  @OrderedAfter('fromDate')
  toDate?: string;
}
export class ListSupportTicketsQueryDto extends PageDto {
  @optional()
  @Transform(original)
  @IsISO8601({ strict: true, strictSeparator: true })
  fromDate?: string;
  @optional()
  @Transform(original)
  @IsISO8601({ strict: true, strictSeparator: true })
  @OrderedAfter('fromDate')
  toDate?: string;
  @optional() @Transform(original) @IsUUID() subscriberId?: string;
  @optional() @Transform(original) @IsUUID() assignedTo?: string;
  @optional()
  @Transform(original)
  @IsEnum(TicketStatusEnum)
  status?: TicketStatusEnum;
  @optional()
  @Transform(original)
  @IsEnum(TicketCategoryEnum)
  category?: TicketCategoryEnum;
  @optional()
  @Transform(original)
  @IsEnum(PriorityEnum)
  priority?: PriorityEnum;
  @optional()
  @Transform((p) => {
    const v = original(p);
    return v === 'true' ? true : v === 'false' ? false : v;
  })
  @IsBoolean()
  isUnassigned?: boolean;
  @optional()
  @Transform(original)
  @IsIn(['createdAt', 'updatedAt', 'priority', 'resolvedAt'])
  orderBy?: 'createdAt' | 'updatedAt' | 'priority' | 'resolvedAt';
  @optional() @Transform(original) @IsIn(['asc', 'desc']) orderDir?:
    | 'asc'
    | 'desc';
}
