import { Injectable } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

import type { StatisticsQueryDTO } from '../../consultation request.dtos';
@Injectable()
export class GetConsultationStatisticsUseCase {
  constructor(private readonly access: ConsultationAccessPolicy) {}
  execute(actor: AuthorizationActor, filters?: StatisticsQueryDTO) {
    return this.access.statistics(actor, filters);
  }
}
