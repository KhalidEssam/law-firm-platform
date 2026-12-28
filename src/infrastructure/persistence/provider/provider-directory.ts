import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import type {
  Page,
  CatalogQuery,
  ExpertiseQuery,
} from '../../../core/application/provider/provider.dto';
import {
  visibleProvider,
  currentCredential,
  present,
} from './organization-transaction';

const profile = {
  id: true,
  organizationName: true,
  organizationNameAr: true,
  description: true,
  descriptionAr: true,
};
const service = {
  id: true,
  providerId: true,
  serviceId: true,
  service: { select: { name: true, nameAr: true, category: true } },
};
const available = { isAvailable: true, provider: visibleProvider };
const slot = {
  id: true,
  providerId: true,
  dayOfWeek: true,
  startTime: true,
  endTime: true,
};
const active = {
  isActive: true,
  provider: visibleProvider,
  service: { isActive: true },
};
const catalog = {
  id: true,
  name: true,
  nameAr: true,
  category: true,
  description: true,
  descriptionAr: true,
};
const page = (q: Page) => ({
  take: Number(q.limit ?? 25),
  skip: Number(q.offset ?? 0),
});
const snapshot = { isolationLevel: 'RepeatableRead' } as const;

@Injectable()
export class ProviderDirectory {
  constructor(private readonly db: PrismaService) {}
  profile(id: string) {
    return this.db.providerProfile
      .findFirst({ where: { id, ...visibleProvider }, select: profile })
      .then(present);
  }
  profiles(q: Page) {
    return this.db.$transaction(
      async (tx) => ({
        data: await tx.providerProfile.findMany({
          where: visibleProvider,
          select: profile,
          orderBy: { id: 'asc' },
          ...page(q),
        }),
        total: await tx.providerProfile.count({ where: visibleProvider }),
      }),
      snapshot,
    );
  }
  service(id: string) {
    return this.db.providerService
      .findFirst({ where: { id, ...active }, select: service })
      .then(present);
  }
  services(providerId: string, q: Page) {
    const where = { providerId, ...active };
    return this.db.$transaction(
      async (tx) => ({
        data: await tx.providerService.findMany({
          where,
          select: service,
          orderBy: { id: 'asc' },
          ...page(q),
        }),
        total: await tx.providerService.count({ where }),
      }),
      snapshot,
    );
  }
  schedule(id: string) {
    return this.db.providerSchedule
      .findFirst({ where: { id, ...available }, select: slot })
      .then(present);
  }
  hours(providerId: string, day?: string) {
    return this.db.providerSchedule.findMany({
      where: {
        providerId,
        ...available,
        dayOfWeek: day === undefined ? undefined : Number(day),
      },
      select: slot,
      orderBy: { dayOfWeek: 'asc' },
    });
  }
  categories() {
    return this.db.specialization
      .findMany({
        where: { isActive: true },
        distinct: ['category'],
        select: { category: true },
        orderBy: { category: 'asc' },
      })
      .then((rows) => ({ categories: rows.map((r) => r.category) }));
  }
  specialization(id: string) {
    return this.db.specialization
      .findFirst({ where: { id, isActive: true }, select: catalog })
      .then(present);
  }
  catalog(q: CatalogQuery) {
    const search = q.searchTerm
      ? { contains: q.searchTerm, mode: 'insensitive' as const }
      : undefined;
    const where = {
      isActive: true,
      category: q.category,
      OR: search ? [{ name: search }, { nameAr: search }] : undefined,
    };
    return this.db.$transaction(
      async (tx) => ({
        data: await tx.specialization.findMany({
          where,
          select: catalog,
          ...page(q),
          orderBy: { id: 'asc' },
        }),
        total: await tx.specialization.count({ where }),
      }),
      snapshot,
    );
  }
  private criteria(
    q: ExpertiseQuery,
    now: Date,
  ): Prisma.ProviderSpecializationWhereInput {
    const valid = currentCredential(now);
    return {
      provider: visibleProvider,
      specialization: { isActive: true },
      providerId: q.providerId,
      specializationId: q.specializationId,
      credentials: {
        none: q.isCertified === 'false' ? valid : undefined,
        some:
          q.isCertified === 'true' || q.minExperienceYears !== undefined
            ? {
                ...valid,
                experienceYears: { gte: Number(q.minExperienceYears ?? 0) },
              }
            : undefined,
      },
    };
  }
  count(specializationId: string) {
    return this.db.providerSpecialization
      .count({ where: this.criteria({ specializationId }, new Date()) })
      .then((count) => ({ count }));
  }
  async expertise(id: string) {
    return present((await this.list({}, id)).data[0]);
  }
  list(q: ExpertiseQuery, id?: string, ranked = false) {
    const now = new Date();
    // Exclude historical scores without independently counted outcomes from rankings.
    const where: Prisma.ProviderSpecializationWhereInput = {
      ...this.criteria(q, now),
      id,
      OR: ranked
        ? [
            { caseCount: 0, successRate: null },
            { outcomes: { some: { countedAt: { not: null } } } },
          ]
        : undefined,
    };
    return this.db.$transaction(async (tx) => {
      const rows = await tx.providerSpecialization.findMany({
        where,
        ...page(q),
        orderBy: ranked
          ? [
              { successRate: { sort: 'desc', nulls: 'last' } },
              { caseCount: 'desc' },
              { id: 'asc' },
            ]
          : [{ id: 'asc' }],
        select: {
          id: true,
          providerId: true,
          specializationId: true,
          credentials: {
            where: currentCredential(now),
            select: { experienceYears: true },
            orderBy: { experienceYears: 'desc' },
            take: 1,
          },
        },
      });
      return {
        data: rows.map(({ credentials, ...item }) => ({
          ...item,
          isCertified: credentials.length > 0,
          experienceYears: credentials[0]?.experienceYears ?? null,
        })),
        total: await tx.providerSpecialization.count({ where }),
      };
    }, snapshot);
  }
}
