import { Injectable, Logger } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';
import { NotificationIntegrationService } from '../../notification/notification-integration.service';

@Injectable()
export class CompleteOpinionUseCase {
  constructor(
    private readonly access: LegalOpinionAccessPolicy,
    private readonly notifications: NotificationIntegrationService,
  ) {}
  async execute(actor: AuthorizationActor, id: string) {
    const result = opinionResponse(
      await this.access.change(actor, id, { action: 'complete' }),
    );
    const payload = {
      opinionId: id,
      opinionNumber: result.opinionNumber,
      subscriberId: result.clientId,
      subject: result.subject,
    };
    try {
      await this.notifications.notifyLegalOpinionCompleted(payload);
    } catch {
      Logger.warn(
        'Opinion notification failed after commit',
        CompleteOpinionUseCase.name,
      );
    }
    return result;
  }
}
