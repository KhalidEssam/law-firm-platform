import { Injectable, BadRequestException } from '@nestjs/common';
import {
  ConsultationAccessPolicy,
  requireCreator,
} from '../../policies/consultation-access.policy';
import { consultationResponse } from '../../consultation-response';
import { SLAIntegrationService } from '../../../sla/services/sla-integration.service';
import {
  ConsultationRequest,
  ConsultationTypeVO,
  ConsultationCategory,
  Subject,
  Description,
  UserId,
  Urgency,
} from '../../../../domain/consultation/value-objects/consultation-request-domain';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

import type { CreateConsultationRequestDTO } from '../../consultation request.dtos';

@Injectable()
export class CreateConsultationRequestUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly sla: SLAIntegrationService,
  ) {}
  async execute(actor: AuthorizationActor, dto: CreateConsultationRequestDTO) {
    requireCreator(actor);
    let request: ConsultationRequest;
    try {
      request = ConsultationRequest.create({
        subscriberId: UserId.create(actor.userId),
        consultationType: ConsultationTypeVO.create(dto.consultationType),
        category: dto.category
          ? ConsultationCategory.create(dto.category)
          : undefined,
        subject: Subject.create(dto.subject.trim()),
        description: Description.create(dto.description.trim()),
        urgency: dto.urgency ? Urgency.create(dto.urgency) : Urgency.normal(),
      });
    } catch {
      throw new BadRequestException('Invalid consultation details');
    }
    const policy = await this.sla.applySLAToRequest(
      'consultation',
      request.urgency.getValue(),
      request.submittedAt,
    );
    if (policy) request.setSLADeadline(policy.slaDeadline);
    return consultationResponse(await this.access.create(actor, request));
  }
}
