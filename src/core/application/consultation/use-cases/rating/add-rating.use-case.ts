import { Injectable, ConflictException } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import {
  RequestRating,
  RatingValue,
  RatingComment,
} from '../../../../domain/consultation/entities/consultation-request-entities';
import { UserId } from '../../../../domain/consultation/value-objects/consultation-request-domain';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

import type {
  AddRatingDTO,
  RatingResponseDTO,
} from '../../consultation request.dtos';

@Injectable()
export class AddRatingUseCase {
  constructor(private readonly access: ConsultationAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string, dto: AddRatingDTO) {
    return this.access.withRecord(actor, id, 'rate', async (tx, record) => {
      if (!record.status.isCompleted())
        throw new ConflictException(
          'Only completed consultations can be rated',
        );
      const saved = await tx.createRating(
        RequestRating.create({
          consultationId: record.id,
          subscriberId: UserId.create(actor.userId),
          rating: RatingValue.create(dto.rating),
          comment: dto.comment ? RatingComment.create(dto.comment) : undefined,
        }),
      );
      await tx.audit(actor.userId, 'rate', id, {
        recordId: saved.id.getValue(),
      });
      return this.toDTO(saved);
    });
  }
  private toDTO(rating: RequestRating): RatingResponseDTO {
    return {
      id: rating.id.getValue(),
      consultationId: rating.consultationId.getValue(),
      subscriberId: rating.subscriberId.getValue(),
      rating: rating.rating.getValue(),
      comment: rating.comment?.getValue(),
      createdAt: rating.createdAt,
    };
  }
}
