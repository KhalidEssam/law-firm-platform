import { Role, Permission } from '../../authorization/catalog';
import {
  NoDocumentQuery,
  DocumentParent,
  DocumentList,
  HistoryQuery,
  GrantQuery,
  DownloadQuery,
  UploadFields,
  UploadRequest,
  VerifyInput,
  RejectInput,
  BulkVerify,
} from './document.requests';
import {
  ApiConsumes,
  ApiBody,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
import { DocumentAccessPolicy } from '../../core/application/document/document-access.policy';
import type { Request } from 'express';
// Include the Express correlationId augmentation when loading this controller in isolation.
import type {} from '../../common/middleware/request-id.middleware';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { metadata } from '../../core/application/document/private-file';

import type { Response } from 'express';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
// ============================================
// DOCUMENT CONTROLLER
// src/interface/http/document.controller.ts
// ============================================

import {
  Controller,
  Headers,
  Res,
  Header,
  Req,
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
  DEFAULT_MAX_FILE_SIZE,
} from '../../core/domain/document/value-objects/document.vo';

// Storage Service
import { DocumentStorageService } from '../../core/application/document/services/storage/document-storage.service';

@LocalGrants(true)
@Controller('documents')
export class DocumentController {
  constructor(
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
  @Roles(Role.ADMIN)
  getStorageStatus() {
    return this.storageService.getStatus();
  }

  // ============================================
  // UPLOAD ENDPOINTS
  // ============================================

  @ApiConsumes('multipart/form-data')
  @ApiExtraModels(UploadRequest)
  @ApiBody({
    schema: {
      allOf: [
        { $ref: getSchemaPath(UploadRequest) },
        {
          type: 'object',
          required: ['file'],
          properties: { file: { type: 'string', format: 'binary' } },
        },
      ],
    },
  })
  @Post('upload')
  @StrictRateLimit() // 5 requests per minute - prevent abuse
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: DEFAULT_MAX_FILE_SIZE } }),
  )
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
    @Body()
    {
      requestType,
      requestId,
      category,
      description,
      reviewRequested: review,
    }: UploadRequest,
    @Headers('idempotency-key') requestKey?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const result = await this.uploadDocument.execute({
      requestKey,
      reviewRequested: review === 'true',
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

    return metadata(result.document!);
  }

  @ApiConsumes('multipart/form-data')
  @ApiExtraModels(UploadFields)
  @ApiBody({
    schema: {
      allOf: [
        { $ref: getSchemaPath(UploadFields) },
        {
          type: 'object',
          required: ['file'],
          properties: { file: { type: 'string', format: 'binary' } },
        },
      ],
    },
  })
  @Post('upload/:requestType/:requestId')
  @StrictRateLimit() // 5 requests per minute - prevent abuse
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: DEFAULT_MAX_FILE_SIZE } }),
  )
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
    @Body() { category, description, reviewRequested: review }: UploadFields,
    @Headers('idempotency-key') requestKey?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const result = await this.uploadDocument.execute({
      requestKey,
      reviewRequested: review === 'true',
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

    return metadata(result.document!);
  }

  // ============================================
  // READ ENDPOINTS
  // ============================================

  @Get()
  findAll(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: DocumentList,
  ) {
    return this.listDocuments.execute(actor, query);
  }
  @Get('pending-verification')
  @Roles(Role.ADMIN, Role.VERIFIER)
  @Permissions(Permission.DOCUMENTS_VERIFY)
  pending(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: DocumentList,
  ) {
    return this.listDocuments.execute(actor, query, true);
  }
  @Get('request/:requestType/:requestId')
  getByRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('requestType') type: string,
    @Param('requestId') id: string,
    @Query() query: NoDocumentQuery,
  ) {
    DocumentAccessPolicy.empty(query);
    return this.getDocument.getByRequest(actor, type, id);
  }
  @Get(':id')
  findOne(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: DocumentParent,
  ) {
    return this.getDocument.execute(actor, id, query);
  }
  @Get(':id/signed-url')
  @Header('Cache-Control', 'private, no-store')
  getSignedUrl(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: GrantQuery,
  ) {
    return this.getDocument.getSignedUrl(actor, id, query);
  }
  @Get(':id/history') @Header('Cache-Control', 'private, no-store') history(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: HistoryQuery,
  ) {
    return this.getDocument.history(actor, id, 'history', query);
  }
  @Get(':id/versions') @Header('Cache-Control', 'private, no-store') versions(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: HistoryQuery,
  ) {
    return this.getDocument.history(actor, id, 'versions', query);
  }
  @Get(':id/reviews') @Header('Cache-Control', 'private, no-store') reviews(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: HistoryQuery,
  ) {
    return this.getDocument.history(actor, id, 'reviews', query);
  }
  @Get(':id/download')
  download(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: DownloadQuery,
    @Res() res: Response,
  ) {
    return this.getDocument.download(actor, id, query, res);
  }
  @Get(':id/statistics')
  getStatistics(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return this.getDocument.getStatistics(actor, id);
  }
  @Put(':id/verify')
  @Roles(Role.ADMIN, Role.VERIFIER)
  @Permissions(Permission.DOCUMENTS_VERIFY)
  verify(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: DocumentParent,
    @Body() { notes, action }: VerifyInput,
    @Req() req: Request,
  ) {
    return this.verifyDocument.change(
      actor,
      id,
      query,
      true,
      undefined,
      notes,
      action,
      req.correlationId,
    );
  }
  @Put(':id/reject')
  @Roles(Role.ADMIN, Role.VERIFIER)
  @Permissions(Permission.DOCUMENTS_VERIFY)
  reject(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: DocumentParent,
    @Body() { reason, notes }: RejectInput,
    @Req() req: Request,
  ) {
    return this.verifyDocument.change(
      actor,
      id,
      query,
      false,
      reason,
      notes,
      undefined,
      req.correlationId,
    );
  }
  @Put('verify/bulk')
  @Roles(Role.ADMIN, Role.VERIFIER)
  @Permissions(Permission.DOCUMENTS_VERIFY)
  bulk(
    @CurrentUser() actor: AuthorizationActor,
    @Body() { documentIds: ids }: BulkVerify,
    @Query() query: NoDocumentQuery,
  ) {
    return this.verifyDocument.verifyMultiple(actor, ids, query);
  }
  @Delete(':id')
  @Roles(Role.USER, Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: DocumentParent,
    @Req() req: Request,
  ) {
    DocumentAccessPolicy.empty(req.body);
    await this.deleteDocument.execute(
      actor,
      id,
      'delete',
      query,
      req.correlationId,
    );
  }
  @Delete('request/:requestType/:requestId')
  @Roles(Role.ADMIN)
  @Permissions(
    Permission.DOCUMENTS_DELETE_BULK,
    Permission.SERVICE_MANAGE_DOCUMENTS,
  )
  async removeByRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('requestType') requestType: string,
    @Param('requestId') requestId: string,
    @Query() query: NoDocumentQuery,
    @Req() req: Request,
  ) {
    DocumentAccessPolicy.empty(query);
    DocumentAccessPolicy.empty(req.body);
    return {
      deleted: await this.deleteDocument.deleteByRequest(
        actor,
        requestType,
        requestId,
        req.correlationId,
      ),
    };
  }
  @Put(':id/restore')
  @Roles(Role.USER, Role.ADMIN)
  async restore(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Query() query: DocumentParent,
    @Req() req: Request,
  ) {
    DocumentAccessPolicy.empty(req.body);
    await this.deleteDocument.execute(
      actor,
      id,
      'restore',
      query,
      req.correlationId,
    );
    return { restored: true };
  }
}
