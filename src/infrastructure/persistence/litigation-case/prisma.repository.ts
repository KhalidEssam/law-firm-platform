import { requirePrivate } from '../../../core/application/document/private-file';
import { CaseStatusEnum } from '../../../core/domain/litigation-case/value-objects/litigation-case.vo';
import { NotFoundException } from '@nestjs/common';
import {
  Prisma,
  type RequestStatus,
  type LitigationCase,
  type LitigationAudience,
} from '@prisma/client';
import type {
  LitigationTransaction,
  LitigationScope,
  NewCase,
  CaseFile,
} from '../../../core/domain/litigation-case/ports/litigation.uow';
import type { LitigationQuery } from '../../../core/domain/litigation-case/port/litigation-case.repository';
import {
  caseStatus,
  paymentState,
} from '../../../core/domain/litigation-case/entities/litigation-case.entity';
import { eligibleProfessional } from '../shared/eligible-professional';

function scoped(scope: LitigationScope): Prisma.LitigationCaseWhereInput {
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
function filters(q: LitigationQuery): Prisma.LitigationCaseWhereInput {
  const statuses: RequestStatus[] = [];
  for (const s of q.status
    ? Array.isArray(q.status)
      ? q.status
      : [q.status]
    : []) {
    if (s === CaseStatusEnum.PENDING) statuses.push('pending', 'assigned');
    else statuses.push(s === CaseStatusEnum.ACTIVE ? 'in_progress' : s);
  }
  const text: Prisma.StringFilter = {
    contains: q.searchTerm,
    mode: 'insensitive',
  };
  const dateRange = (start?: string, end?: string) =>
    start || end
      ? {
          gte: start ? new Date(start) : undefined,
          lte: end ? new Date(end) : undefined,
        }
      : undefined;
  return {
    deletedAt: null,
    subscriberId: q.subscriberId,
    assignedProviderId: q.assignedProviderId,
    caseType: q.caseType,
    status: q.status ? { in: statuses } : undefined,
    ...(q.paymentStatus === 'reconciliation_required'
      ? {
          OR: [
            { paymentStatus: null },
            { paymentStatus: 'partially_refunded' },
          ],
        }
      : { paymentStatus: q.paymentStatus }),
    submittedAt: dateRange(q.submittedFrom, q.submittedTo),
    closedAt: dateRange(q.closedFrom, q.closedTo),
    AND: q.searchTerm
      ? [{ OR: [{ title: text }, { caseNumber: text }] }]
      : undefined,
  };
}
const json = (value: Prisma.JsonValue) =>
  value === null ? Prisma.DbNull : value;
export class LitigationRepository implements LitigationTransaction {
  constructor(private readonly db: Prisma.TransactionClient) {}
  eligible(id: string, accepting: boolean, roles?: string[]) {
    return eligibleProfessional(this.db, id, accepting, roles);
  }
  async find(id: string, scope: LitigationScope, lock: boolean) {
    const row = await this.db.litigationCase.findFirst({
      where: { id, ...scoped(scope) },
    });
    if (!row) return null;
    if (lock)
      await this.db
        .$queryRaw`SELECT id FROM "LitigationCase" WHERE id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
    if (
      scope.kind === 'professional' ||
      (scope.kind === 'participant' && row.subscriberId !== scope.userId)
    ) {
      if (!(await this.eligible(scope.userId, false, scope.roles))) return null;
    }
    return row;
  }
  async list(scope: LitigationScope, q: LitigationQuery) {
    if (
      scope.kind === 'professional' &&
      !(await this.eligible(scope.userId, false, scope.roles))
    )
      throw new NotFoundException();
    const where = { AND: [scoped(scope), filters(q)] };
    const {
      page = 1,
      limit = 10,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = q;
    const data = await this.db.litigationCase.findMany({
      where,
      select: {
        id: true,
        subscriberId: true,
        assignedProviderId: true,
        caseNumber: true,
        title: true,
        caseType: true,
        createdAt: true,
        submittedAt: true,
        status: true,
        paymentStatus: true,
      },
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
    });
    const total = await this.db.litigationCase.count({ where });
    const totalPages = Math.ceil(total / limit);
    return {
      data,
      pagination: {
        total,
        totalPages,
        page,
        limit,
        hasPrevious: page > 1,
        hasNext: page < totalPages,
      },
    };
  }
  async statistics(q: LitigationQuery) {
    const where = filters(q);
    const rows = await this.db.litigationCase.groupBy({
      where,
      by: ['status', 'caseType', 'paymentStatus'],
      _count: true,
    });
    const byStatus: Record<string, number> = {},
      byPaymentStatus: Record<string, number> = {},
      byType: Record<string, number> = {};
    let total = 0;
    for (const r of rows) {
      const status = caseStatus(r.status),
        payment = paymentState(r.paymentStatus);
      byStatus[status] = (byStatus[status] ?? 0) + r._count;
      byPaymentStatus[payment] = (byPaymentStatus[payment] ?? 0) + r._count;
      byType[r.caseType] = (byType[r.caseType] ?? 0) + r._count;
      total += r._count;
    }
    const paid = await this.db.litigationSettlement.groupBy({
      by: ['currency'],
      where: {
        case: { AND: [where, { paymentStatus: 'paid' }] },
        reversedAt: null,
        refundedAt: null,
        verifiedAt: { lte: new Date() },
      },
      _sum: { amount: true },
      _count: true,
    });
    const revenueByCurrency = Object.fromEntries(
      paid.map((r) => [r.currency, r._sum.amount?.toNumber() ?? 0]),
    );
    const totalRevenue =
      paid.length > 1
        ? null
        : paid[0]
          ? revenueByCurrency[paid[0].currency]
          : 0;
    return {
      total,
      byStatus,
      byPaymentStatus,
      byType,
      activeCount: byStatus.active ?? 0,
      closedCount: byStatus.closed ?? 0,
      revenueByCurrency,
      totalRevenue,
      averageRevenue:
        totalRevenue === null ? null : totalRevenue / (paid[0]?._count ?? 1),
    };
  }
  async settlement(id: string) {
    await this.db
      .$queryRaw`SELECT "caseId" FROM "LitigationSettlement" WHERE "caseId"=${id} FOR SHARE`;
    return this.db.litigationSettlement.findUnique({ where: { caseId: id } });
  }
  create(input: NewCase) {
    return this.db.litigationCase.create({
      data: { ...input, caseDetails: json(input.caseDetails) },
    });
  }
  save(c: LitigationCase) {
    const {
      title,
      description,
      courtName,
      assignedProviderId,
      status,
      quoteVersion,
      quoteIssuerId,
      quoteIssuedAt,
      quoteAmount,
      quoteCurrency,
      quoteValidUntil,
      acceptedQuoteVersion,
      quoteAcceptedAt,
      quoteAcceptedBy,
      quoteInvalidatedAt,
      quoteInvalidationReason,
      paymentStatus,
      paymentReference,
      refundReference,
      closedAt,
      deletedAt,
    } = c;
    return this.db.litigationCase.update({
      where: { id: c.id, deletedAt: null, updatedAt: c.updatedAt },
      data: {
        title,
        description,
        courtName,
        caseDetails: json(c.caseDetails),
        assignedProviderId,
        status,
        quoteVersion,
        quoteIssuerId,
        quoteIssuedAt,
        quoteAmount,
        quoteCurrency,
        quoteValidUntil,
        quoteDetails: json(c.quoteDetails),
        acceptedQuoteVersion,
        quoteAcceptedAt,
        quoteAcceptedBy,
        quoteInvalidatedAt,
        quoteInvalidationReason,
        paymentStatus,
        paymentReference,
        refundReference,
        closedAt,
        deletedAt,
      },
    });
  }
  async history(
    litigationCaseId: string,
    changedBy: string,
    fromStatus: string | undefined,
    toStatus: string,
    reason?: string,
  ) {
    await this.db.requestStatusHistory.create({
      data: { litigationCaseId, changedBy, fromStatus, toStatus, reason },
    });
  }
  async audit(
    entityId: string,
    userId: string,
    action: string,
    details?: Record<string, string | null>,
  ) {
    await this.db.auditLog.create({
      data: {
        userId,
        action: 'litigation.' + action,
        entityType: 'litigation',
        entityId,
        details,
      },
    });
  }
  private fileScope(litigationCaseId: string): Prisma.DocumentWhereInput {
    return {
      litigationCaseId,
      consultationId: null,
      legalOpinionId: null,
      serviceRequestId: null,
      supportTicketId: null,
      deletedAt: null,
    };
  }
  async files(id: string, audiences: LitigationAudience[], fileId?: string) {
    return this.db.document.findMany({
      where: {
        ...this.fileScope(id),
        id: fileId,
        litigationAudience: { in: audiences },
      },
      orderBy: { uploadedAt: 'desc' },
    });
  }
  async saveFile(
    litigationCaseId: string,
    litigationAudience: LitigationAudience,
    file: CaseFile,
  ) {
    const {
      id,
      uploadedBy,
      fileName,
      fileType,
      fileSize,
      fileUrl,
      description,
      uploadedAt,
    } = file;
    await this.db.document.create({
      data: {
        ...requirePrivate(file),
        id,
        litigationCaseId,
        litigationAudience,
        uploadedBy,
        fileName,
        fileType,
        fileSize,
        fileUrl,
        description,
        uploadedAt,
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
        litigationCase: { deletedAt: null },
        deletedAt: action === 'restore' ? { not: null } : null,
        litigationAudience: { not: null },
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
