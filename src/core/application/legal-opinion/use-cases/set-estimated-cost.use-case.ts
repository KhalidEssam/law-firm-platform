import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';
import type { MoneyDto } from '../legal-opinion-request.dtos';

@Injectable()
export class SetEstimatedCostUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string, cost: MoneyDto) {
    const result = opinionResponse(
      await this.access.change(actor, id, { action: 'estimate', cost }),
    );
    return result;
  }
}
