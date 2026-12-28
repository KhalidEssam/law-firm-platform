import { Injectable } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import { consultationResponse } from '../../consultation-response';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

@Injectable()
export class GetConsultationRequestUseCase {
  constructor(private readonly access: ConsultationAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string) {
    return consultationResponse(await this.access.get(actor, id));
  }
}
