import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  applyDecorators,
  BadRequestException,
  PipeTransform,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsISO8601,
  isISO8601,
  IsString,
  Matches,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';

// Absence is allowed. Null must be an explicit part of a command.
export const OptionalField = () =>
  ValidateIf((_, value) => value !== undefined);
export const QueryBoolean = () =>
  applyDecorators(
    Transform(
      ({ value }) =>
        value === 'true' ? true : value === 'false' ? false : value,
      { toClassOnly: true },
    ),
    IsBoolean(),
  );
export function decimal(value: unknown) {
  return typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)
    ? Number(value)
    : NaN;
}
export const QueryInteger = (min = 1, max = 2147483647) =>
  applyDecorators(
    Transform(
      ({ value }) =>
        value === undefined || typeof value === 'number'
          ? value
          : decimal(value),
      { toClassOnly: true },
    ),
    IsInt(),
    Min(min),
    Max(max),
  );
export class PositiveIdPipe implements PipeTransform {
  transform(input: unknown) {
    const value = decimal(input);
    if (!Number.isInteger(value) || value < 1 || value > 2147483647)
      throw new BadRequestException('Invalid identifier');
    return value;
  }
}
// Give intentionally empty DTOs validation metadata without accepting any field.
export class EmptyInput {
  @ValidateIf((_, value) => value !== undefined)
  @ValidateBy({ name: 'empty', validator: { validate: () => false } })
  declare private readonly unused?: never;
}
export class PageQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number;
}
export const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
export const Identifier = () =>
  applyDecorators(IsString(), Matches(identifierPattern));
const iso = { strict: true, strictSeparator: true };
const calendar = /^\d{4}-\d\d-\d\d(?:T.*)?$/;
export const IsoDate = () =>
  applyDecorators(
    Matches(calendar),
    IsISO8601(iso),
    ValidateBy({
      name: 'calendarDate',
      validator: {
        validate: (v) =>
          typeof v === 'string' && Number.isFinite(Date.parse(v)),
      },
    }),
  );
export const DateInput = () =>
  Transform(
    ({ value }) =>
      typeof value === 'string' && calendar.test(value) && isISO8601(value, iso)
        ? new Date(value)
        : value,
    { toClassOnly: true },
  );
export const OrderedAfter = (other: string) =>
  ValidateBy({
    name: 'dateOrder',
    constraints: [other],
    validator: {
      validate(value: unknown, args: ValidationArguments) {
        const start = (args.object as Record<string, unknown>)[other];
        if (start === undefined) return true;
        if (value instanceof Date && start instanceof Date)
          return start.getTime() <= value.getTime();
        return (
          typeof start === 'string' &&
          typeof value === 'string' &&
          Date.parse(start) <= Date.parse(value)
        );
      },
      defaultMessage: () => '$property must be on or after ' + other,
    },
  });
export class DateRangeQuery {
  @ApiProperty() @IsoDate() startDate!: string;
  @ApiProperty() @IsoDate() @OrderedAfter('startDate') endDate!: string;
}
export class OptionalPeriod {
  @ApiPropertyOptional() @OptionalField() @IsoDate() fromDate?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('fromDate')
  toDate?: string;
}
export class DaysQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: 3650 })
  @OptionalField()
  @QueryInteger(1, 3650)
  days?: number;
}

// Flexible JSON is data only. Structured business objects use nested DTOs instead.
export const BoundedMetadata = () =>
  ValidateBy({
    name: 'boundedMetadata',
    validator: {
      validate(value: unknown) {
        let keys = 0;
        function valid(v: unknown, depth: number): boolean {
          if (depth > 5) return false;
          if (
            v === null ||
            typeof v === 'boolean' ||
            typeof v === 'string' ||
            (typeof v === 'number' && Number.isFinite(v))
          )
            return true;
          if (typeof v !== 'object') return false;
          return Object.entries(v).every(
            ([k, item]) =>
              ++keys <= 100 &&
              /^[\w.:-]{1,64}$/.test(k) &&
              !['prototype', 'constructor', '__proto__'].includes(k) &&
              valid(item, depth + 1),
          );
        }
        return (
          !!value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          valid(value, 0) &&
          Buffer.byteLength(JSON.stringify(value)) <= 8192
        );
      },
      defaultMessage: () => '$property must be a bounded metadata object',
    },
  });
