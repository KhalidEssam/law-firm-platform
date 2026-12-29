import { Role } from '../../../authorization/catalog';
import type { RoleName } from '../../../authorization/catalog';
import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';

export const managers: RoleName[] = ['provider', Role.PROVIDER_ADMIN];
export const reviewers: RoleName[] = [Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN];
export const editors: RoleName[] = ['admin', Role.SYSTEM_ADMIN];
export const applicants: RoleName[] = ['user', 'provider', Role.PROVIDER_ADMIN];

export interface Organization {
  userId: string;
  isActive: boolean;
  verificationStatus: string;
  deletedAt: Date | null;
  users: { role: string; isActive: boolean; deletedAt: Date | null }[];
}

export class ProviderOrganizationAccessPolicy {
  static require(
    actor: AuthorizationActor,
    roles: string[],
    permission: string,
  ) {
    requirePermission(actor, roles, permission);
  }
  // Only the actor's own relationship is loaded. Never borrow a role from another organization.
  static scope(
    actor: AuthorizationActor,
    org: Organization,
    mode: 'profile' | 'manage' | 'review' | 'verify',
  ) {
    const owner = org.userId === actor.userId;
    const member = org.users[0];
    if (org.deletedAt) throw new NotFoundException();
    if (mode === 'review' || mode === 'verify') {
      if (owner || member) throw new ForbiddenException();
      if (mode === 'review') return 'reviewer';
    }
    if (owner && mode === 'profile' && org.verificationStatus === 'pending')
      return 'owner';
    if (!org.isActive || org.verificationStatus !== 'approved')
      throw new NotFoundException();
    if (mode === 'verify') return 'reviewer';
    if (owner && managers.some((role) => actor.roles.includes(role)))
      return 'owner';
    if (
      mode === 'manage' &&
      actor.roles.includes(Role.PROVIDER_ADMIN) &&
      member?.role === 'account_manager' &&
      member.isActive &&
      !member.deletedAt
    )
      return 'manager';
    throw new NotFoundException();
  }
  static team(
    scope: string,
    role: string,
    target: string,
    owner: string,
    actor: string,
  ) {
    if (
      target === owner ||
      target === actor ||
      (scope !== 'owner' && role === 'account_manager')
    )
      throw new ForbiddenException();
  }
  static schedule(start: string, end: string) {
    if (start >= end)
      throw new BadRequestException('Hours must be in chronological order');
  }
}
