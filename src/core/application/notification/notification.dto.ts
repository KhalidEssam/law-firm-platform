import { OrderedAfter, QueryInteger } from '../../../common/request-validation';
import {
  IsString,
  IsInt,
  IsEnum,
  IsUUID,
  IsIn,
  IsBoolean,
  IsArray,
  IsISO8601,
  IsObject,
  ValidateNested,
  ValidateIf,
  Min,
  Max,
  MaxLength,
  Matches,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';
import { PartialType, OmitType } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import { NotificationChannel as Channel } from '../../domain/notification/value-objects/notification-channel.enum';
import { RequestType } from '../../domain/routing/value-objects/request-type.vo';

const optional = () => ValidateIf((_, value) => value !== undefined);
const strict = () => Type(() => Object);
const text = (length: number, oneLine = false) =>
  applyDecorators(
    strict(),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    IsString(),
    MaxLength(length),
    Matches(oneLine ? /^[^\r\n]+$/ : /\S/),
  );
const code = () =>
  applyDecorators(strict(), IsString(), Matches(/^[a-z][a-z0-9_]{0,63}$/));
const event = () =>
  applyDecorators(
    strict(),
    IsString(),
    Matches(/^(?:[A-Z][A-Z0-9_]{0,79}|[a-z][a-z0-9_]{0,63})$/),
  );
const version = () => applyDecorators(IsInt(), Min(1), Max(2147483646));

export class Page {
  @optional() @QueryInteger(1, 100) limit?: number;
  @optional() @QueryInteger(0, 100000) offset?: number;
}
class Sorted extends Page {
  @optional() @IsIn(['asc', 'desc']) orderDir?: 'asc' | 'desc';
}
export class InboxQuery extends Sorted {
  @optional() @strict() @IsUUID() userId?: string;
  @optional() @event() type?: string;
  @optional() @IsIn(['true', 'false']) isRead?: string;
  @optional()
  @IsIn([
    ...Object.values(RequestType),
    'user',
    'role',
    'membership',
    'invoice',
    'transaction',
    'refund',
  ])
  relatedEntityType?: string;
  @optional() @IsISO8601({ strict: true }) fromDate?: string;
  @optional()
  @IsISO8601({ strict: true })
  @OrderedAfter('fromDate')
  toDate?: string;
  @optional() @IsIn(['createdAt', 'readAt']) orderBy?: 'createdAt' | 'readAt';
}
export class EventQuery {
  @event() eventType!: string;
}
export class PreferenceQuery extends EventQuery {
  @IsEnum(Channel) channel!: Channel;
}
export class PreferenceDto extends PreferenceQuery {
  @strict() @IsBoolean() enabled!: boolean;
}
export class PreferenceBatch {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique((p: PreferenceDto) => p?.channel + '/' + p?.eventType)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => PreferenceDto)
  preferences!: PreferenceDto[];
}
export class TemplateVariableDto {
  @strict() @Matches(/^[a-zA-Z_][a-zA-Z0-9_]{0,49}$/) name!: string;
  @optional() @text(250) description?: string;
  @strict() @IsBoolean() required!: boolean;
  @optional() @text(500, true) defaultValue?: string;
}
export class TemplateDto {
  @code() code!: string;
  @IsIn([Channel.IN_APP, Channel.EMAIL]) channel!: Channel;
  @text(120, true) name!: string;
  @optional() @text(200, true) subject?: string;
  @optional() @text(200, true) subjectAr?: string;
  @text(6000) body!: string;
  @text(6000) bodyAr!: string;
  @optional()
  @IsArray()
  @ArrayMaxSize(32)
  @ArrayUnique((v: TemplateVariableDto) => v?.name)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TemplateVariableDto)
  variables?: TemplateVariableDto[];
}
export class TemplateUpdate extends PartialType(
  OmitType(TemplateDto, ['code', 'channel'] as const),
  { skipNullProperties: false },
) {
  @strict() @version() version!: number;
}
export class VersionBody {
  @strict() @version() version!: number;
}
export class VersionQuery {
  @version() @QueryInteger() version!: number;
}
export class TemplateQuery extends Sorted {
  @optional() @IsEnum(Channel) channel?: Channel;
  @optional() @IsIn(['true', 'false']) isActive?: string;
  @optional() @text(120) search?: string;
  @optional() @IsIn(['code', 'name', 'createdAt', 'updatedAt']) orderBy?:
    | 'code'
    | 'name'
    | 'createdAt'
    | 'updatedAt';
}
export class TemplateCode {
  @code() code!: string;
}
export class RenderDto {
  @IsObject() variables!: Record<string, string>;
}
class Recipient {
  @strict() @IsUUID() userId!: string;
  @optional() @IsEnum(RequestType) relatedEntityType?: RequestType;
  @optional() @strict() @IsUUID() relatedEntityId?: string;
}
export class SendDto extends Recipient {
  @text(200, true) title!: string;
  @optional() @text(200, true) titleAr?: string;
  @text(6000) message!: string;
  @optional() @text(6000) messageAr?: string;
}
export class SendTemplateDto extends Recipient {
  @code() templateCode!: string;
  @IsObject() variables!: Record<string, string>;
}
