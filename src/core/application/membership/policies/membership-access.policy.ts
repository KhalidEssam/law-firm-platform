import { Role, Permission } from '../../../../authorization/catalog';
import { FinancialEvidencePolicy } from '../../auth/financial-evidence.policy';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Membership } from '../../../domain/membership/entities/membership.entity';
import {
  MEMBERSHIP_UNIT_OF_WORK,
  type IMembershipUnitOfWork,
  type MembershipTransaction,
} from '../../../domain/membership/ports/membership.uow';
import {
  type AuthorizationActor,
  requireActiveActor,
  hasPermission,
  requirePermission,
} from '../../auth/authorization-actor';

export const membershipStaff = [Role.SYSTEM_ADMIN, 'platform'] as const;
const admins = [Role.SYSTEM_ADMIN];
const management = {
  permission: Permission.UPDATE_MEMBERSHIPS,
  roles: admins,
  self: true,
  write: true,
} as const;
const operations = {
  read: {
    permission: 'read:memberships',
    roles: membershipStaff,
    self: true,
    write: false,
  },
  cancel: management,
  renew: management,
  autoRenew: management,
  coupon: management,
  changeTier: management,
  pause: management,
  resume: management,
  reactivate: management,
  payment: {
    permission: 'create:membership-payments',
    roles: admins,
    self: true,
    write: true,
  },
  consume: {
    permission: 'update:quotas',
    roles: membershipStaff,
    self: false,
    write: true,
  },
  recordUsage: {
    permission: 'create:service-usage',
    roles: membershipStaff,
    self: false,
    write: true,
  },
  unbilled: {
    permission: 'read:memberships',
    roles: membershipStaff,
    self: false,
    write: false,
  },
} as const;

@Injectable()
export class MembershipAccessPolicy {
  constructor(
    @Inject(MEMBERSHIP_UNIT_OF_WORK)
    private readonly store: IMembershipUnitOfWork,
    private readonly evidence: FinancialEvidencePolicy = new FinancialEvidencePolicy(),
  ) {}

  requireEntitlement(price: number) {
    this.evidence.requireEntitlement(price);
  }
  // The server chooses the operation. Only an explicit staff grant removes the owner predicate.
  async run<T>(
    actor: AuthorizationActor,
    id: string,
    operation: keyof typeof operations,
    work: (tx: MembershipTransaction, membership: Membership) => Promise<T>,
  ): Promise<T> {
    const policy = operations[operation];
    const staff = hasPermission(actor, policy.roles, policy.permission);
    if (
      !staff &&
      (!policy.self ||
        !actor.roles.some(
          (role) =>
            role === 'user' || (operation === 'read' && role === 'partner'),
        ))
    ) {
      throw new ForbiddenException();
    }
    if (!id?.trim()) throw new NotFoundException('Membership not found');
    return this.store.transaction(async (tx) => {
      const membership = await tx.lockMembership(
        id,
        staff ? null : actor.userId,
        policy.write,
      );
      if (!membership || (!staff && membership.userId !== actor.userId)) {
        throw new NotFoundException('Membership not found');
      }
      if (
        ['pause', 'resume', 'changeTier', 'renew', 'reactivate'].includes(
          operation,
        ) &&
        (await tx.managed(id))
      )
        throw new ForbiddenException(
          'Use a membership purchase for changes to coverage',
        );
      if (['renew', 'resume', 'reactivate'].includes(operation)) {
        const tier = await tx.tiers.findById(membership.tierId);
        if (!tier?.isActive)
          throw new NotFoundException('Membership tier not found');
        this.requireEntitlement(tier.price.amount);
      }
      const result = await work(tx, membership);
      if (policy.write || membership.userId !== actor.userId) {
        await tx.audit(actor.userId, operation, membership.id);
      }
      return result;
    });
  }
}

export function ownUserId(actor: AuthorizationActor): string {
  requireActiveActor(actor);
  if (
    !actor.roles.some((role) =>
      ['user', 'partner', ...membershipStaff].includes(role),
    )
  )
    throw new ForbiddenException();
  return actor.userId;
}

export function requireMembershipStaff(
  actor: AuthorizationActor,
  permission: string,
  adminOnly = false,
): void {
  requirePermission(actor, adminOnly ? admins : membershipStaff, permission);
}
