import {
  Injectable,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import type { AuthorizationActor as Actor } from '../../../core/application/auth/authorization-actor';
import {
  managers,
  editors,
  reviewers,
} from '../../../core/application/provider/provider-organization.policy';
import type {
  CatalogCreate,
  CatalogEdit,
  Credential,
  ExpertiseCreate,
  ExpertiseEdit,
} from '../../../core/application/provider/provider.dto';
import {
  OrganizationTransaction,
  organization,
  present,
  changes,
  visibleProvider,
} from './organization-transaction';

const expertiseFields = {
  id: true,
  providerId: true,
  specializationId: true,
  experienceYears: true,
};
@Injectable()
export class ProviderExpertise {
  constructor(private readonly store: OrganizationTransaction) {}
  create(actor: Actor, d: CatalogCreate) {
    return this.store.run(actor, editors, 'specializations:create', (tx) =>
      tx.specialization.create({
        data: {
          name: d.name,
          nameAr: d.nameAr,
          category: d.category.toLowerCase(),
          description: d.description,
          descriptionAr: d.descriptionAr,
        },
      }),
    );
  }
  catalog(actor: Actor, id: string, d?: CatalogEdit | boolean) {
    return this.store.run(
      actor,
      editors,
      d === undefined ? 'specializations:delete' : 'specializations:update',
      async (tx) => {
        if (typeof d === 'boolean')
          return tx.specialization.update({
            where: { id },
            data: { isActive: d },
          });
        present(
          await tx.specialization.findUnique({
            where: { id },
            select: { id: true },
          }),
        );
        const where = { id, providers: { none: {} } };
        if (!d) return tx.specialization.delete({ where });
        changes(d);
        return tx.specialization.update({
          where,
          data: {
            name: d.name,
            nameAr: d.nameAr,
            category: d.category?.toLowerCase(),
            description: d.description,
            descriptionAr: d.descriptionAr,
          },
        });
      },
    );
  }
  declare(actor: Actor, d: ExpertiseCreate) {
    return this.store.run(
      actor,
      managers,
      'provider-specializations:create',
      async (tx, authorized) => {
        await organization(tx, authorized, d.providerId);
        present(
          await tx.specialization.findFirst({
            where: { id: d.specializationId, isActive: true },
            select: { id: true },
          }),
        );
        return tx.providerSpecialization.create({
          data: {
            providerId: d.providerId,
            specializationId: d.specializationId,
            experienceYears: d.experienceYears,
          },
          select: expertiseFields,
        });
      },
    );
  }
  modify(actor: Actor, id: string, d?: ExpertiseEdit) {
    return this.store.run(
      actor,
      managers,
      d ? 'provider-specializations:update' : 'provider-specializations:delete',
      async (tx, authorized) => {
        const { providerId } = present(
          await tx.providerSpecialization.findUnique({
            where: { id },
            select: { providerId: true },
          }),
        );
        await organization(tx, authorized, providerId);
        if (!d)
          return tx.providerSpecialization.delete({
            where: { id, providerId, caseCount: 0, isCertified: false },
            select: expertiseFields,
          });
        return tx.providerSpecialization.update({
          where: { id, providerId, specialization: { isActive: true } },
          data: { experienceYears: d.experienceYears },
          select: expertiseFields,
        });
      },
    );
  }
  credential(actor: Actor, id: string, d: Credential | string) {
    return this.store.run(
      actor,
      reviewers,
      'provider-specializations:verify',
      async (tx, authorized) => {
        const { providerId, specialization } = present(
          await tx.providerSpecialization.findUnique({
            where: { id },
            select: {
              providerId: true,
              specialization: { select: { isActive: true } },
            },
          }),
        );
        await organization(tx, authorized, providerId, 'verify');
        if (typeof d === 'string') {
          const result = await tx.providerCredential.updateMany({
            where: {
              expertiseId: id,
              name: { equals: d, mode: 'insensitive' },
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
          present(result.count);
          return { id, providerId, revoked: true };
        }
        const expiresAt = new Date(d.expiryDate);
        if (!specialization.isActive || !(expiresAt > new Date()))
          throw new BadRequestException(
            'Inactive specialization or expired credential',
          );
        const record = await tx.providerCredential.create({
          data: {
            expertiseId: id,
            name: d.name,
            issuingAuthority: d.issuingAuthority,
            certificateNumber: d.certificateNumber,
            experienceYears: d.experienceYears,
            expiresAt,
            verifiedById: actor.userId,
          },
        });
        return { id, providerId, credentialId: record.id };
      },
    );
  }
  // Evidence is independently provisioned. Never infer the organization from today's memberships.
  result(actor: Actor, caseId: string) {
    return this.store.run(
      actor,
      ['system'],
      'provider-specializations:record-case',
      async (tx) => {
        const evidence = present(
          await tx.providerCaseOutcome.findUnique({
            where: { caseId },
            include: {
              litigation: {
                select: {
                  assignedProviderId: true,
                  status: true,
                  deletedAt: true,
                  closedAt: true,
                },
              },
              expertise: { select: { providerId: true } },
            },
          }),
        );
        const {
          litigation,
          expertiseId: id,
          expertise: { providerId },
        } = evidence;
        if (
          litigation.deletedAt ||
          !litigation.closedAt ||
          !['closed', 'completed'].includes(litigation.status) ||
          litigation.assignedProviderId !== evidence.professionalId ||
          litigation.closedAt > evidence.recordedAt
        )
          throw new ConflictException('Unconfirmed case outcome');
        const where = {
          id,
          providerId,
          provider: visibleProvider,
          specialization: { isActive: true },
        };
        const select = {
          id: true,
          providerId: true,
          caseCount: true,
          successRate: true,
        };
        const existing = present(
          await tx.providerSpecialization.findFirst({ where, select }),
        );
        if (evidence.countedAt) return existing;
        // Do not overwrite unreviewed historical statistics on the first import.
        const prior = await tx.providerCaseOutcome.count({
          where: { expertiseId: id, countedAt: { not: null } },
        });
        if (
          existing.caseCount !== prior ||
          (!prior && existing.successRate !== null)
        )
          throw new ConflictException('Reconcile historical results first');
        const claimed = await tx.providerCaseOutcome.updateMany({
          where: { caseId, countedAt: null },
          data: { countedAt: new Date() },
        });
        if (!claimed.count) throw new ConflictException();
        const counted = { expertiseId: id, countedAt: { not: null } };
        const caseCount = await tx.providerCaseOutcome.count({
          where: counted,
        });
        const wins = await tx.providerCaseOutcome.count({
          where: { ...counted, successful: true },
        });
        return tx.providerSpecialization.update({
          where,
          data: {
            caseCount,
            successRate: Math.round((10000 * wins) / caseCount) / 100,
          },
          select,
        });
      },
    );
  }
}
