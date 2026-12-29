import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { EmptyInput, OptionalField } from '../../common/request-validation';
import {
  DocumentCategory,
  DocumentRequestType,
  DocumentVerificationStatus,
} from '../../core/domain/document/value-objects/document.vo';

// Keep absent keys absent. The policy enforces exactly one parent when supplied.
export class NoDocumentQuery extends EmptyInput {
  [key: string]: unknown;
}
export class DocumentParent {
  [key: string]: string | undefined;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare consultationId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare legalOpinionId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare litigationCaseId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare supportTicketId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare serviceRequestId?: string;
}
export class HistoryQuery extends DocumentParent {
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/^([1-9]\d?|100)$/)
  declare limit?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/^(0|[1-9]\d{0,4})$/)
  declare offset?: string;
}
export class DocumentList extends DocumentParent {
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/^([1-9]\d?|100)$/)
  declare limit?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/^(0|[1-9]\d{0,4}|100000)$/)
  declare offset?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare uploadedBy?: string;
  @ApiPropertyOptional({ enum: DocumentCategory })
  @OptionalField()
  @IsEnum(DocumentCategory)
  declare category?: string;
  @ApiPropertyOptional({ enum: DocumentVerificationStatus })
  @OptionalField()
  @IsEnum(DocumentVerificationStatus)
  declare verificationStatus?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @OptionalField()
  @IsIn(['true', 'false'])
  declare isVerified?: string;
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(200)
  declare searchTerm?: string;
}
export class GrantQuery extends DocumentParent {
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/^([3-9]\d|[1-5]\d{2}|600)$/)
  declare expiresIn?: string;
}
export class DownloadQuery extends DocumentParent {
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  declare grant?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @OptionalField()
  @IsIn(['true', 'false'])
  declare preview?: string;
}
export class UploadFields {
  @ApiPropertyOptional({ enum: DocumentCategory })
  @OptionalField()
  @IsEnum(DocumentCategory)
  category?: DocumentCategory;
  @ApiPropertyOptional()
  @OptionalField()
  @IsString()
  @MaxLength(2000)
  description?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @OptionalField()
  @IsIn(['true', 'false'])
  reviewRequested?: string;
}
export class UploadRequest extends UploadFields {
  @ApiPropertyOptional({ enum: DocumentRequestType })
  @OptionalField()
  @IsEnum(DocumentRequestType)
  requestType?: DocumentRequestType;
  @ApiPropertyOptional({ format: 'uuid' })
  @OptionalField()
  @IsUUID()
  requestId?: string;
}
class Review {
  @ApiPropertyOptional()
  @OptionalField()
  @Matches(/\S/)
  @MaxLength(2000)
  notes?: string;
}
export class VerifyInput extends Review {
  @ApiPropertyOptional({ enum: ['expire', 'reopen'] })
  @OptionalField()
  @IsIn(['expire', 'reopen'])
  action?: string;
}
export class RejectInput extends Review {
  @ApiProperty() @Matches(/\S/) @MaxLength(2000) reason!: string;
}
export class BulkVerify {
  @ApiProperty({
    type: [String],
    minItems: 1,
    maxItems: 100,
    uniqueItems: true,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  documentIds!: string[];
}
