import { visibleReports } from '../../report-access.policy';
import { type AuthorizationActor } from '../../../auth/authorization-actor';
// ============================================
// GET REPORT STATISTICS USE CASE
// ============================================

import { Injectable, Inject } from '@nestjs/common';
// Report import removed - unused
import {
  ReportType,
  JobStatus,
} from '../../../../domain/reports/value-objects/report.vo';
import {
  type IReportRepository,
  REPORT_REPOSITORY,
} from '../../ports/reports.repository';
import { ReportResponseDto } from '../../dto/reports.dto';

@Injectable()
export class GetReportStatisticsUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY)
    private readonly reportRepo: IReportRepository,
  ) {}

  async execute(actor: AuthorizationActor): Promise<{
    byType: Record<ReportType, number>;
    byStatus: Record<JobStatus, number>;
    recentReports: ReportResponseDto[];
  }> {
    const allowed = visibleReports(actor);
    const [byType, byStatus, recentReports] = await Promise.all([
      this.reportRepo.countByType(allowed),
      this.reportRepo.countByStatus(allowed),
      this.reportRepo.findRecentReports(5, allowed),
    ]);

    return {
      byType,
      byStatus,
      recentReports: recentReports.map((r) => {
        const obj = r.toObject();
        return {
          id: obj.id,
          name: obj.name,
          reportType: obj.reportType,
          parameters: obj.parameters,
          generatedBy: obj.generatedBy,
          generatedAt: obj.generatedAt,
          fileUrl: obj.fileUrl,
          status: obj.status,
        };
      }),
    };
  }
}
