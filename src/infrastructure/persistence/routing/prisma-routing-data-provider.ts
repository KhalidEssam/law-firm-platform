import {
  Injectable,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import type {
  IRoutingDataProvider,
  ServiceState,
} from '../../../core/application/routing/ports/routing-data-provider';
import { RequestType } from '../../../core/domain/routing/value-objects/request-type.vo';
import { currentAssignment } from '../shared/assignment-transaction';
import { currentCredential } from '../provider/organization-transaction';
import { eligibleProfessional } from '../shared/eligible-professional';

interface Totals {
  id: string;
  active: number;
  pending: number;
  progress: number;
  completed: number;
}

@Injectable()
export class PrismaRoutingDataProvider implements IRoutingDataProvider {
  constructor(private readonly prisma: PrismaService) {}
  private get db() {
    return currentAssignment() ?? this.prisma;
  }

  private async candidates(type?: RequestType) {
    const names =
      type === RequestType.CONSULTATION ? ['provider'] : ['provider', 'lawyer'];
    const teams = await this.db.providerUser.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        canAcceptRequests: true,
        user: {
          profileStatus: 'active',
          deletedAt: null,
          roles: {
            some: {
              deletedAt: null,
              role: { deletedAt: null, name: { in: names } },
            },
          },
        },
        provider: {
          isActive: true,
          deletedAt: null,
          verificationStatus: 'approved',
        },
      },
      select: {
        userId: true,
        providerId: true,
        user: { select: { fullName: true, username: true, city: true } },
        provider: {
          select: {
            specializations: {
              where: { specialization: { isActive: true } },
              select: {
                specialization: { select: { name: true } },
                credentials: {
                  where: currentCredential(new Date()),
                  select: { experienceYears: true },
                },
              },
            },
          },
        },
      },
      orderBy: [{ userId: 'asc' }, { providerId: 'asc' }],
    });
    const [ratings, counts] = await Promise.all([
      this.db.providerReview.groupBy({
        by: ['providerId'],
        where: {
          isPublic: true,
          providerId: { in: teams.map((t) => t.providerId) },
        },
        _avg: { rating: true },
      }),
      this.totals(),
    ]);
    const scores = new Map(
      ratings.map((r) => [r.providerId, r._avg.rating ?? undefined]),
    );
    const workloads = new Map(counts.map((c) => [c.id, c]));
    return teams.map(
      ({
        userId: id,
        user,
        providerId,
        provider: { specializations: specs },
      }) => {
        const totals = workloads.get(id);
        return {
          id,
          isActive: true,
          canAcceptRequests: true,
          activeRequestCount: totals?.active ?? 0,
          rating: scores.get(providerId),
          region: user.city ?? undefined,
          specializations: specs.map((s) => s.specialization.name),
          verifiedExpertise: specs.flatMap((s) =>
            s.credentials.map((c) => ({
              name: s.specialization.name,
              years: c.experienceYears,
            })),
          ),
          isCertified: specs.some((s) => s.credentials.length > 0),
          experienceYears: specs
            .flatMap((s) => s.credentials)
            .reduce((n, s) => Math.max(n, s.experienceYears ?? 0), 0),
          name: user.fullName || user.username || 'Provider',
          totals,
        };
      },
    );
  }
  providers(type: RequestType) {
    return this.candidates(type);
  }
  async workload() {
    const rows = await this.candidates();
    const unique = new Map(rows.map((p) => [p.id, p]));
    return [...unique.values()]
      .map((p) => ({
        providerId: p.id,
        providerName: p.name,
        activeRequests: p.activeRequestCount,
        pendingRequests: p.totals?.pending ?? 0,
        inProgressRequests: p.totals?.progress ?? 0,
        completedToday: p.totals?.completed ?? 0,
        rating: p.rating,
        specializations: p.specializations,
        isAvailable: true,
      }))
      .sort((a, b) => a.activeRequests - b.activeRequests);
  }
  private totals() {
    return this.db.$queryRaw<Totals[]>`
 WITH requests AS (
 SELECT "assignedProviderId" id,status,"completedAt" finished FROM "ConsultationRequest" WHERE "deletedAt" IS NULL
 UNION ALL SELECT "assignedProviderId",status,"completedAt" FROM "LegalOpinionRequest" WHERE "deletedAt" IS NULL
 UNION ALL SELECT "assignedProviderId",status,"completedAt" FROM "ServiceRequest" WHERE "deletedAt" IS NULL
 UNION ALL SELECT "assignedProviderId",status,"closedAt" FROM "LitigationCase" WHERE "deletedAt" IS NULL
 UNION ALL SELECT "assignedProviderId",status,"completedAt" FROM "CallRequest" WHERE "deletedAt" IS NULL
 )
 SELECT id, count(*) FILTER(WHERE status IN ('pending','assigned','in_progress','scheduled','rescheduled','quote_sent','quote_accepted'))::int active,
 count(*) FILTER(WHERE status='pending')::int pending,
 count(*) FILTER(WHERE status='in_progress')::int progress,
 count(*) FILTER(WHERE status IN ('closed','completed') AND finished>=date_trunc('day',now() AT TIME ZONE 'UTC'))::int completed
 FROM requests WHERE id IS NOT NULL GROUP BY id`;
  }
  async activeWorker(userId: string) {
    // Internal jobs have no HTTP guard. Recheck the persisted principal inside the assignment transaction.
    const rows = await this.db.$queryRaw<{ name: string }[]>`
 SELECT p.name FROM "User" u
 JOIN "UserRole" ur ON ur."userId"=u.id
 JOIN "Role" r ON r.id=ur."roleId"
 JOIN "RolePermission" rp ON rp."roleId"=r.id
 JOIN "Permission" p ON p.id=rp."permissionId"
 WHERE u.id=${userId} AND u."profileStatus"='active' AND u."deletedAt" IS NULL
 AND r.name='system' AND r."deletedAt" IS NULL AND ur."deletedAt" IS NULL
 AND p.name IN ('routing:automate','service:assign') AND p."deletedAt" IS NULL AND rp."deletedAt" IS NULL
 FOR SHARE OF u,ur,r,rp,p`;
    return rows.length === 2;
  }
  async service(id: string) {
    const [row] = await this.db.$queryRaw<ServiceState[]>`
 SELECT id,"subscriberId",category,status,"assignedProviderId" FROM "ServiceRequest"
 WHERE id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
    return row ?? null;
  }
  async recordServiceAssignment(
    previous: ServiceState,
    providerId: string,
    actorId: string,
    reason?: string,
  ) {
    const db = currentAssignment();
    if (!db) throw new Error('Assignment requires a transaction');
    if (
      !(await eligibleProfessional(db, providerId, true)) ||
      !(await db.providerUser.findFirst({
        where: {
          userId: providerId,
          deletedAt: null,
          isActive: true,
          canAcceptRequests: true,
          provider: {
            isActive: true,
            deletedAt: null,
            verificationStatus: 'approved',
          },
        },
        select: { id: true },
      }))
    )
      throw new BadRequestException('Provider unavailable');
    const { id, assignedProviderId, subscriberId } = previous;
    const status =
      previous.status === 'in_progress' ? 'in_progress' : 'assigned';
    const saved = await db.serviceRequest.updateMany({
      where: {
        id,
        deletedAt: null,
        subscriberId,
        assignedProviderId,
        status: assignedProviderId ? status : 'pending',
      },
      data: { assignedProviderId: providerId, status },
    });
    if (!saved.count) throw new ConflictException('Request changed');
    await db.requestStatusHistory.create({
      data: {
        serviceRequestId: id,
        fromStatus: previous.status,
        toStatus: status,
        reason: reason ?? 'Provider assigned',
        changedBy: actorId,
      },
    });
    await db.auditLog.create({
      data: {
        userId: actorId,
        entityType: 'service',
        entityId: id,
        action: assignedProviderId ? 'service.reassign' : 'service.assign',
        details: {
          previousProviderId: assignedProviderId,
          providerId,
          from: previous.status,
          to: status,
        },
      },
    });
  }
}
