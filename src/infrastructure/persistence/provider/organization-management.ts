import { Role, Permission } from '../../../authorization/catalog';
import {
  Injectable,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import type { AuthorizationActor as Actor } from '../../../core/application/auth/authorization-actor';
import {
  ProviderOrganizationAccessPolicy as Policy,
  applicants,
  managers,
  reviewers,
} from '../../../core/application/provider/provider-organization.policy';
import type {
  ProfileCreate,
  ProfileEdit,
  TeamCreate,
  TeamEdit,
  Page,
} from '../../../core/application/provider/provider.dto';
import {
  OrganizationTransaction,
  organization,
  present,
  changes,
  type Tx,
} from './organization-transaction';

const profileFields = {
  id: true,
  organizationName: true,
  organizationNameAr: true,
  verificationStatus: true,
  isActive: true,
};
const teamFields = {
  id: true,
  providerId: true,
  userId: true,
  role: true,
  specializations: true,
  isActive: true,
  canAcceptRequests: true,
};
async function eligible(tx: Tx, userId: string, role: TeamCreate['role']) {
  const roles =
    role === 'lawyer'
      ? ['provider', 'lawyer']
      : role === 'account_manager'
        ? [Role.PROVIDER_ADMIN]
        : [Role.PROVIDER_MANAGER, 'provider', 'lawyer'];
  const user = await tx.user.findFirst({
    where: {
      id: userId,
      profileStatus: 'active',
      deletedAt: null,
      roles: {
        some: {
          deletedAt: null,
          role: { deletedAt: null, name: { in: roles } },
        },
      },
    },
    select: { id: true },
  });
  if (!user) throw new BadRequestException('Ineligible team member');
}

@Injectable()
export class OrganizationManagement {
  constructor(private readonly store: OrganizationTransaction) {}

  register(actor: Actor, d: ProfileCreate) {
    return this.store.run(
      actor,
      applicants,
      Permission.CREATE_PROVIDER_PROFILE,
      (tx) =>
        tx.providerProfile.create({
          data: {
            userId: actor.userId,
            organizationName: d.organizationName,
            organizationNameAr: d.organizationNameAr,
            licenseNumber: d.licenseNumber.toUpperCase(),
            taxNumber: d.taxNumber,
            description: d.description,
            descriptionAr: d.descriptionAr,
            businessEmail: d.businessEmail,
            businessPhone: d.businessPhone,
            website: d.website,
            isActive: false,
            verificationStatus: 'pending',
          },
          select: profileFields,
        }),
    );
  }
  edit(actor: Actor, id: string, d: ProfileEdit) {
    return this.store.run(
      actor,
      applicants,
      Permission.UPDATE_PROVIDER_PROFILE,
      async (tx, authorized) => {
        await organization(tx, authorized, id, 'profile');
        changes(d);
        return tx.providerProfile.update({
          where: { id, userId: actor.userId, deletedAt: null },
          data: {
            description: d.description,
            descriptionAr: d.descriptionAr,
            businessEmail: d.businessEmail,
            businessPhone: d.businessPhone,
            website: d.website,
          },
          select: profileFields,
        });
      },
    );
  }
  deactivate(actor: Actor, id: string) {
    return this.store.run(
      actor,
      applicants,
      Permission.DELETE_PROVIDER_PROFILE,
      async (tx, authorized) => {
        await organization(tx, authorized, id, 'profile');
        await tx.providerUser.updateMany({
          where: { providerId: id },
          data: { isActive: false, canAcceptRequests: false },
        });
        return tx.providerProfile.update({
          where: { id, userId: actor.userId, deletedAt: null },
          data: { isActive: false, deletedAt: new Date() },
          select: { id: true },
        });
      },
    );
  }
  review(actor: Actor, id: string, approve: boolean) {
    return this.store.run(
      actor,
      reviewers,
      approve
        ? Permission.APPROVE_PROVIDER_PROFILE
        : Permission.REJECT_PROVIDER_PROFILE,
      async (tx, authorized) => {
        const org = await organization(tx, authorized, id, 'review');
        if (org.status !== 'pending')
          throw new ConflictException('Review requires a pending application');
        return tx.providerProfile.update({
          where: {
            id,
            verificationStatus: 'pending',
            deletedAt: null,
            user: { profileStatus: 'active', deletedAt: null },
          },
          data: {
            verificationStatus: approve ? 'approved' : 'rejected',
            isActive: approve,
          },
          select: profileFields,
        });
      },
    );
  }
  member(actor: Actor, id: string) {
    return this.store.run(
      actor,
      managers,
      Permission.READ_PROVIDER_USER,
      async (tx, authorized) => {
        const member = present(
          await tx.providerUser.findFirst({
            where: { id, deletedAt: null },
            select: teamFields,
          }),
        );
        await organization(tx, authorized, member.providerId);
        return member;
      },
      false,
    );
  }
  team(actor: Actor, providerId: string, q: Page) {
    return this.store.run(
      actor,
      managers,
      Permission.READ_PROVIDER_USER,
      async (tx, authorized) => {
        await organization(tx, authorized, providerId);
        const where = { providerId, deletedAt: null };
        return {
          data: await tx.providerUser.findMany({
            where,
            select: teamFields,
            orderBy: { id: 'asc' },
            take: Number(q.limit ?? 25),
            skip: Number(q.offset ?? 0),
          }),
          total: await tx.providerUser.count({ where }),
        };
      },
      false,
    );
  }
  add(actor: Actor, d: TeamCreate) {
    return this.store.run(
      actor,
      managers,
      Permission.CREATE_PROVIDER_USER,
      async (tx, authorized) => {
        const org = await organization(tx, authorized, d.providerId);
        Policy.team(org.scope, d.role, d.userId, org.owner, actor.userId);
        await eligible(tx, d.userId, d.role);
        return tx.providerUser.create({
          data: {
            providerId: d.providerId,
            userId: d.userId,
            role: d.role,
            specializations: d.specializations,
            canAcceptRequests: false,
          },
          select: teamFields,
        });
      },
    );
  }
  changeMember(actor: Actor, id: string, d?: TeamEdit) {
    return this.store.run(
      actor,
      managers,
      d ? Permission.UPDATE_PROVIDER_USER : Permission.DELETE_PROVIDER_USER,
      async (tx, authorized) => {
        const m = present(
          await tx.providerUser.findFirst({
            where: { id, deletedAt: null },
            select: teamFields,
          }),
        );
        const org = await organization(tx, authorized, m.providerId);
        Policy.team(org.scope, m.role, m.userId, org.owner, actor.userId);
        if (d) {
          changes(d);
          if (d.canAcceptRequests) {
            if (!m.isActive || m.role !== 'lawyer')
              throw new ForbiddenException();
            await eligible(tx, m.userId, m.role);
          }
        }
        return tx.providerUser.update({
          where: { id, providerId: m.providerId, deletedAt: null },
          data: d
            ? {
                canAcceptRequests: d.canAcceptRequests,
                specializations: d.specializations,
              }
            : {
                deletedAt: new Date(),
                isActive: false,
                canAcceptRequests: false,
              },
          select: teamFields,
        });
      },
    );
  }
}
