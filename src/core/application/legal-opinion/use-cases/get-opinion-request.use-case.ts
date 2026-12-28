import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';

@Injectable()
export class GetOpinionRequestUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string) {
    return opinionResponse(await this.access.get(actor, id));
  }
}
