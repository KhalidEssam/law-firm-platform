import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';
import { opinionResponse } from '../opinion-response';
import type { UpdateOpinionRequestDto } from '../legal-opinion-request.dtos';
@Injectable()
export class UpdateOpinionRequestUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    updates: UpdateOpinionRequestDto,
  ) {
    return opinionResponse(
      await this.access.change(actor, id, { action: 'edit', updates }),
    );
  }
}
