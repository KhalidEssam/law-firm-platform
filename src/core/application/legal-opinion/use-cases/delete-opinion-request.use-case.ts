import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { LegalOpinionAccessPolicy } from '../legal-opinion-access.policy';

@Injectable()
export class DeleteOpinionRequestUseCase {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string) {
    await this.access.change(actor, id, { action: 'delete' });
  }
}
