import { requirePrivate } from '../../../core/application/document/private-file';
import { ConflictException } from '@nestjs/common';
import { Prisma, type SupportTicket as Row } from '@prisma/client';
import { SupportTicket } from '../../../core/domain/support-ticket/entities';
import type {
  ISupportTicketRepository,
  TicketKey,
  TicketScope,
  TicketFilter,
  TicketStats,
  TicketPeriod,
  TicketSnapshot,
  TicketAction,
  TicketAudience,
  TicketFile,
} from '../../../core/domain/support-ticket/ports';

type Where = Prisma.SupportTicketWhereInput;
const active: Where = { status: { in: ['open', 'in_progress'] } };
const high: Where = { ...active, priority: { in: ['high', 'urgent'] } };
const overdue = (days = 3): Where => ({
  ...active,
  createdAt: { lt: new Date(Date.now() - days * 86400000) },
});
function visible(scope: TicketScope): Where {
  if (scope.kind === 'supervisor') return {};
  const owner = { subscriberId: scope.userId };
  const agent = {
    assignedTo: scope.userId,
    subscriberId: { not: scope.userId },
  };
  if (scope.kind === 'owner') return owner;
  if (scope.kind === 'agent') return agent;
  return { OR: [owner, agent] };
}
function queue(q: TicketFilter): Where {
  switch (q.queue) {
    case 'open':
      return { status: 'open' };
    case 'active':
      return active;
    case 'unassigned':
      return { ...active, assignedTo: null };
    case 'high-priority':
      return high;
    case 'overdue':
      return overdue(q.maxAgeDays);
    case 'requiring-attention':
      return { OR: [high, overdue(), { assignedTo: null, status: 'open' }] };
    default:
      return {};
  }
}
function domain(row: Row) {
  return SupportTicket.rehydrate({
    ...row,
    assignedTo: row.assignedTo ?? undefined,
    resolvedAt: row.resolvedAt ?? undefined,
    deletedAt: row.deletedAt ?? undefined,
  });
}
function fields(t: SupportTicket) {
  return {
    subject: t.subject,
    description: t.description,
    status: t.status.getValue(),
    priority: t.priority.getValue(),
    assignedTo: t.assignedTo ?? null,
    resolvedAt: t.resolvedAt ?? null,
    deletedAt: t.deletedAt ?? null,
  };
}

