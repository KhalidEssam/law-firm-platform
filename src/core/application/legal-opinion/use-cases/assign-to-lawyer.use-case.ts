import { afterCommit } from '../../after-commit';
import { Injectable, Logger } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';
import { NotificationIntegrationService } from '../../notification/notification-integration.service';

@Injectable()
export class AssignToLawyerUseCase {
  constructor(
    private readonly access: LegalOpinionAccessPolicy,
    private readonly notifications: NotificationIntegrationService,
  ) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    target: string,
    reassign = false,
    reason?: string,
  ) {
    const result = opinionResponse(
      await this.access.change(actor, id, {
        action: reassign ? 'reassign' : 'assign',
        target,
        reason,
      }),
    );
    const payload = {
      opinionId: id,
      opinionNumber: result.opinionNumber,
      subscriberId: result.clientId,
      subject: result.subject,
      lawyerId: target,
    };
    await afterCommit(async () => {
      try {
        await Promise.all([
          this.notifications.notifyLegalOpinionAssignedToSubscriber(payload),
          this.notifications.notifyLegalOpinionAssignedToLawyer(payload),
        ]);
      } catch {
        Logger.warn(
          'Opinion notification failed after commit',
          AssignToLawyerUseCase.name,
        );
      }
    });
    return result;
  }
  async routingContext(actor: AuthorizationActor, id: string) {
    return this.access.withOpinion(actor, id, 'assign', (_tx, record) =>
      Promise.resolve({
        subscriberId: record.clientId.getValue(),
        category: record.opinionType.getValue(),
        urgency: record.priority.getValue(),
      }),
    );
  }
}
