import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';

@Injectable()
export class SubmitOpinionRequestUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string) {
    const result = opinionResponse(
      await this.access.change(actor, id, { action: 'submit' }),
    );
    return result;
  }
}
