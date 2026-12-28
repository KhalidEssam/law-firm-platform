import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import type { ListOpinionRequestsDto } from '../legal-opinion-request.dtos';

@Injectable()
export class GetOpinionStatisticsUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, query: ListOpinionRequestsDto) {
    return this.access.statistics(actor, query);
  }
}
