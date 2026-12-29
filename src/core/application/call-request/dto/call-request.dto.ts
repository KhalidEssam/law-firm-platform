import {
  OrderedAfter,
  QueryInteger,
  EmptyInput,
} from '../../../../common/request-validation';
import { Transform } from 'class-transformer';
import {
  IsString,
  ValidateIf,
  IsIn,
  Matches,
  IsDateString,
  IsInt,
  IsEnum,
  IsUUID,
  Min,
  Max,
  IsUrl,
  MinLength,
  MaxLength,
} from 'class-validator';
import { CallStatus } from '../../../domain/call-request/value-objects/call-status.vo';
import { CallPlatformType } from '../../../domain/call-request/value-objects/call-platform.vo';

const OptionalField = () =>
  ValidateIf((_, value: unknown) => value !== undefined);
const https = () =>
  IsUrl({ protocols: ['https'], require_protocol: true, disallow_auth: true });
export class EmptyCallDto extends EmptyInput {}
export class CreateCallRequestDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  purpose: string;

  @OptionalField()
  @IsString()
  @MaxLength(100)
  consultationType?: string;

  @OptionalField()
  @IsDateString({ strict: true })
  preferredDate?: string;

  @OptionalField()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  preferredTime?: string;
}

export class ScheduleCallDto {
  @IsDateString({ strict: true })
  scheduledAt: string;

  @IsInt()
  @Min(15)
  @Max(120)
  durationMinutes: number;

  @OptionalField()
  @IsEnum(CallPlatformType)
  platform?: CallPlatformType;

  @OptionalField()
  @https()
  @MaxLength(2048)
  callLink?: string;
}

export class AssignProviderDto {
  @IsUUID()
  providerId: string;
}

export class RescheduleCallDto {
  @IsDateString({ strict: true })
  scheduledAt: string;

  @OptionalField()
  @IsInt()
  @Min(15)
  @Max(120)
  durationMinutes?: number;

  @OptionalField()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class EndCallDto {
  @OptionalField()
  @https()
  @MaxLength(2048)
  recordingUrl?: string;
}

export class CancelCallDto {
  @OptionalField()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpdateCallLinkDto {
  @https()
  @MaxLength(2048)
  callLink: string;

  @OptionalField()
  @IsEnum(CallPlatformType)
  platform?: CallPlatformType;
}

export class PageDto {
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number;
}
export class DateRangeDto {
  @IsDateString({ strict: true }) startDate: string;
  @IsDateString({ strict: true }) @OrderedAfter('startDate') endDate: string;
}
export class ScheduledQueryDto extends PageDto {
  @IsDateString({ strict: true }) startDate: string;
  @IsDateString({ strict: true }) @OrderedAfter('startDate') endDate: string;
  @OptionalField() @IsUUID() providerId?: string;
}
export class AvailabilityDto {
  @IsDateString({ strict: true }) scheduledAt: string;
  @QueryInteger(15, 120) durationMinutes: number;
}
export class GetCallRequestsQueryDto extends PageDto {
  @OptionalField()
  @IsUUID()
  subscriberId?: string;

  @OptionalField()
  @IsUUID()
  providerId?: string;

  @OptionalField()
  @IsEnum(CallStatus)
  status?: CallStatus;

  @OptionalField()
  @IsString()
  @MaxLength(100)
  consultationType?: string;

  @OptionalField()
  @IsDateString({ strict: true })
  scheduledAfter?: string;

  @OptionalField()
  @IsDateString({ strict: true })
  @OrderedAfter('scheduledAfter')
  scheduledBefore?: string;

  @OptionalField()
  @IsIn(['createdAt', 'scheduledAt', 'updatedAt'])
  orderBy?: 'createdAt' | 'scheduledAt' | 'updatedAt';

  @OptionalField()
  @IsIn(['asc', 'desc'])
  orderDirection?: 'asc' | 'desc';
}
