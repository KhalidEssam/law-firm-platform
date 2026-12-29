import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  BadRequestException,
  PipeTransform,
  applyDecorators,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsOptional,
} from 'class-validator';
import { Type } from 'class-transformer';
import { RequestType } from '../../core/domain/sla/value-objects/request-type.vo';
import { Priority } from '../../core/domain/sla/value-objects/priority.vo';
import {
  Identifier,
  OptionalField,
  IsoDate,
  OrderedAfter,
  PageQuery,
  QueryBoolean,
} from '../../common/request-validation';
import { requestPipe } from '../../common/request-pipe';

const minutes = () => applyDecorators(IsInt(), Min(1), Max(5256000));
export class PriorityQuery {
  @ApiPropertyOptional({ enum: Priority })
  @OptionalField()
  @IsEnum(Priority)
  declare priority?: Priority;
}
export class CreatePolicyRequestDto extends PriorityQuery {
  @ApiProperty() @Matches(/\S/) @MaxLength(150) name!: string;
  @ApiProperty({ enum: RequestType })
  @IsEnum(RequestType)
  requestType!: RequestType;
  @ApiProperty({ minimum: 1, maximum: 5256000 })
  @minutes()
  responseTime!: number;
  @ApiProperty({ minimum: 1, maximum: 5256000 })
  @minutes()
  resolutionTime!: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 5256000 })
  @OptionalField()
  @minutes()
  escalationTime?: number;
  @ApiPropertyOptional() @OptionalField() @IsBoolean() isActive?: boolean;
}
export class UpdatePolicyRequestDto {
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/\S/)
  @MaxLength(150)
  declare name?: string;
  @ApiPropertyOptional({ minimum: 1, maximum: 5256000 })
  @OptionalField()
  @minutes()
  declare responseTime?: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 5256000 })
  @OptionalField()
  @minutes()
  declare resolutionTime?: number;
  @ApiPropertyOptional({
    minimum: 1,
    maximum: 5256000,
    type: Number,
    nullable: true,
  })
  @IsOptional()
  @minutes()
  declare escalationTime?: number | null;
  @ApiPropertyOptional()
  @OptionalField()
  @IsBoolean()
  declare isActive?: boolean;
}
export class ListPoliciesQueryDto extends PageQuery {
  @ApiPropertyOptional({ enum: RequestType })
  @OptionalField()
  @IsEnum(RequestType)
  requestType?: RequestType;
  @ApiPropertyOptional() @OptionalField() @QueryBoolean() isActive?: boolean;
}
export class CalculateDeadlinesQueryDto extends PriorityQuery {
  @ApiProperty({ enum: RequestType })
  @IsEnum(RequestType)
  requestType!: RequestType;
  @ApiPropertyOptional() @OptionalField() @IsoDate() startDate?: string;
}
export class CheckStatusRequestDto {
  @ApiProperty() @Identifier() requestId!: string;
  @ApiProperty({ enum: RequestType })
  @IsEnum(RequestType)
  requestType!: RequestType;
  @ApiProperty({ enum: Priority }) @IsEnum(Priority) priority!: Priority;
  @ApiProperty() @IsoDate() createdAt!: string;
  @ApiProperty()
  @IsoDate()
  @OrderedAfter('createdAt')
  responseDeadline!: string;
  @ApiProperty()
  @IsoDate()
  @OrderedAfter('responseDeadline')
  resolutionDeadline!: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('createdAt')
  escalationDeadline?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('createdAt')
  respondedAt?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('createdAt')
  resolvedAt?: string;
}
class Batch {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CheckStatusRequestDto)
  items!: CheckStatusRequestDto[];
}
// Keep the existing top-level array wire format.
export class SlaBatchPipe implements PipeTransform {
  async transform(items: unknown) {
    if (!Array.isArray(items) || items.length > 100)
      throw new BadRequestException('Expected 1 to 100 items');
    const dto: Batch = await requestPipe().transform(
      { items },
      { type: 'body', metatype: Batch },
    );
    return dto.items;
  }
}
