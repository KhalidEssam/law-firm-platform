import { ConflictException } from '@nestjs/common';
import {
  Prisma,
  type CallRequest as Row,
  type RequestStatus,
} from '@prisma/client';
import { CallRequest } from '../../../core/domain/call-request/entities/call-request.entity';
import {
  CallStatus,
  mapPrismaStatusToCallStatus,
} from '../../../core/domain/call-request/value-objects/call-status.vo';
import type {
  ICallRequestRepository,
  CallScope,
  CallFilter,
} from '../../../core/domain/call-request/ports/call-request.repository';
import { eligibleProfessional } from '../shared/eligible-professional';

function scopeWhere(scope: CallScope): Prisma.CallRequestWhereInput {
  const base = { deletedAt: null };
  if (scope.kind === 'staff') return base;
  const owner = { subscriberId: scope.userId },
    professional = {
      assignedProviderId: scope.userId,
      subscriberId: { not: scope.userId },
    };
  if (scope.kind === 'participant')
    return { ...base, OR: [owner, professional] };
  return { ...base, ...(scope.kind === 'owner' ? owner : professional) };
}
function state(status: RequestStatus) {
  if (!Object.values<string>(CallStatus).includes(status))
    throw new ConflictException('Unrecognized call state requires review');
  return mapPrismaStatusToCallStatus(status);
}
function domain(row: Row) {
  return CallRequest.rehydrate({
    ...row,
    status: state(row.status),
    callLink:
      row.assignedProviderId &&
      row.callLinkProviderId === row.assignedProviderId
        ? row.callLink
        : null,
  });
}
const booked: RequestStatus[] = ['scheduled', 'rescheduled'];
export class PrismaCallRequestRepository implements ICallRequestRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}
  eligible(id: string, accepting: boolean, roles?: string[]) {
    return eligibleProfessional(this.db, id, accepting, roles);
  }
  async find(id: string, scope: CallScope, lock: boolean) {
    const row = await this.db.callRequest.findFirst({
      where: { ...scopeWhere(scope), id },
    });
    if (!row) return null;
    if (lock)
      await this.db
        .$queryRaw`SELECT id FROM "CallRequest" WHERE id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
    return domain(row);
  }
  async list(scope: CallScope, q: CallFilter) {
    const {
      limit = 20,
      offset = 0,
      orderBy = 'createdAt',
      orderDirection = 'desc',
    } = q;
    const time =
      q.view === 'overdue'
        ? { lt: new Date() }
        : q.view === 'upcoming'
          ? { gte: new Date() }
          : { gte: q.scheduledAfter, lte: q.scheduledBefore };
    const where: Prisma.CallRequestWhereInput = {
      AND: [
        scopeWhere(scope),
        {
          subscriberId: q.subscriberId,
          assignedProviderId: q.providerId,
          consultationType: q.consultationType,
          status: q.view
            ? {
                in:
                  q.view === 'scheduled' ? [...booked, 'in_progress'] : booked,
              }
            : q.status,
          scheduledAt: time,
        },
      ],
    };
    const rows = await this.db.callRequest.findMany({
      where,
      skip: offset,
      take: limit,
      orderBy: [{ [orderBy]: orderDirection }, { id: 'asc' }],
      select: {
        id: true,
        requestNumber: true,
        status: true,
        scheduledAt: true,
        scheduledDuration: true,
        createdAt: true,
      },
    });
    const total = await this.db.callRequest.count({ where });
    return {
      data: rows.map((r) => ({ ...r, status: state(r.status) })),
      total,
      offset,
      limit,
      hasMore: offset + rows.length < total,
    };
  }
  async minutes(subscriberId: string, start: Date, end: Date) {
    const totals = await this.db.callRequest.aggregate({
      where: {
        subscriberId,
        deletedAt: null,
        status: 'completed',
        completedAt: { gte: start, lte: end },
      },
      _sum: { actualDuration: true },
    });
    return totals._sum.actualDuration ?? 0;
  }
  async conflicts(
    provider: string,
    at: Date,
    minutes: number,
    except?: string,
  ) {
    const end = new Date(at.getTime() + minutes * 60000);
    const [row] = await this.db.$queryRaw<{ busy: boolean }[]>`SELECT EXISTS (
SELECT 1 FROM "CallRequest" WHERE "assignedProviderId"=${provider} AND "deletedAt" IS NULL
AND status IN ('scheduled','rescheduled','in_progress') AND id <> ${except ?? ''}
AND "scheduledAt" < ${end} AND "scheduledAt"+COALESCE("scheduledDuration",120)*interval '1 minute' > ${at}
) AS busy`;
    return row.busy;
  }
  async verifiedRecording(c: CallRequest, url: string) {
    if (!c.assignedProviderId || !c.callStartedAt) return false;
    const rows = await this.db.$queryRaw<
      { id: string }[]
    >`SELECT "callRequestId" AS id FROM "CallRecordingEvidence"
WHERE "callRequestId"=${c.id} AND "subscriberId"=${c.subscriberId} AND "providerId"=${c.assignedProviderId}
AND "recordingUrl"=${url} AND "revokedAt" IS NULL AND "verifiedAt">=${c.callStartedAt} AND "verifiedAt"<=${new Date()} FOR SHARE`;
    return rows.length === 1;
  }
  async create(c: CallRequest) {
    return domain(await this.db.callRequest.create({ data: c.toObject() }));
  }
  async save(c: CallRequest, previousVersion: Date) {
    const {
      assignedProviderId,
      status,
      scheduledAt,
      scheduledDuration,
      actualDuration,
      callStartedAt,
      callEndedAt,
      recordingUrl,
      callPlatform,
      callLink,
      completedAt,
    } = c.toObject();
    return domain(
      await this.db.callRequest.update({
        where: {
          id: c.id,
          subscriberId: c.subscriberId,
          deletedAt: null,
          updatedAt: previousVersion,
        },
        data: {
          assignedProviderId,
          status,
          scheduledAt,
          scheduledDuration,
          actualDuration,
          callStartedAt,
          callEndedAt,
          recordingUrl,
          callPlatform,
          callLink,
          callLinkProviderId: callLink ? assignedProviderId : null,
          completedAt,
        },
      }),
    );
  }
  async record(
    c: CallRequest,
    userId: string,
    action: string,
    previous?: CallStatus,
    previousProvider?: string | null,
    reason?: string,
  ) {
    await this.db.requestStatusHistory.create({
      data: {
        callRequestId: c.id,
        changedBy: userId,
        fromStatus: previous,
        toStatus: c.status,
        reason: reason ?? action,
      },
    });
    await this.db.auditLog.create({
      data: {
        entityType: 'call',
        entityId: c.id,
        userId,
        action: 'call.' + action,
        details: {
          from: previous ?? null,
          to: c.status,
          previousProvider: previousProvider ?? null,
          provider: c.assignedProviderId,
        },
      },
    });
  }
}
