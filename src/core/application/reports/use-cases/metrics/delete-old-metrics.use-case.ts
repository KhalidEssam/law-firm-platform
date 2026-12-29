import { Role, Permission } from '../../../../../authorization/catalog';
import { BadRequestException, Injectable, Inject } from '@nestjs/common';
import {
  requirePermission,
  type AuthorizationActor,
} from '../../../auth/authorization-actor';
// ============================================
// DELETE OLD METRICS USE CASE
// ============================================

import {
  type IAnalyticsMetricRepository,
  ANALYTICS_METRIC_REPOSITORY,
} from '../../ports/reports.repository';

@Injectable()
export class DeleteOldMetricsUseCase {
  constructor(
    @Inject(ANALYTICS_METRIC_REPOSITORY)
    private readonly metricRepo: IAnalyticsMetricRepository,
  ) {}

  async execute(actor: AuthorizationActor, days: number, preview = false) {
    requirePermission(actor, [Role.SYSTEM_ADMIN], Permission.DELETE_ANALYTICS);
    if (!Number.isInteger(days) || days < 1 || days > 3650)
      throw new BadRequestException('Invalid retention period');
    return this.metricRepo.retain(actor.userId, days, preview);
  }
}