export class PrismaSupportTicketRepository implements ISupportTicketRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}
  async grants(userId: string) {
    const grants = await this.db.userRole.findMany({
      where: {
        userId,
        deletedAt: null,
        user: { profileStatus: 'active', deletedAt: null },
        role: {
          deletedAt: null,
          name: {
            in: ['user', 'support_agent', 'admin', 'platform', 'system_admin'],
          },
        },
      },
      select: {
        role: {
          select: {
            name: true,
            permissions: {
              where: {
                deletedAt: null,
                permission: {
                  deletedAt: null,
                  OR: [
                    { name: { endsWith: ':support-tickets' } },
                    {
                      name: {
                        in: [
                          'documents:verify',
                          'documents:delete',
                          'documents:restore',
                        ],
                      },
                    },
                  ],
                },
              },
              select: { permission: { select: { name: true } } },
            },
          },
        },
      },
    });
    return grants.map(({ role }) => ({
      role: role.name.replaceAll('_', ' '),
      permissions: role.permissions.map((p) => p.permission.name),
    }));
  }
  async find(key: TicketKey, scope: TicketScope, lock: boolean) {
    const row = await this.db.supportTicket.findFirst({
      where: {
        ...('id' in key ? { id: key.id } : { ticketNumber: key.ticketNumber }),
        deletedAt: null,
        ...visible(scope),
      },
    });
    if (!row) return null;
    if (lock) {
      const locked = await this.db.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "SupportTicket" WHERE id=${row.id} AND version=${row.version} AND "deletedAt" IS NULL FOR UPDATE`;
      if (!locked.length) throw new ConflictException();
    }
    return { ticket: domain(row), version: row.version };
  }
  async list(scope: TicketScope, q: TicketFilter) {
    const where: Where = {
      deletedAt: null,
      AND: [
        visible(scope),
        queue(q),
        {
          subscriberId: q.subscriberId,
          status: q.status,
          category: q.category,
          priority: q.priority,
          assignedTo:
            q.assignedTo ??
            (q.isUnassigned === undefined
              ? undefined
              : q.isUnassigned
                ? null
                : { not: null }),
          createdAt: { gte: q.from, lte: q.to },
        },
      ],
    };
    const orderBy: Prisma.SupportTicketOrderByWithRelationInput[] =
      q.queue || scope.kind === 'agent'
        ? [{ priority: 'desc' }, { createdAt: 'asc' }]
        : [{ [q.orderBy ?? 'createdAt']: q.orderDir ?? 'desc' }];
    const rows = await this.db.supportTicket.findMany({
      where,
      take: q.limit ?? 20,
      skip: q.offset ?? 0,
      orderBy: [...orderBy, { id: 'asc' }],
    });
    return {
      tickets: rows.map(domain),
      total: await this.db.supportTicket.count({ where }),
    };
  }
  async workload(assignedTo: string) {
    const where = {
      assignedTo,
      deletedAt: null,
      subscriberId: { not: assignedTo },
    };
    const open = await this.db.supportTicket.count({
      where: { ...where, status: 'open' },
    });
    const inProgress = await this.db.supportTicket.count({
      where: { ...where, status: 'in_progress' },
    });
    return { assignedTo, open, inProgress, total: open + inProgress };
  }
  async statistics({ from, to }: TicketPeriod): Promise<TicketStats> {
    const where: Where = { deletedAt: null, createdAt: { gte: from, lte: to } };
    const groups = await this.db.supportTicket.groupBy({
      by: ['status', 'priority', 'category'],
      where,
      _count: { _all: true },
    });
    const status = { open: 0, in_progress: 0, resolved: 0, closed: 0 },
      byCategory = { technical: 0, billing: 0, general: 0, complaint: 0 },
      byPriority = { low: 0, normal: 0, high: 0, urgent: 0 };
    for (const group of groups) {
      status[group.status] += group._count._all;
      byCategory[group.category] += group._count._all;
      byPriority[group.priority] += group._count._all;
    }
    const unassignedCount = await this.db.supportTicket.count({
      where: { ...where, ...active, assignedTo: null },
    });
    const overdueCount = await this.db.supportTicket.count({
      where: { AND: [where, overdue()] },
    });
    const [result] = await this.db.$queryRaw<
      { hours: number | null }[]
    >`SELECT AVG(EXTRACT(EPOCH FROM ("resolvedAt"-"createdAt"))/3600)::float8 AS hours
 FROM "SupportTicket" WHERE "deletedAt" IS NULL AND "resolvedAt" IS NOT NULL
 ${from ? Prisma.sql`AND "createdAt">=${from}` : Prisma.empty}
 ${to ? Prisma.sql`AND "createdAt"<=${to}` : Prisma.empty}`;
    return {
      totalOpen: status.open,
      totalInProgress: status.in_progress,
      totalResolved: status.resolved,
      totalClosed: status.closed,
      byCategory,
      byPriority,
      unassignedCount,
      overdueCount,
      averageResolutionTimeHours: result.hours,
    };
  }
  async create(t: SupportTicket) {
    const row = await this.db.supportTicket.create({
      data: {
        id: t.id,
        ticketNumber: t.ticketNumber,
        subscriberId: t.subscriberId,
        category: t.category.getValue(),
        ...fields(t),
      },
    });
    return { ticket: domain(row), version: row.version };
  }
  async save(previous: TicketSnapshot, t: SupportTicket) {
    const row = await this.db.supportTicket.update({
      where: { id: t.id, version: previous.version, deletedAt: null },
      data: { ...fields(t), version: { increment: 1 } },
    });
    return { ticket: domain(row), version: row.version };
  }
  async record(
    actorId: string,
    action: TicketAction,
    { ticket: t, version }: TicketSnapshot,
    previous?: SupportTicket,
    documentId?: string,
    lifecycle?: { from: string; to: string; correlationId: string },
  ) {
    await this.db.supportTicketHistory.create({
      data: {
        actorId,
        ticketId: t.id,
        action,
        version,
        previousStatus: previous?.status.getValue(),
        status: t.status.getValue(),
        previousAgentId: previous?.assignedTo,
        assignedTo: t.assignedTo,
        previousPriority: previous?.priority.getValue(),
        priority: t.priority.getValue(),
        documentId,
        ...(action === 'edit'
          ? {
              previousSubject: previous?.subject,
              previousDescription: previous?.description,
            }
          : {}),
      },
    });
    // Support is outside the SLA RequestType enum. Keep complaint text out of shared logs.
    await this.db.auditLog.create({
      data: {
        userId: actorId,
        action: 'support_ticket.' + action,
        entityId: t.id,
        details: {
          version,
          status: t.status.getValue(),
          documentId,
          ...lifecycle,
        },
      },
    });
  }
  private fileScope(supportTicketId: string): Prisma.DocumentWhereInput {
    return {
      supportTicketId,
      deletedAt: null,
      consultationId: null,
      legalOpinionId: null,
      litigationCaseId: null,
      serviceRequestId: null,
    };
  }
  files(id: string, audiences: TicketAudience[], fileId?: string) {
    return this.db.document.findMany({
      where: {
        ...this.fileScope(id),
        id: fileId,
        ticketAudience: { in: audiences },
      },
      orderBy: { uploadedAt: 'desc' },
    });
  }
  async saveFile(
    supportTicketId: string,
    ticketAudience: TicketAudience,
    file: TicketFile,
  ) {
    const {
      id,
      fileName,
      fileUrl,
      fileType,
      fileSize,
      uploadedAt,
      uploadedBy,
      description,
    } = file;
    await this.db.document.create({
      data: {
        ...requirePrivate(file),
        id,
        supportTicketId,
        ticketAudience,
        fileName,
        fileUrl,
        fileType,
        fileSize,
        uploadedAt,
        uploadedBy,
        description,
      },
    });
  }
  async changeFile(
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
  ) {
    const { count } = await this.db.document.updateMany({
      where: {
        ...this.fileScope(id),
        id: fileId,
        supportTicket: { deletedAt: null },
        deletedAt: action === 'restore' ? { not: null } : null,
        ticketAudience: { not: null },
      },
      data:
        action === 'verify'
          ? { isVerified: true }
          : { deletedAt: action === 'restore' ? null : new Date() },
    });
    if (count && action !== 'verify')
      await this.db.documentDownloadGrant.deleteMany({
        where: { documentId: fileId },
      });
    return count === 1;
  }
}
