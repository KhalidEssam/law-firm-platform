import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';
import type { MarkAsPaidDto } from '../legal-opinion-request.dtos';

@Injectable()
export class MarkAsPaidUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string, input: MarkAsPaidDto) {
    const result = opinionResponse(
      await this.access.change(actor, id, {
        action: 'pay',
        reference: input.paymentReference,
        cost: input.finalCost,
      }),
    );
    return result;
  }
}
