import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';

@Injectable()
export class RequestRevisionUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string, reason: string) {
    const result = opinionResponse(
      await this.access.change(actor, id, { action: 'revision', reason }),
    );
    return result;
  }
}
