import { intersectGrants } from '../../core/application/auth/use-cases/resolve-authenticated-user.use-case';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  canonicalRole,
  canonicalRoles,
  machinePermissions,
  rolePermissions,
  Role,
  Permission,
  roles,
  permissions,
} from './index';
import {
  provisioningManifest,
  validateCatalog,
  validateHandler,
} from './validate';
import { humanRole, compareRoles, requireOperator } from '../role-policy';
import { visibleReports } from '../../core/application/reports/report-access.policy';
import { ReportType } from '../../core/domain/reports/value-objects/report.vo';

describe('Auth0 Phase 3 authorization catalog', () => {
  it('rejects grants outside the catalog even if both the database and token contain them', () => {
    expect(
      intersectGrants(
        {
          sub: 'a',
          issuer: 'fixture',
          roles: ['user'],
          permissions: ['roles:assign', 'unknown'],
        },
        [{ name: 'user', permissions: ['roles:assign', 'unknown'] }],
      ).permissions,
    ).toEqual([]);
  });
  it('matches the reviewed offline manifest and exact catalog counts', () => {
    validateCatalog();
    expect([
      roles.length,
      permissions.length,
      Object.values(rolePermissions).flat().length,
    ]).toEqual([19, 150, 401]);
    const manifest = provisioningManifest();
    expect(
      JSON.parse(
        readFileSync(
          join(__dirname, '../../../docs/auth0-phase4.review.json'),
          'utf8',
        ),
      ),
    ).toEqual(manifest);
    expect(manifest.roles.map((r) => r.name)).not.toContain(Role.SYSTEM);
    for (const grant of machinePermissions) {
      expect(manifest.permissions.map((p) => p.value)).not.toContain(grant);
      for (const role of manifest.roles)
        expect(role.permissions).not.toContain(grant);
    }
  });
  it('only accepts explicitly mapped aliases and canonical names', () => {
    expect(
      canonicalRoles([
        'system admin',
        'system_admin',
        'support agent',
        'unknown',
      ]),
    ).toEqual(['system_admin', 'support_agent']);
    for (const name of [
      'system-admin',
      'system  admin',
      'admin ',
      'System Admin',
      '__proto__',
      'constructor',
      'support_agent ',
    ])
      expect(canonicalRole(name)).toBeUndefined();
    expect(() => humanRole('system')).toThrow();
  });
  it('rejects unreachable or misspelled route contracts', () => {
    expect(() => validateHandler('test', ['system admin'], [])).toThrow();
    expect(() =>
      validateHandler('test', ['user'], ['delete:everything']),
    ).toThrow();
    expect(() => validateHandler('test', ['user'], ['roles:sync'])).toThrow();
    expect(() =>
      validateHandler('test', ['system_admin'], ['roles:sync']),
    ).not.toThrow();
  });
  it('never imports a machine role or merges conflicting provider records', () => {
    expect(
      compareRoles(
        ['user', 'system_admin', 'system'],
        [{ id: '1', name: 'system admin' }],
      ),
    ).toEqual({ missingInAuth0: ['user'], onlyInAuth0: [] });
    for (const remote of [
      [{ id: '1', name: 'system' }],
      [{ id: '1', name: 'other' }],
      [
        { id: '1', name: 'admin' },
        { id: '1', name: 'user' },
      ],
      [
        { id: '1', name: 'system admin' },
        { id: '2', name: 'system_admin' },
      ],
    ])
      expect(() => compareRoles([], remote)).toThrow();
  });
  const actor = {
    status: 'active' as const,
    userId: 'one',
    roles: [Role.SYSTEM_ADMIN],
    permissions: [Permission.ROLES_ASSIGN],
  };
  it('requires a different active system administrator with the specific operation', () => {
    expect(() => requireOperator(actor, 'one', 'assign')).toThrow();
    expect(() =>
      requireOperator({ ...actor, roles: ['admin'] }, 'two', 'assign'),
    ).toThrow();
    expect(() =>
      requireOperator(
        { ...actor, permissions: ['update:users'] },
        'two',
        'assign',
      ),
    ).toThrow();
    expect(() => requireOperator(actor, 'two', 'remove')).toThrow();
    expect(() => requireOperator(actor, 'two', 'assign')).not.toThrow();
  });
  it('separates financial and compliance reports from each other and operations', () => {
    for (const [role, type] of [
      [Role.FINANCE_ADMIN, ReportType.FINANCIAL],
      [Role.COMPLIANCE_OFFICER, ReportType.COMPLIANCE],
    ] as const) {
      expect(
        visibleReports({
          ...actor,
          roles: [role],
          permissions: rolePermissions[role],
        }),
      ).toEqual([type]);
    }
    expect(rolePermissions.verifier).toEqual(['documents:verify']);
  });
});
