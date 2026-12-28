import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { SupportTicketAccessPolicy } from '../../core/application/support-ticket/support-ticket-access.policy';
import { OpinionDocuments } from '../../core/application/legal-opinion/opinion-documents';
import { LitigationDocuments } from '../../core/application/litigation-case/litigation-documents';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
// ============================================
// DOCUMENT CONTROLLER
// src/interface/http/document.controller.ts
// ============================================

import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ParseFilePipe,
  MaxFileSizeValidator,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { StrictRateLimit } from '../../common/decorators/throttle.decorator';

// Use Cases
import {
  UploadDocumentUseCase,
  VerifyDocumentUseCase,
  DeleteDocumentUseCase,
  GetDocumentUseCase,
  ListDocumentsUseCase,
} from '../../core/application/document/use-cases';

// Value Objects
import {
  DocumentCategory,
  DocumentRequestType,
  DocumentVerificationStatus,
  DEFAULT_MAX_FILE_SIZE,
} from '../../core/domain/document/value-objects/document.vo';

// Storage Service
import { DocumentStorageService } from '../../core/application/document/services/storage/document-storage.service';

@LocalGrants(true)
@Controller('documents')
export class DocumentController {
  constructor(
    private readonly opinions: OpinionDocuments,
    private readonly litigation: LitigationDocuments,
    private readonly tickets: SupportTicketAccessPolicy,
    private readonly uploadDocument: UploadDocumentUseCase,
    private readonly verifyDocument: VerifyDocumentUseCase,
    private readonly deleteDocument: DeleteDocumentUseCase,
    private readonly getDocument: GetDocumentUseCase,
    private readonly listDocuments: ListDocumentsUseCase,
    private readonly storageService: DocumentStorageService,
  ) {}

  // ============================================
  // STORAGE STATUS
  // ============================================

  @Get('storage/status')
  @Roles('admin')
  async getStorageStatus() {
    return this.storageService.getStatus();
  }

  // ============================================
  // UPLOAD ENDPOINTS
  // ============================================

