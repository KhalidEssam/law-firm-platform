import { visibleReports } from '../../report-access.policy';
import { type AuthorizationActor } from '../../../auth/authorization-actor';
import { requirePermission } from '../../../auth/authorization-actor';
import { reportAdmins } from '../../report-access.policy';
// ============================================
// DELETE REPORT USE CASE
// ============================================

import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import {
  type IReportRepository,
  REPORT_REPOSITORY,
} from '../../ports/reports.repository';

@Injectable()
export class DeleteReportUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY)
    private readonly reportRepo: IReportRepository,
  ) {}

  async execute(actor: AuthorizationActor, id: string): Promise<void> {
    requirePermission(actor, reportAdmins, 'delete:reports');
    const allowed = visibleReports(actor);
    const report = await this.reportRepo.findById(id, allowed);
    if (!report) {
      throw new NotFoundException(`Report with ID ${id} not found`);
    }
    await this.reportRepo.delete(id, allowed);
  }
}
