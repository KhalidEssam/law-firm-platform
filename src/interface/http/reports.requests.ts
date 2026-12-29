import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNumber,
  IsObject,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  Identifier,
  IsoDate,
  DateRangeQuery,
  OptionalField,
  OrderedAfter,
  PageQuery,
  QueryBoolean,
  QueryInteger,
} from '../../common/request-validation';
import {
  ReportType,
  JobStatus,
  MetricType,
} from '../../core/domain/reports/value-objects/report.vo';
import { RequestType } from '../../core/domain/sla/value-objects/request-type.vo';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ReportListQueryDto extends PageQuery {
  @ApiPropertyOptional({ enum: ReportType })
  @OptionalField()
  @IsEnum(ReportType)
  reportType?: ReportType;
  @ApiPropertyOptional({ enum: JobStatus })
  @OptionalField()
  @IsEnum(JobStatus)
  status?: JobStatus;
  @ApiPropertyOptional() @OptionalField() @Identifier() generatedBy?: string;
  @ApiPropertyOptional() @OptionalField() @IsoDate() generatedAfter?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('generatedAfter')
  generatedBefore?: string;
  @ApiPropertyOptional({ enum: ['generatedAt', 'name', 'reportType'] })
  @OptionalField()
  @IsIn(['generatedAt', 'name', 'reportType'])
  orderBy?: 'generatedAt' | 'name' | 'reportType';
  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @OptionalField()
  @IsIn(['asc', 'desc'])
  orderDirection?: 'asc' | 'desc';
}
class ReportInput {
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/\S/)
  @MaxLength(200)
  name?: string;
  @ApiPropertyOptional() @OptionalField() @IsoDate() startDate?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('startDate')
  endDate?: string;
  @ApiPropertyOptional({ enum: ['json', 'csv', 'pdf', 'excel'] })
  @OptionalField()
  @IsIn(['json', 'csv', 'pdf', 'excel'])
  format?: 'json' | 'csv' | 'pdf' | 'excel';
}
export class ProviderQuery {
  @ApiProperty() @Identifier() providerId!: string;
}
export class ProviderReport extends ReportInput {
  @ApiPropertyOptional() @OptionalField() @Identifier() providerId?: string;
}
export class OperationalReport extends ReportInput {
  @ApiPropertyOptional({ enum: RequestType })
  @OptionalField()
  @IsEnum(RequestType)
  requestType?: RequestType;
}
export class ComplianceReport extends ReportInput {
  @ApiPropertyOptional() @OptionalField() @IsBoolean() includeDetails?: boolean;
}

class Dimensions {
  [key: string]: string | undefined;
  @ApiPropertyOptional({ enum: RequestType })
  @OptionalField()
  @IsEnum(RequestType)
  declare requestType?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @Identifier()
  declare providerId?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @Identifier()
  declare subscriberId?: string;
  @ApiPropertyOptional() @OptionalField() @Identifier() declare status?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/\S/)
  @MaxLength(100)
  declare region?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/\S/)
  @MaxLength(100)
  declare category?: string;
}
export class MetricName {
  @ApiProperty() @Identifier() metricName!: string;
}
export class RecordMetricDto extends MetricName {
  @ApiProperty({ enum: MetricType })
  @IsEnum(MetricType)
  metricType!: MetricType;
  @ApiProperty() @IsNumber() value!: number;
  @ApiPropertyOptional()
  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => Dimensions)
  dimensions?: Dimensions;
}
export class RecordMetricBatchDto {
  @ApiProperty({ type: [RecordMetricDto], minItems: 1, maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RecordMetricDto)
  metrics!: RecordMetricDto[];
}
export class MetricQueryDto extends PageQuery {
  @ApiPropertyOptional() @OptionalField() @Identifier() metricName?: string;
  @ApiPropertyOptional({ enum: MetricType })
  @OptionalField()
  @IsEnum(MetricType)
  metricType?: MetricType;
  @ApiPropertyOptional() @OptionalField() @IsoDate() startDate?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('startDate')
  endDate?: string;
}
class MetricPeriod extends DateRangeQuery {
  @ApiProperty() @Identifier() metricName!: string;
}
const intervals = ['hour', 'day', 'week', 'month'] as const;
type Interval = (typeof intervals)[number];
export class AggregateMetricDto extends MetricPeriod {
  @ApiPropertyOptional({ enum: [...intervals] })
  @OptionalField()
  @IsIn(intervals)
  groupBy?: Interval;
  @ApiPropertyOptional({
    enum: [
      'requestType',
      'status',
      'providerId',
      'subscriberId',
      'region',
      'category',
    ],
  })
  @OptionalField()
  @IsIn([
    'requestType',
    'status',
    'providerId',
    'subscriberId',
    'region',
    'category',
  ])
  dimensionKey?: string;
}
export class TimeSeriesQueryDto extends MetricPeriod {
  @ApiProperty({ enum: [...intervals] }) @IsIn(intervals) interval!: Interval;
}
export class CleanupQuery {
  @ApiProperty({ minimum: 1, maximum: 3650 })
  @QueryInteger(1, 3650)
  olderThanDays!: number;
  @ApiPropertyOptional({ default: false })
  @OptionalField()
  @QueryBoolean()
  preview?: boolean;
}
