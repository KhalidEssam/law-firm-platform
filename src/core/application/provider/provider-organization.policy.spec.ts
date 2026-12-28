import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  ProviderOrganizationAccessPolicy as Policy,
  type Organization,
  managers,
} from './provider-organization.policy';
import { price } from '../../../infrastructure/persistence/provider/provider-offerings';

describe('ACCESS-04 organization boundaries', () => {
  const permission = 'create:provider-service';
  const owner = {
    status: 'active' as const,
    userId: 'owner',
    roles: ['provider'],
    permissions: [permission],
  };
  const manager = { ...owner, userId: 'manager', roles: ['provider admin'] };
  const member = { role: 'account_manager', isActive: true, deletedAt: null };
  const org: Organization = {
    userId: owner.userId,
    isActive: true,
    deletedAt: null,
    verificationStatus: 'approved',
    users: [],
  };
  it('requires a current actor and matching capability', () => {
    Policy.require(owner, managers, permission);
    for (const actor of [
      { ...owner, status: 'pending' as const },
      { ...owner, permissions: [] },
      { ...owner, roles: ['admin'] },
    ]) {
      expect(() => Policy.require(actor, managers, permission)).toThrow(
        ForbiddenException,
      );
    }
  });
  it('allows an applicant to correct only their own pending application', () => {
    const pending = { ...org, isActive: false, verificationStatus: 'pending' };
    expect(
      Policy.scope({ ...owner, roles: ['user'] }, pending, 'profile'),
    ).toBe('owner');
    expect(() => Policy.scope(owner, pending, 'manage')).toThrow(
      NotFoundException,
    );
    expect(() => Policy.scope(manager, pending, 'profile')).toThrow(
      NotFoundException,
    );
  });
  it.each([
    { isActive: false },
    { verificationStatus: 'rejected' },
    { verificationStatus: 'suspended' },
    { deletedAt: new Date() },
  ])('denies inactive organizations %p', (patch) => {
    expect(() => Policy.scope(owner, { ...org, ...patch }, 'manage')).toThrow(
      NotFoundException,
    );
  });
  it('requires both a manager role and active relationship at the requested firm', () => {
    expect(Policy.scope(manager, { ...org, users: [member] }, 'manage')).toBe(
      'manager',
    );
    for (const users of [
      [],
      [{ ...member, isActive: false }],
      [{ ...member, deletedAt: new Date() }],
      [{ ...member, role: 'lawyer' }],
    ]) {
      expect(() => Policy.scope(manager, { ...org, users }, 'manage')).toThrow(
        NotFoundException,
      );
    }
    expect(() =>
      Policy.scope(manager, { ...org, users: [member] }, 'profile'),
    ).toThrow(NotFoundException);
  });
  it('forbids self review including dual-role reviewers', () => {
    expect(() => Policy.scope(owner, org, 'review')).toThrow(
      ForbiddenException,
    );
    expect(() =>
      Policy.scope(manager, { ...org, users: [member] }, 'verify'),
    ).toThrow(ForbiddenException);
  });
  it('prevents owner removal, self-management and delegated manager grants', () => {
    for (const [target, role] of [
      ['owner', 'lawyer'],
      ['manager', 'lawyer'],
      ['another', 'account_manager'],
    ]) {
      expect(() =>
        Policy.team('manager', role, target, 'owner', 'manager'),
      ).toThrow(ForbiddenException);
    }
  });
  it('rejects invalid slots and conflicting prices even with a zero bound', () => {
    expect(() => Policy.schedule('09:00', '09:00')).toThrow(
      BadRequestException,
    );
    expect(() =>
      price({ type: 'range', currency: 'SAR', minAmount: 10, maxAmount: 0 }),
    ).toThrow(BadRequestException);
    expect(() =>
      price({ type: 'fixed', currency: 'SAR', minAmount: 0, amount: 1 }),
    ).toThrow(BadRequestException);
  });
});
