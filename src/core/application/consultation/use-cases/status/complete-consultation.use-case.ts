import { Injectable, Logger } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import { consultationResponse } from '../../consultation-response';
import { NotificationIntegrationService } from '../../../notification/notification-integration.service';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

@Injectable()
export class CompleteConsultationRequestUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly notifications: NotificationIntegrationService,
  ) {}
  async execute(actor: AuthorizationActor, id: string) {
    const result = consultationResponse(
      await this.access.transition(actor, id, 'complete', (record) =>
        record.complete(),
      ),
    );
    try {
      await this.notifications.notifyConsultationCompleted({
        consultationId: id,
        consultationNumber: result.requestNumber,
        subscriberId: result.subscriberId,
        subject: result.subject,
      });
    } catch {
      Logger.warn(
        'Consultation completion notification failed after commit',
        CompleteConsultationRequestUseCase.name,
      );
    }
    return result;
  }
}
