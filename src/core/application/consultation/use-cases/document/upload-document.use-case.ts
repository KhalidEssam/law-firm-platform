import { Injectable, NotFoundException } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import { Document } from '../../../../domain/consultation/entities/consultation-request-entities';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

import type {
  UploadDocumentDTO,
  DocumentResponseDTO,
} from '../../consultation request.dtos';

@Injectable()
export class UploadDocumentUseCase {
  constructor(private readonly access: ConsultationAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string, dto: UploadDocumentDTO) {
    return this.access.withRecord(
      actor,
      id,
      'upload-document',
      async (tx, _record) => {
        const saved = await tx.attachDocument(dto.documentId, id, actor.userId);
        if (!saved) throw new NotFoundException();
        await tx.audit(actor.userId, 'upload-document', id, {
          recordId: saved.id.getValue(),
        });
        return this.toDTO(saved);
      },
    );
  }
  private toDTO(document: Document): DocumentResponseDTO {
    return {
      id: document.id.getValue(),
      consultationId: document.consultationId.getValue(),
      uploadedBy: document.uploadedBy.getValue(),
      uploadedAt: document.uploadedAt,
      fileName: document.fileName.getValue(),
      fileUrl: document.fileUrl.getValue(),
      fileType: document.fileType,
      fileSize: document.fileSize.getBytes(),
      fileSizeFormatted: document.fileSize.toString(),
      description: document.description,
      isVerified: document.isVerified,
    };
  }
}
