import { parseMappings, compareCatalog } from '../../prisma/reconcile-access';
import { rolePermissions } from '../../prisma/seed';
import { Controller, ForbiddenException, Get, Post } from '@nestjs/common';
import { Public } from './decorators/public.decorator';
import { Roles } from './roles.decorator';
import { Permissions } from './permissions.decorator';
import { publicRoute } from './public-routes';
import { FinancialEvidencePolicy } from '../core/application/auth/financial-evidence.policy';
import { BillingAccessPolicy } from '../core/application/billing/policies/billing-access.policy';
import type { IBillingUnitOfWork } from '../core/domain/billing/ports/billing.uow';
import {
  requireFinancialExport,
  visibleReports,
} from '../core/application/reports/report-access.policy';
import { ReportType } from '../core/domain/reports/value-objects/report.vo';
import { intersectGrants } from '../core/application/auth/use-cases/resolve-authenticated-user.use-case';

@Public()
@Controller('memberships')
class PublicFixture {
  @Get('tiers') catalog() {}
  @Post('tiers') write() {}
  @Get('admin/list') admin() {}
  @Get('tiers/:id') @Roles('user') conflictingRole() {}
  @Get('tiers/:id') @Permissions('read:memberships') conflictingGrant() {}
}
describe('ACCESS-01 route boundaries', () => {
  it('accepts a complete offline role export including nested scopes and reports both types of drift', () => {
    const snapshot = Object.entries(rolePermissions).flatMap(([role, grants]) =>
      grants.map((grant) => role + '/' + grant),
    );
    expect(compareCatalog(parseMappings(snapshot))).toEqual({
      missing: [],
      extra: [],
    });
    const [removed, ...rest] = snapshot;
    expect(
      compareCatalog(parseMappings([...rest, 'user/settle:invoices'])),
    ).toEqual({ missing: [removed], extra: ['user/settle:invoices'] });
    expect(() => parseMappings(['invalid'])).toThrow();
  });
  it('permits only an approved method and path without conflicting metadata', () => {
    expect(publicRoute(PublicFixture, PublicFixture.prototype.catalog)).toBe(
      'GET /memberships/tiers',
    );
    for (const key of [
      'write',
      'admin',
      'conflictingRole',
      'conflictingGrant',
    ] as const)
      expect(
        publicRoute(PublicFixture, PublicFixture.prototype[key]),
      ).toBeUndefined();
  });
  it('normalizes signed role names without granting permissions from another role', () => {
    expect(
      intersectGrants(
        {
          sub: 'subject',
          issuer: 'issuer',
          roles: ['system_admin'],
          permissions: ['read:reports', 'verify:payment-methods'],
        },
        [
          { name: 'system_admin', permissions: ['read:reports'] },
          { name: 'system', permissions: ['verify:payment-methods'] },
        ],
      ),
    ).toEqual({ roles: ['system admin'], permissions: ['read:reports'] });
  });
  it('allows free entitlements and rejects paid or invalid prices without evidence', () => {
    const policy = new FinancialEvidencePolicy();
    expect(() => policy.requireEntitlement(0)).not.toThrow();
    for (const price of [1, NaN, -1])
      expect(() => policy.requireEntitlement(price)).toThrow(
        ForbiddenException,
      );
  });
  const actor = {
    userId: 'operator',
    status: 'active' as const,
    roles: ['system admin'],
    permissions: ['update:refunds', 'update:invoices', 'update:transactions'],
  };
  it.each([
    'invoice.pay',
    'transaction.pay',
    'transaction.refund',
    'refund.approve',
    'refund.reject',
    'refund.process',
  ] as const)('generic updates cannot authorize %s', async (op) => {
    const transaction = jest.fn();
    const access = new BillingAccessPolicy({
      transaction,
    } as unknown as IBillingUnitOfWork);
    await expect(access.write(actor, op, jest.fn())).rejects.toThrow(
      ForbiddenException,
    );
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([
    'invoice.pay',
    'transaction.pay',
    'transaction.refund',
    'refund.process',
  ] as const)('a grant alone is insufficient evidence for %s', async (op) => {
    const transaction = jest.fn();
    const access = new BillingAccessPolicy({
      transaction,
    } as unknown as IBillingUnitOfWork);
    await expect(
      access.write(
        {
          ...actor,
          permissions: [
            'settle:transactions',
            'settle:invoices',
            'refund:transactions',
            'process:refunds',
          ],
        },
        op,
        jest.fn(),
      ),
    ).rejects.toThrow('Independent settlement evidence');
    expect(transaction).not.toHaveBeenCalled();
  });
  it('separates general reporting, financial reads and export', () => {
    const reader = {
      ...actor,
      permissions: ['read:reports', 'create:reports'],
    };
    expect(visibleReports(reader)).not.toContain(ReportType.FINANCIAL);
    reader.permissions.push('read:financial-reports');
    expect(visibleReports(reader)).toContain(ReportType.FINANCIAL);
    expect(() => requireFinancialExport(reader)).toThrow(ForbiddenException);
    reader.permissions.push('create:financial-reports');
    expect(() => requireFinancialExport(reader)).not.toThrow();
    expect(() =>
      requireFinancialExport({ ...reader, roles: ['manager'] }),
    ).toThrow(ForbiddenException);
  });
});
