import { Injectable } from '@nestjs/common';
import { ConsultationAccessPolicy } from '../../policies/consultation-access.policy';
import { UpdateConsultationSLAStatusUseCase } from '../sla-aware-consultation.use-cases';
import type { AuthorizationActor } from '../../../auth/authorization-actor';

export interface UpdateSLAStatusesResult {
  updatedCount: number;
  updatedIds: string[];
  executedAt: Date;
}

@Injectable()
export class UpdateSLAStatusesUseCase {
  constructor(
    private readonly access: ConsultationAccessPolicy,
    private readonly update: UpdateConsultationSLAStatusUseCase,
  ) {}
  async execute(actor: AuthorizationActor): Promise<UpdateSLAStatusesResult> {
    const ids = await this.access.activeIds(actor);
    const updatedIds: string[] = [];
    for (const id of ids) {
      if ((await this.update.execute(actor, id)).updated) updatedIds.push(id);
    }
    return {
      updatedCount: updatedIds.length,
      updatedIds,
      executedAt: new Date(),
    };
  }
}
