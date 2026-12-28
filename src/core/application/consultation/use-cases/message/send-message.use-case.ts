import { Injectable, BadRequestException } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import {
  RequestMessage,
  MessageContent,
} from '../../../../domain/consultation/entities/consultation-request-entities';
import { UserId } from '../../../../domain/consultation/value-objects/consultation-request-domain';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

import type {
  SendMessageDTO,
  MessageResponseDTO,
} from '../../consultation request.dtos';

@Injectable()
export class SendMessageUseCase {
  constructor(private readonly access: ConsultationAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string, dto: SendMessageDTO) {
    return this.access.withRecord(
      actor,
      id,
      'send-message',
      async (tx, record) => {
        if (
          !dto.message?.trim() ||
          (dto.messageType !== undefined && dto.messageType !== 'text')
        )
          throw new BadRequestException('Only text messages are supported');
        const saved = await tx.createMessage(
          RequestMessage.create({
            consultationId: record.id,
            senderId: UserId.create(actor.userId),
            message: MessageContent.create(dto.message),
          }),
        );
        await tx.audit(actor.userId, 'send-message', id, {
          recordId: saved.id.getValue(),
        });
        return this.toDTO(saved);
      },
    );
  }
  private toDTO(message: RequestMessage): MessageResponseDTO {
    return {
      id: message.id.getValue(),
      consultationId: message.consultationId.getValue(),
      senderId: message.senderId.getValue(),
      message: message.message.getValue(),
      messageType: message.messageType,
      isRead: message.isRead,
      sentAt: message.sentAt,
    };
  }
}
