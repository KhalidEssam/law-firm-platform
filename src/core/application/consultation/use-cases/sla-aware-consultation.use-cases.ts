import { Injectable, ConflictException } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { ConsultationAccessPolicy } from '../policies/consultation-access.policy';
import { CreateConsultationRequestUseCase } from './request/create-consultation-request.use-case';
import type { CreateConsultationRequestDTO } from '../consultation request.dtos';
import { SLAIntegrationService } from '../../sla/services/sla-integration.service';
import {
  ConsultationRequest,
  SLAStatus,
} from '../../../domain/consultation/value-objects/consultation-request-domain';

function slaData(c: ConsultationRequest) {
  return {
    requestId: c.id.getValue(),
    requestType: 'consultation',
    priority: c.urgency.getValue(),
    createdAt: c.createdAt,
    respondedAt: c.respondedAt,
    resolvedAt: c.completedAt,
    slaDeadline: c.slaDeadline,
    currentSlaStatus: c.slaStatus?.getValue(),
  };
}

@Injectable()
export class CreateConsultationWithSLAUseCase {
  constructor(private readonly create: CreateConsultationRequestUseCase) {}
  execute(actor: AuthorizationActor, dto: CreateConsultationRequestDTO) {
    return this.create.execute(actor, dto);
  }
}

@Injectable()
export class CheckConsultationSLAStatusUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly sla: SLAIntegrationService,
  ) {}
  async execute(actor: AuthorizationActor, id: string) {
    const data = slaData(await this.access.get(actor, id));
    const current = this.sla.checkSLAStatus(data);
    return {
      requestId: id,
      currentStatus: current.currentStatus,
      isBreached: current.isBreached,
      isAtRisk: current.isAtRisk,
      timeRemaining:
        current.timeToDeadline === undefined
          ? undefined
          : this.sla.formatTimeRemaining(current.timeToDeadline),
      urgencyScore: this.sla.getUrgencyScore(data),
    };
  }
}

@Injectable()
export class GetConsultationsByUrgencyUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly sla: SLAIntegrationService,
  ) {}
  async execute(
    actor: AuthorizationActor,
    filters?: { status?: string[]; providerId?: string },
  ) {
    const result = await this.access.list(
      actor,
      {
        status: filters?.status ?? ['pending', 'assigned', 'in_progress'],
        assignedProviderId: filters?.providerId,
      },
      { page: 1, limit: 1000 },
    );
    return result.data
      .map((c) => {
        const data = slaData(c);
        const current = this.sla.checkSLAStatus(data);
        return {
          id: data.requestId,
          requestNumber: c.requestNumber.getValue(),
          subject: c.subject.getValue(),
          urgency: data.priority,
          slaStatus: current.currentStatus,
          timeRemaining:
            current.timeToDeadline === undefined
              ? 'No deadline'
              : this.sla.formatTimeRemaining(current.timeToDeadline),
          urgencyScore: this.sla.getUrgencyScore(data),
        };
      })
      .sort((a, b) => b.urgencyScore - a.urgencyScore);
  }
}

@Injectable()
export class UpdateConsultationSLAStatusUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly sla: SLAIntegrationService,
  ) {}
  async execute(actor: AuthorizationActor, id: string) {
    return this.access.withRecord(actor, id, 'update-sla', async (tx, c) => {
      if (
        c.status.isCompleted() ||
        c.status.isCancelled() ||
        c.status.getValue() === 'disputed'
      )
        throw new ConflictException('Inactive consultation');
      const result = this.sla.checkSLAStatus(slaData(c));
      const status = SLAStatus.create(
        result.currentStatus === 'on_track' ? 'on_time' : result.currentStatus,
      );
      const updated =
        !!c.slaDeadline && c.slaStatus?.getValue() !== status.getValue();
      if (updated) {
        await tx.updateSLAStatus(c.id, status);
        await tx.audit(actor.userId, 'update-sla', id, {
          from: result.previousStatus,
          to: result.currentStatus,
        });
      }
      return {
        updated,
        previousStatus: result.previousStatus,
        newStatus: result.currentStatus,
      };
    });
  }
}
