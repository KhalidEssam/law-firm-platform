import { afterCommit } from '../../../after-commit';
import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import { consultationResponse } from '../../consultation-response';
import { NotificationIntegrationService } from '../../../notification/notification-integration.service';
import { UserId } from '../../../../domain/consultation/value-objects/consultation-request-domain';
import { requireAssignment } from '../../policies/consultation-assignment.policy';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

@Injectable()
export class AssignConsultationToProviderUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly notifications: NotificationIntegrationService,
  ) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    providerId: string,
    reassign = false,
    reason?: string,
  ) {
    requireAssignment(actor);
    if (typeof providerId !== 'string' || !providerId.trim())
      throw new BadRequestException('Invalid provider');
    const target = UserId.create(providerId);
    const result = consultationResponse(
      await this.access.transition(
        actor,
        id,
        'assign',
        (record) => {
          if (reassign) record.reassign(target);
          else record.assignToProvider(target);
        },
        reason ?? (reassign ? 'Provider reassigned' : 'Provider assigned'),
        providerId,
      ),
    );
    const payload = {
      consultationId: id,
      consultationNumber: result.requestNumber,
      subscriberId: result.subscriberId,
      providerId,
      subject: result.subject,
    };
    await afterCommit(async () => {
      try {
        await Promise.all([
          this.notifications.notifyConsultationAssignedToSubscriber(payload),
          this.notifications.notifyConsultationAssignedToProvider(payload),
        ]);
      } catch {
        Logger.warn(
          'Consultation assignment notification failed after commit',
          AssignConsultationToProviderUseCase.name,
        );
      }
    });
    return result;
  }
  async routingContext(actor: AuthorizationActor, id: string) {
    requireAssignment(actor);
    return this.access.withRecord(actor, id, 'assign', (_tx, record) =>
      Promise.resolve({
        subscriberId: record.subscriberId!.getValue(),
        category: record.category?.getValue(),
        urgency: record.urgency.getValue(),
      }),
    );
  }
}
