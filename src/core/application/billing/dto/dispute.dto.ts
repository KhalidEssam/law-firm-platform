import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  QueryInteger,
  OptionalField,
  IsoDate,
  OrderedAfter,
  BoundedMetadata,
} from '../../../../common/request-validation';
import { IsIn, IsString, MinLength } from 'class-validator';
// ============================================
// DISPUTE DTOs
// src/core/application/billing/dto/dispute.dto.ts
// ============================================

// ============================================
// INPUT DTOs
// ============================================

export class CreateDisputeDto {
  // Legacy clients may echo the authenticated account.
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  userId?: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  reason: string;

  @ApiProperty()
  @IsString()
  @MinLength(20)
  description: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  consultationId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  legalOpinionId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  serviceRequestId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  litigationCaseId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @BoundedMetadata()
  evidence?: Record<string, unknown>;

  @ApiPropertyOptional({ enum: ['low', 'normal', 'high', 'urgent'] })
  @OptionalField()
  @IsIn(['low', 'normal', 'high', 'urgent'])
  priority?: string;
}

export class EscalateDisputeDto {
  @ApiProperty()
  @IsString()
  escalatedTo: string;
}

export class ResolveDisputeDto {
  @ApiProperty()
  @IsString()
  @MinLength(10)
  resolution: string;
}

export class UpdateDisputePriorityDto {
  @ApiProperty({ enum: ['low', 'normal', 'high', 'urgent'] })
  @IsIn(['low', 'normal', 'high', 'urgent'])
  priority: string;
}

export class AddDisputeEvidenceDto {
  @ApiProperty()
  @BoundedMetadata()
  evidence: Record<string, unknown>;
}

export class ListDisputesQueryDto {
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  userId?: string;

  @ApiPropertyOptional({
    enum: ['open', 'under_review', 'resolved', 'escalated', 'closed'],
  })
  @OptionalField()
  @IsIn(['open', 'under_review', 'resolved', 'escalated', 'closed'])
  status?: string;

  @ApiPropertyOptional({ enum: ['low', 'normal', 'high', 'urgent'] })
  @OptionalField()
  @IsIn(['low', 'normal', 'high', 'urgent'])
  priority?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  resolvedBy?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  escalatedTo?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  consultationId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  legalOpinionId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  serviceRequestId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  litigationCaseId?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  fromDate?: string;

  @ApiPropertyOptional()
  @OptionalField()
  @IsoDate()
  @OrderedAfter('fromDate')
  toDate?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number;

  @ApiPropertyOptional({
    enum: ['createdAt', 'priority', 'resolvedAt', 'escalatedAt'],
  })
  @OptionalField()
  @IsIn(['createdAt', 'priority', 'resolvedAt', 'escalatedAt'])
  orderBy?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @OptionalField()
  @IsIn(['asc', 'desc'])
  orderDir?: string;
}

// ============================================
// OUTPUT DTOs
// ============================================

export class DisputeResponseDto {
  id: string;
  userId: string;
  consultationId?: string;
  legalOpinionId?: string;
  serviceRequestId?: string;
  litigationCaseId?: string;
  reason: string;
  description: string;
  evidence?: Record<string, unknown>;
  status: string;
  priority: string;
  resolution?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  escalatedAt?: string;
  escalatedTo?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  ageInDays: number;
  createdAt: string;
  updatedAt: string;
}

export class DisputeListResponseDto {
  disputes: DisputeResponseDto[];
  total: number;
  limit: number;
  offset: number;
}

export class DisputeStatisticsResponseDto {
  totalOpen: number;
  totalUnderReview: number;
  totalEscalated: number;
  totalResolved: number;
  totalClosed: number;
  averageResolutionTime: number | null;
  byPriority: {
    low: number;
    normal: number;
    high: number;
    urgent: number;
  };
}
