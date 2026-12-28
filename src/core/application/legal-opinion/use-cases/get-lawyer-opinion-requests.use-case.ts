import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';
import type { ListOpinionRequestsDto } from '../legal-opinion-request.dtos';

@Injectable()
export class GetLawyerOpinionRequestsUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, query: ListOpinionRequestsDto) {
    const page = await this.access.list(actor, 'assigned', query);
    return { ...page, data: page.data.map(opinionResponse) };
  }
}
