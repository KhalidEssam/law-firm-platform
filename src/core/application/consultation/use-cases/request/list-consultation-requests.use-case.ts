import { Injectable } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import { consultationResponse } from '../../consultation-response';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

import type {
  ConsultationRequestFilters,
  PaginationParams,
} from '../../../../domain/consultation/ports/consultation-request.repository';
import type { ListView } from '../../policies/consultation-access.policy';
@Injectable()
export class ListConsultationRequestsUseCase {
  constructor(private readonly access: ConsultationAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    filters?: ConsultationRequestFilters,
    pagination?: PaginationParams,
    view: ListView = 'default',
  ) {
    const result = await this.access.list(actor, filters, pagination, view);
    return { ...result, data: result.data.map(consultationResponse) };
  }
}