  @Post('upload')
  @StrictRateLimit() // 5 requests per minute - prevent abuse
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  async upload(
    @CurrentUser() actor: AuthorizationActor,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: DEFAULT_MAX_FILE_SIZE }),
        ],
      }),
    )
    file: Express.Multer.File,
    @Body('requestType') requestType?: string,
    @Body('requestId') requestId?: string,
    @Body('category') category?: string,
    @Body('description') description?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const result = await this.uploadDocument.execute({
      uploadedBy: actor.userId,
      actor,
      file: {
        buffer: file.buffer,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
      },
      requestType: requestType as DocumentRequestType,
      requestId,
      category: category as DocumentCategory,
      description,
    });

    if (!result.success) {
      throw new BadRequestException(result.error);
    }

    return {
      id: result.document!.id,
      fileName: result.document!.fileName,
      fileUrl: result.document!.fileUrl,
      fileType: result.document!.fileType,
      fileSize: result.document!.fileSize,
      uploadedAt: result.document!.uploadedAt,
    };
  }

  @Post('upload/:requestType/:requestId')
  @StrictRateLimit() // 5 requests per minute - prevent abuse
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  async uploadToRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('requestType') requestType: string,
    @Param('requestId') requestId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: DEFAULT_MAX_FILE_SIZE }),
        ],
      }),
    )
    file: Express.Multer.File,
    @Body('category') category?: string,
    @Body('description') description?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const result = await this.uploadDocument.execute({
      uploadedBy: actor.userId,
      actor,
      file: {
        buffer: file.buffer,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
      },
      requestType: requestType as DocumentRequestType,
      requestId,
      category: category as DocumentCategory,
      description,
    });

    if (!result.success) {
      throw new BadRequestException(result.error);
    }

    return {
      id: result.document!.id,
      fileName: result.document!.fileName,
      fileUrl: result.document!.fileUrl,
      fileType: result.document!.fileType,
      fileSize: result.document!.fileSize,
      requestType,
      requestId,
      uploadedAt: result.document!.uploadedAt,
    };
  }

  // ============================================
  // READ ENDPOINTS
  // ============================================

  @Get()
  async findAll(
    @CurrentUser('userId') viewerId: string,
    @Query('uploadedBy') uploadedBy?: string,
    @Query('category') category?: string,
    @Query('verificationStatus') verificationStatus?: string,
    @Query('isVerified') isVerified?: string,
    @Query('consultationId') consultationId?: string,
    @Query('legalOpinionId') legalOpinionId?: string,
    @Query('serviceRequestId') serviceRequestId?: string,
    @Query('litigationCaseId') litigationCaseId?: string,
    @Query('supportTicketId') supportTicketId?: string,
    @Query('searchTerm') searchTerm?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const result = await this.listDocuments.execute(viewerId, {
      uploadedBy,
      category: category as DocumentCategory,
      verificationStatus: verificationStatus as DocumentVerificationStatus,
      isVerified: isVerified !== undefined ? isVerified === 'true' : undefined,
      consultationId,
      legalOpinionId,
      serviceRequestId,
      litigationCaseId,
      supportTicketId,
      searchTerm,
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
    });

    return {
      data: result.documents.map((doc) => ({
        id: doc.id,
        fileName: doc.fileName,
        fileUrl: doc.fileUrl,
        fileType: doc.fileType,
        fileSize: doc.fileSize,
        category: doc.category,
        description: doc.description,
        isVerified: doc.isVerified,
        verificationStatus: doc.verificationStatus,
        uploadedBy: doc.uploadedBy,
        uploadedAt: doc.uploadedAt,
      })),
      total: result.total,
      limit: result.limit,
      offset: result.offset,
    };
  }

  @Get('pending-verification')
  @Roles('admin', 'verifier')
  async getPendingVerification(@Query('limit') limit?: string) {
    const documents = await this.listDocuments.listPendingVerification(
      limit ? parseInt(limit, 10) : undefined,
    );

    return {
      data: documents.map((doc) => ({
        id: doc.id,
        fileName: doc.fileName,
        fileUrl: doc.fileUrl,
        fileType: doc.fileType,
        fileSize: doc.fileSize,
        uploadedBy: doc.uploadedBy,
        uploadedAt: doc.uploadedAt,
        requestType: doc.requestType,
        requestId: doc.requestId,
      })),
    };
  }

  @Get('request/:requestType/:requestId')
  async getByRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('requestType') requestType: string,
    @Param('requestId') requestId: string,
  ) {
    if (requestType === 'support_ticket')
      return { data: await this.tickets.files(actor, requestId) };
    if (requestType === 'litigation_case')
      return { data: await this.litigation.list(actor, requestId) };
    if (requestType === 'legal_opinion')
      return { data: await this.opinions.list(actor, requestId) };
    const documents = await this.getDocument.getByRequest(
      requestType as DocumentRequestType,
      requestId,
    );

    return {
      data: documents.map((doc) => ({
        id: doc.id,
        fileName: doc.fileName,
        fileUrl: doc.fileUrl,
        fileType: doc.fileType,
        fileSize: doc.fileSize,
        description: doc.description,
        isVerified: doc.isVerified,
        uploadedAt: doc.uploadedAt,
      })),
    };
  }

  @Get(':id')
  async findOne(
    @CurrentUser('userId') viewerId: string,
    @Param('id') id: string,
  ) {
    const doc = await this.getDocument.execute(id, viewerId);
    return {
      id: doc.id,
      fileName: doc.fileName,
      fileUrl: doc.fileUrl,
      fileType: doc.fileType,
      fileSize: doc.fileSize,
      category: doc.category,
      description: doc.description,
      isVerified: doc.isVerified,
      verificationStatus: doc.verificationStatus,
      verifiedBy: doc.verifiedBy,
      verifiedAt: doc.verifiedAt,
      verificationNotes: doc.verificationNotes,
      uploadedBy: doc.uploadedBy,
      uploadedAt: doc.uploadedAt,
      requestType: doc.requestType,
      requestId: doc.requestId,
    };
  }

  @Get(':id/signed-url')
  async getSignedUrl(
    @CurrentUser('userId') viewerId: string,
    @Param('id') id: string,
    @Query('expiresIn') expiresIn?: string,
  ) {
    const signedUrl = await this.getDocument.getSignedUrl(
      id,
      viewerId,
      expiresIn ? parseInt(expiresIn, 10) : undefined,
    );

    return { signedUrl };
  }

  @Get(':id/statistics')
  async getStatistics(@Param('id') id: string) {
    return this.getDocument.getStatistics({ uploadedBy: id });
  }

  // ============================================
  // VERIFICATION ENDPOINTS
  // ============================================

  @Put(':id/verify')
  @Roles('admin', 'verifier')
  @Permissions('documents:verify')
  async verify(
    @CurrentUser() actor: AuthorizationActor,
    @Query('legalOpinionId') opinionId: string,
    @Query('litigationCaseId') litigationId: string,
    @Query('supportTicketId') ticketId: string,
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body('notes') notes?: string,
  ) {
    if (ticketId !== undefined) {
      if (litigationId || opinionId) throw new BadRequestException();
      await this.tickets.changeFile(actor, ticketId, id, 'verify');
      return { id, isVerified: true };
    }
    if (litigationId) {
      if (opinionId) throw new BadRequestException();
      await this.litigation.change(actor, litigationId, id, 'verify');
      return { id, isVerified: true };
    }
    if (opinionId) {
      await this.opinions.change(actor, opinionId, id, 'verify');
      return { id, isVerified: true };
    }
    const doc = await this.verifyDocument.verify({
      documentId: id,
      verifiedBy: userId,
      notes,
    });

    return {
      id: doc.id,
      isVerified: doc.isVerified,
      verificationStatus: doc.verificationStatus,
      verifiedBy: doc.verifiedBy,
      verifiedAt: doc.verifiedAt,
    };
  }

  @Put(':id/reject')
  @Roles('admin', 'verifier')
  @Permissions('documents:verify')
  async reject(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body('reason') reason: string,
  ) {
    if (!reason) {
      throw new BadRequestException('Rejection reason is required');
    }

    const doc = await this.verifyDocument.reject({
      documentId: id,
      rejectedBy: userId,
      reason,
    });

    return {
      id: doc.id,
      isVerified: doc.isVerified,
      verificationStatus: doc.verificationStatus,
      verifiedBy: doc.verifiedBy,
      verifiedAt: doc.verifiedAt,
      verificationNotes: doc.verificationNotes,
    };
  }

  @Put('verify/bulk')
  @Roles('admin', 'verifier')
  @Permissions('documents:verify')
  async verifyBulk(
    @CurrentUser('userId') userId: string,
    @Body('documentIds') documentIds: string[],
    @Body('notes') notes?: string,
  ) {
    if (!documentIds || documentIds.length === 0) {
      throw new BadRequestException('Document IDs are required');
    }

    const result = await this.verifyDocument.verifyMultiple({
      documentIds,
      verifiedBy: userId,
      notes,
    });

    return {
      verified: result.verified,
      failed: result.failed,
    };
  }

  // ============================================
  // DELETE ENDPOINTS
  // ============================================

  @Delete(':id')
  @Permissions('documents:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() actor: AuthorizationActor,
    @Query('legalOpinionId') opinionId: string,
    @Query('litigationCaseId') litigationId: string,
    @Query('supportTicketId') ticketId: string,
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Query('hardDelete') hardDelete?: string,
  ) {
    if (ticketId !== undefined) {
      if (litigationId || opinionId || hardDelete === 'true')
        throw new BadRequestException();
      return this.tickets.changeFile(actor, ticketId, id, 'delete');
    }
    if (litigationId) {
      if (opinionId || hardDelete === 'true') throw new BadRequestException();
      return this.litigation.change(actor, litigationId, id, 'delete');
    }
    if (opinionId) {
      if (hardDelete === 'true')
        throw new BadRequestException('Opinion purge is disabled');
      return this.opinions.change(actor, opinionId, id, 'delete');
    }
    await this.deleteDocument.execute({
      documentId: id,
      deletedBy: userId,
      hardDelete: hardDelete === 'true',
    });
  }

  @Delete('request/:requestType/:requestId')
  @Permissions('documents:delete')
  async removeByRequest(
    @CurrentUser('userId') userId: string,
    @Param('requestType') requestType: string,
    @Param('requestId') requestId: string,
    @Query('hardDelete') hardDelete?: string,
  ) {
    const count = await this.deleteDocument.deleteByRequest({
      requestType: requestType as DocumentRequestType,
      requestId,
      deletedBy: userId,
      hardDelete: hardDelete === 'true',
    });

    return { deleted: count };
  }

  @Put(':id/restore')
  @Roles('admin')
  @Permissions('documents:restore')
  async restore(@Param('id') id: string) {
    await this.deleteDocument.restore(id);
    return { restored: true };
  }
}
