import { ForbiddenException } from '@nestjs/common';
import {
  hasPermission,
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { ReportType } from '../../domain/reports/value-objects/report.vo';

export const reportAdmins = ['system admin', 'platform admin'];
export const reportReaders = [...reportAdmins, 'manager', 'finance admin'];
export function visibleReports(actor: AuthorizationActor) {
  requirePermission(actor, reportReaders, 'read:reports');
  const types = [ReportType.OPERATIONAL, ReportType.PERFORMANCE];
  if (actor.roles.some((role) => reportAdmins.includes(role)))
    types.push(ReportType.COMPLIANCE);
  if (
    hasPermission(
      actor,
      [...reportAdmins, 'finance admin'],
      'read:financial-reports',
    )
  )
    types.push(ReportType.FINANCIAL);
  return types;
}
export function requireFinancialExport(actor: AuthorizationActor) {
  const roles = [...reportAdmins, 'finance admin'];
  requirePermission(actor, roles, 'create:financial-reports');
  if (!visibleReports(actor).includes(ReportType.FINANCIAL))
    throw new ForbiddenException();
}
