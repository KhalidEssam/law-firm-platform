import { SupportTicketAccessPolicy } from '../../support-ticket/support-ticket-access.policy';
import {
  requireActiveActor,
  type AuthorizationActor,
} from '../../auth/authorization-actor';
import { OpinionDocuments } from '../../legal-opinion/opinion-documents';
import { LitigationDocuments } from '../../litigation-case/litigation-documents';
// ============================================
// UPLOAD DOCUMENT USE CASE
// ============================================

import {
  Injectable,
  Inject,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as path from 'path';
import { Document } from '../../../domain/document/entities/document.entity';
import type { IDocumentRepository } from '../../../domain/document/ports/document.repository';
import { DOCUMENT_REPOSITORY } from '../../../domain/document/ports/document.repository';
import {
  DEFAULT_MAX_FILE_SIZE,
  DocumentCategory,
  DocumentRequestType,
  DocumentVerificationStatus,
  isValidFileType,
  isValidFileSize,
} from '../../../domain/document/value-objects/document.vo';
import { DocumentStorageService } from '../services/storage/document-storage.service';
import { requirePrivate } from '../private-file';
import { DocumentAccessPolicy as Policy } from '../document-access.policy';

export interface UploadDocumentDTO {
  actor: AuthorizationActor;
  uploadedBy: string;
  file: {
    buffer: Buffer;
    originalName: string;
    mimeType: string;
    size: number;
  };
  // Optional request association
  requestType?: DocumentRequestType;
  requestId?: string;
  // Metadata
  category?: DocumentCategory;
  description?: string;
  reviewRequested?: boolean;
}

export interface UploadDocumentResult {
  success: boolean;
  document?: Document;
  error?: string;
}

@Injectable()
export class UploadDocumentUseCase {
  constructor(
    private readonly opinions: OpinionDocuments,
    private readonly litigation: LitigationDocuments,
    private readonly tickets: SupportTicketAccessPolicy,
    @Inject(DOCUMENT_REPOSITORY)
    private readonly repository: IDocumentRepository,
    private readonly storageService: DocumentStorageService,
  ) {}

  // Allowed file extensions for security
  private readonly allowedExtensions = [
    '.pdf',
    '.doc',
    '.docx',
    '.xls',
    '.xlsx',
    '.ppt',
    '.pptx',
    '.jpg',
    '.jpeg',
    '.png',
    '.gif',
    '.webp',
    '.svg',
    '.txt',
    '.csv',
    '.rtf',
    '.odt',
    '.ods',
  ];

  async execute(dto: UploadDocumentDTO): Promise<UploadDocumentResult> {
    requireActiveActor(dto.actor);
    if (dto.actor.userId !== dto.uploadedBy) throw new ForbiddenException();
    if (dto.requestType !== undefined || dto.requestId !== undefined) {
      if (
        !dto.requestType ||
        !Object.values(DocumentRequestType).includes(dto.requestType) ||
        !dto.requestId ||
        dto.reviewRequested
      )
        throw new BadRequestException();
      Policy.id(dto.requestId);
    }
    if (
      dto.category !== undefined &&
      !Object.values(DocumentCategory).includes(dto.category)
    )
      throw new BadRequestException();
    if (
      dto.description !== undefined &&
      (typeof dto.description !== 'string' || dto.description.length > 2000)
    )
      throw new BadRequestException();
    if (
      !dto.file.size ||
      dto.file.size !== dto.file.buffer.length ||
      dto.file.size > DEFAULT_MAX_FILE_SIZE
    )
      throw new BadRequestException();
    if (dto.requestType === DocumentRequestType.SERVICE_REQUEST)
      await this.repository.checkServiceUpload(
        dto.actor,
        Policy.id(dto.requestId!),
      );
    if (dto.requestType === DocumentRequestType.CONSULTATION)
      throw new BadRequestException(
        'Upload a standalone file and attach its ID through the consultation endpoint',
      );
    const ticket = dto.requestType === DocumentRequestType.SUPPORT_TICKET;
    if (ticket) await this.tickets.upload(dto.actor, dto.requestId);
    const litigation = dto.requestType === DocumentRequestType.LITIGATION_CASE;
    if (litigation) await this.litigation.upload(dto.actor, dto.requestId);
    const opinion = dto.requestType === DocumentRequestType.LEGAL_OPINION;
    if (opinion) await this.opinions.upload(dto.actor, dto.requestId);
    const fileExtension = path.extname(dto.file.originalName).toLowerCase();
    if (!this.allowedExtensions.includes(fileExtension)) {
      throw new BadRequestException(
        `File extension ${fileExtension} is not allowed. Allowed extensions: ${this.allowedExtensions.join(', ')}`,
      );
    }

    // Validate file type (MIME type)
    if (!isValidFileType(dto.file.mimeType)) {
      throw new BadRequestException(
        `File type ${dto.file.mimeType} is not allowed`,
      );
    }

    // Validate file size
    if (!isValidFileSize(dto.file.size, dto.category)) {
      throw new BadRequestException(
        `File size exceeds maximum allowed for category ${dto.category || 'default'}`,
      );
    }

    // Check if storage is available
    const uploadResult = await this.storageService.upload({
      buffer: dto.file.buffer,
      fileName: dto.file.originalName,
      mimeType: dto.file.mimeType,
    });
    if (!uploadResult.success) throw new ServiceUnavailableException();
    const document = Document.create({
      resourceType: uploadResult.resourceType,
      deliveryMode: uploadResult.deliveryMode,
      storageVersion: uploadResult.storageVersion,
      reviewRequested: dto.reviewRequested,
      uploadedBy: dto.uploadedBy,
      fileName: dto.file.originalName,
      // The legacy consultation entity still requires a valid URL. Never persist a delivery URL.
      fileUrl: 'https://private.invalid/document',
      fileType: dto.file.mimeType,
      fileSize: dto.file.size,
      storageProvider: uploadResult.provider,
      publicId: uploadResult.publicId,
      category: dto.category,
      description: dto.description,
      ...this.getRequestAssociation(dto.requestType, dto.requestId),
      isVerified: false,
      verificationStatus: DocumentVerificationStatus.PENDING,
      uploadedAt: new Date(),
    });
    requirePrivate(document);
    if (ticket) await this.tickets.upload(dto.actor, dto.requestId, document);
    else if (litigation)
      await this.litigation.upload(dto.actor, dto.requestId, document);
    else if (opinion)
      await this.opinions.upload(dto.actor, dto.requestId, document);
    else await this.repository.create(dto.actor, document);
    return { success: true, document };
  }
  private getRequestAssociation(
    requestType?: DocumentRequestType,
    requestId?: string,
  ): Partial<{
    consultationId: string;
    legalOpinionId: string;
    serviceRequestId: string;
    litigationCaseId: string;
    supportTicketId: string;
  }> {
    if (!requestType || !requestId) {
      return {};
    }

    switch (requestType) {
      case DocumentRequestType.LEGAL_OPINION:
        return { legalOpinionId: requestId };
      case DocumentRequestType.SERVICE_REQUEST:
        return { serviceRequestId: requestId };
      case DocumentRequestType.LITIGATION_CASE:
        return { litigationCaseId: requestId };
      case DocumentRequestType.SUPPORT_TICKET:
        return { supportTicketId: requestId };
      default:
        return {};
    }
  }
}
