import { Role, Permission } from '../../../authorization/catalog';
import { ForbiddenException } from '@nestjs/common';
import {
  hasPermission,
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { ReportType } from '../../domain/reports/value-objects/report.vo';

export const reportAdmins: string[] = [Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN];
export const reportReaders = [
  Role.SYSTEM_ADMIN,
  Role.PLATFORM_ADMIN,
  'manager',
  Role.FINANCE_ADMIN,
  Role.COMPLIANCE_OFFICER,
] as const;
export function visibleReports(actor: AuthorizationActor) {
  requirePermission(actor, reportReaders, Permission.READ_REPORTS);
  const types: ReportType[] = [];
  if (actor.roles.some((r) => reportAdmins.includes(r) || r === 'manager'))
    types.push(ReportType.OPERATIONAL, ReportType.PERFORMANCE);
  if (
    hasPermission(
      actor,
      [...reportAdmins, Role.COMPLIANCE_OFFICER],
      Permission.READ_COMPLIANCE_REPORTS,
    )
  )
    types.push(ReportType.COMPLIANCE);
  if (
    hasPermission(
      actor,
      [...reportAdmins, Role.FINANCE_ADMIN],
      Permission.READ_FINANCIAL_REPORTS,
    )
  )
    types.push(ReportType.FINANCIAL);
  return types;
}
export function requireFinancialExport(actor: AuthorizationActor) {
  const roles = [...reportAdmins, Role.FINANCE_ADMIN];
  requirePermission(actor, roles, Permission.CREATE_FINANCIAL_REPORTS);
  if (!visibleReports(actor).includes(ReportType.FINANCIAL))
    throw new ForbiddenException();
}
