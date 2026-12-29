import {
  majorChecked,
  compatibilityAmount,
  roundRatio,
} from '../../../core/domain/payments/amount';
import { saveDocument, changeAttachment } from '../document/document-history';
import type { ChangeContext } from '../../../core/domain/document/ports/document.repository';
import { eligibleProfessional } from '../shared/eligible-professional';
import { LegalOpinionRequest } from '../../../core/domain/legal-opinion/entities/legal-opinion-request.entity';
import { OpinionRequestId } from '../../../core/domain/legal-opinion/value-objects/opinion-requestid.vo';
import { OpinionNumber } from '../../../core/domain/legal-opinion/value-objects/opinion-number.vo';
import { UserId } from '../../../core/domain/consultation/value-objects/consultation-request-domain';
import { OpinionSubject } from '../../../core/domain/legal-opinion/value-objects/opinion-subject.vo';
import { LegalQuestion } from '../../../core/domain/legal-opinion/value-objects/legal-question.vo';
import { BackgroundContext } from '../../../core/domain/legal-opinion/value-objects/background-context.vo';
import { RelevantFacts } from '../../../core/domain/legal-opinion/value-objects/relevant-facts.vo';
import { SpecificIssues } from '../../../core/domain/legal-opinion/value-objects/specific-issues.vo';
import { Jurisdiction } from '../../../core/domain/legal-opinion/value-objects/jurisdiction.vo';
import { OpinionStatusVO } from '../../../core/domain/legal-opinion/value-objects/opinion-status.vo';
import { OpinionStatus } from '../../../core/domain/legal-opinion/value-objects/opinion-status.vo';
import { OpinionTypeVO } from '../../../core/domain/legal-opinion/value-objects/opinion-type.vo';
import { OpinionPriorityVO } from '../../../core/domain/legal-opinion/value-objects/opinion-priority.vo';
import { OpinionPriority } from '../../../core/domain/legal-opinion/value-objects/opinion-priority.vo';
import { DeliveryFormatVO } from '../../../core/domain/legal-opinion/value-objects/delivery-format.vo';
import { Money } from '../../../core/domain/legal-opinion/value-objects/money.vo';
import { ConfidentialityLevel } from '../../../core/domain/legal-opinion/value-objects/confidentiality-level.vo';
import { OpinionType } from '../../../core/domain/legal-opinion/value-objects/opinion-type.vo';
import { DeliveryFormat } from '../../../core/domain/legal-opinion/value-objects/delivery-format.vo';
import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  type OpinionWorkflow,
  type RequestStatus,
  type LegalOpinionRequest as OpinionRow,
  type Currency,
} from '@prisma/client';
import type {
  OpinionTransaction,
  OpinionQuery,
  OpinionScope,
  OpinionFile,
  Audience,
} from '../../../core/domain/legal-opinion/port/legal-opinion.uow';
const sharedStatus: Record<OpinionWorkflow, RequestStatus> = {
  draft: 'pending',
  submitted: 'pending',
  under_review: 'pending',
  assigned: 'assigned',
  research_phase: 'in_progress',
  drafting: 'in_progress',
  internal_review: 'in_progress',
  revision_requested: 'in_progress',
  revising: 'in_progress',
  completed: 'completed',
  cancelled: 'cancelled',
  rejected: 'cancelled',
};
type Where = Prisma.LegalOpinionRequestWhereInput;
function scoped(scope: OpinionScope): Where {
  const where: Where = { deletedAt: null };
  if (scope.kind === 'client') where.subscriberId = scope.userId;
  if (scope.kind === 'professional') where.assignedProviderId = scope.userId;
  if (scope.kind === 'participant')
    where.OR = [
      { subscriberId: scope.userId },
      { assignedProviderId: scope.userId },
    ];
  return where;
}
function filters(q: OpinionQuery): Where {
  const AND: Where[] = [];
  if (q.clientId) AND.push({ subscriberId: q.clientId });
  if (q.assignedLawyerId) AND.push({ assignedProviderId: q.assignedLawyerId });
  if (q.status) {
    const states = Array.isArray(q.status) ? q.status : [q.status];
    AND.push({
      OR: states.map((state) => ({
        workflowStatus:
          state === 'reconciliation_required'
            ? null
            : (state as OpinionWorkflow),
      })),
    });
  }
  for (const field of ['opinionType', 'priority'] as const) {
    const input = q[field];
    if (input)
      AND.push({
        OR: (Array.isArray(input) ? input : [input]).map((value) => ({
          caseDetails: { path: [field], equals: value },
        })),
      });
  }
  if (q.searchTerm)
    AND.push({
      OR: ['subject', 'description', 'requestNumber'].map((field) => ({
        [field]: { contains: q.searchTerm, mode: 'insensitive' },
      })),
    });
  if (q.isPaid !== undefined)
    AND.push({ paymentStatus: q.isPaid ? 'paid' : { not: 'paid' } });
  if (q.isOverdue !== undefined)
    AND.push(q.isOverdue ? overdue() : { NOT: overdue() });
  return { deletedAt: null, AND };
}
function overdue(): Where {
  return {
    workflowStatus: { notIn: ['completed', 'cancelled', 'rejected', 'draft'] },
    slaDeadline: { lt: new Date() },
  };
}
export class OpinionRepository implements OpinionTransaction {
  constructor(private readonly db: Prisma.TransactionClient) {}
  eligible(id: string, accepting: boolean, roles?: string[]) {
    return eligibleProfessional(this.db, id, accepting, roles);
  }
  async find(id: string, scope: OpinionScope, lock: boolean) {
    const row = await this.db.legalOpinionRequest.findFirst({
      where: { ...scoped(scope), id },
    });
    if (!row) return null;
    if (lock)
      await this.db
        .$queryRaw`SELECT id FROM "LegalOpinionRequest" WHERE id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
    if (
      scope.kind === 'professional' ||
      (scope.kind === 'participant' && row.subscriberId !== scope.userId)
    ) {
      if (!(await this.eligible(scope.userId, false, scope.roles))) return null;
    }
    return this.toDomain(row);
  }
  async list(scope: OpinionScope, q: OpinionQuery) {
    if (
      scope.kind === 'professional' &&
      !(await this.eligible(scope.userId, false, scope.roles))
    )
      throw new NotFoundException();
    const where = { AND: [scoped(scope), filters(q)] };
    const page = q.page ?? 1,
      limit = q.limit ?? 10,
      sort = q.sortBy ?? 'createdAt';
    const rows = await this.db.legalOpinionRequest.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [
        {
          [sort === 'status' ? 'workflowStatus' : sort]: q.sortOrder ?? 'desc',
        },
        { id: 'asc' },
      ],
    });
    const total = await this.db.legalOpinionRequest.count({ where }),
      totalPages = Math.ceil(total / limit);
    return {
      data: rows.map((row) => this.toDomain(row)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }
  async statistics(q: OpinionQuery) {
    const where = filters(q);

    const overdueCount = await this.db.legalOpinionRequest.count({
      where: { AND: [where, overdue()] },
    });
    const byStatus: Record<string, number> = Object.create(null),
      byType: Record<string, number> = Object.create(null),
      byPriority: Record<string, number> = Object.create(null);
    let hours = 0,
      completed = 0,
      paidCount = 0;
    const revenue = new Map<string, bigint>();
    let unmatched = 0;
    let cursor: string | undefined;
    let total = 0;
    // Bound memory while grouping the two JSON dimensions.
    for (;;) {
      const rows = await this.db.legalOpinionRequest.findMany({
        where,
        select: {
          id: true,
          workflowStatus: true,
          caseDetails: true,
          submittedAt: true,
          completedAt: true,
          paymentStatus: true,
          settlement: {
            select: {
              subscriberId: true,
              amount: true,
              currency: true,
              reversedAt: true,
              verifiedAt: true,
            },
          },
          subscriberId: true,
          quoteCurrency: true,
          quoteAmountMinor: true,
        },
        take: 200,
        orderBy: { id: 'asc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      total += rows.length;
      for (const row of rows) {
        const data = row.caseDetails as Prisma.JsonObject | null;
        for (const [group, value] of [
          [byStatus, row.workflowStatus ?? 'reconciliation_required'],
          [
            byType,
            typeof data?.opinionType === 'string'
              ? data.opinionType
              : 'unknown',
          ],
          [
            byPriority,
            typeof data?.priority === 'string' ? data.priority : 'unknown',
          ],
        ] as const)
          group[value] = (group[value] ?? 0) + 1;
        if (row.completedAt) {
          completed++;
          hours +=
            (row.completedAt.getTime() - row.submittedAt.getTime()) / 3600000;
        }
        if (row.paymentStatus === 'paid') {
          paidCount++;
          const s = row.settlement;
          if (
            !s ||
            s.reversedAt ||
            s.verifiedAt > new Date() ||
            s.currency !== row.quoteCurrency ||
            s.subscriberId !== row.subscriberId ||
            !row.quoteAmountMinor ||
            !s.amount.mul(100).eq(String(row.quoteAmountMinor))
          )
            unmatched++;
          else
            revenue.set(
              s.currency,
              (revenue.get(s.currency) ?? 0n) + row.quoteAmountMinor,
            );
        }
      }
      if (rows.length < 200) break;
      cursor = rows[rows.length - 1].id;
    }
    const gross =
      revenue.size > 1 || unmatched ? null : ([...revenue.values()][0] ?? 0n);
    return {
      total,
      byStatus,
      byType,
      byPriority,
      overdueCount,
      paidCount,
      unpaidCount: total - paidCount,
      unmatched,
      revenueMinorByCurrency: Object.fromEntries(
        [...revenue].map(([c, n]) => [c, String(n)]),
      ),
      totalRevenue: gross === null ? null : compatibilityAmount(gross),
      averageRevenue:
        gross === null
          ? null
          : paidCount
            ? compatibilityAmount(roundRatio(gross, BigInt(paidCount)))
            : 0,
      averageCompletionTime: completed ? hours / completed : 0,
    };
  }
  async save(opinion: LegalOpinionRequest, create: boolean) {
    const workflowStatus = opinion.status.getValue();
    if (workflowStatus === OpinionStatus.RECONCILIATION_REQUIRED)
      throw new ConflictException();
    const id = opinion.id.getValue();
    const data = {
      assignedProviderId: opinion.assignedLawyerId?.getValue() ?? null,
      workflowStatus,
      status: sharedStatus[workflowStatus],
      subject: opinion.subject.getValue(),
      description: opinion.legalQuestion.getValue(),
      quoteAmount: opinion.estimatedCost?.getAmount(),
      quoteCurrency: opinion.estimatedCost?.getCurrency() as
        | Currency
        | undefined,
      paymentStatus: opinion.isPaid ? ('paid' as const) : undefined,
      paymentReference: opinion.paymentReference,
      slaDeadline: opinion.expectedCompletionDate,
      submittedAt: opinion.submittedAt,
      completedAt: opinion.completedAt,
      deliveredAt: opinion.actualDeliveryDate,
      caseDetails: this.details(opinion),
    };
    if (create)
      await this.db.legalOpinionRequest.create({
        data: {
          ...data,
          id,
          requestNumber: opinion.opinionNumber.getValue(),
          subscriberId: opinion.clientId.getValue(),
        },
      });
    else
      await this.db.legalOpinionRequest.update({
        where: { id, deletedAt: null },
        data,
      });
  }
  async remove(id: string) {
    await this.db.legalOpinionRequest.update({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }
  async settlementMatches(opinion: LegalOpinionRequest, reference: string) {
    const estimate = opinion.estimatedCost;
    if (!reference?.trim() || !estimate) return false;
    const rows = await this.db.$queryRaw<{ reference: string }[]>`
 SELECT reference FROM "OpinionSettlement" WHERE "opinionId"=${opinion.id.getValue()} AND reference=${reference}
 AND "subscriberId"=${opinion.clientId.getValue()} AND "currency"::text=${estimate.getCurrency()} AND amount=${new Prisma.Decimal(estimate.getAmount())}
 AND "reversedAt" IS NULL AND "verifiedAt"<=CURRENT_TIMESTAMP FOR SHARE`;
    return rows.length === 1;
  }
  async history(
    legalOpinionId: string,
    changedBy: string,
    fromStatus: string | undefined,
    toStatus: string,
    reason?: string,
  ) {
    await this.db.requestStatusHistory.create({
      data: { legalOpinionId, changedBy, fromStatus, toStatus, reason },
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
        action: 'opinion.' + action,
        entityType: 'legal_opinion',
        entityId,
        details,
      },
    });
  }
  private fileScope(legalOpinionId: string): Prisma.DocumentWhereInput {
    return {
      legalOpinionId,
      consultationId: null,
      litigationCaseId: null,
      serviceRequestId: null,
      supportTicketId: null,
      deletedAt: null,
    };
  }
  async files(id: string, audiences: Audience[], fileId?: string) {
    return this.db.document.findMany({
      where: {
        ...this.fileScope(id),
        id: fileId,
        opinionAudience: { in: audiences },
      },
      orderBy: { uploadedAt: 'desc' },
    });
  }
  async saveFile(
    legalOpinionId: string,
    opinionAudience: Audience,
    file: OpinionFile,
  ) {
    await saveDocument(this.db, file, { legalOpinionId, opinionAudience });
  }
  async changeFile(
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
    ctx: ChangeContext,
  ) {
    return changeAttachment(
      this.db,
      {
        ...this.fileScope(id),
        id: fileId,
        legalOpinion: { deletedAt: null },
        deletedAt: action === 'restore' ? { not: null } : null,
        opinionAudience: { not: null },
      },
      fileId,
      action,
      ctx,
    );
  }

  private details(opinion: LegalOpinionRequest) {
    return {
      requestedDeliveryDate: opinion.requestedDeliveryDate?.toISOString(),
      assignedAt: opinion.assignedAt?.toISOString(),
      researchStartedAt: opinion.researchStartedAt?.toISOString(),
      draftCompletedAt: opinion.draftCompletedAt?.toISOString(),
      draftVersion: opinion.draftVersion,
      finalVersion: opinion.finalVersion,
      opinionType: opinion.opinionType.getValue(),
      backgroundContext: opinion.backgroundContext.getValue(),
      relevantFacts: opinion.relevantFacts.getValue(),
      specificIssues: opinion.specificIssues?.getValue(),
      jurisdiction: {
        country: opinion.jurisdiction.getCountry(),
        region: opinion.jurisdiction.getRegion(),
        city: opinion.jurisdiction.getCity(),
        legalSystem: opinion.jurisdiction.getLegalSystem(),
      },
      priority: opinion.priority.getValue(),
      deliveryFormat: opinion.deliveryFormat.getValue(),
      confidentialityLevel: opinion.confidentialityLevel.getValue(),
      includeExecutiveSummary: opinion.includeExecutiveSummary,
      includeCitations: opinion.includeCitations,
      includeRecommendations: opinion.includeRecommendations,
    };
  }
  private toDomain(data: OpinionRow): LegalOpinionRequest {
    // Extract from JSON caseDetails
    const caseDetails = (data.caseDetails ?? {}) as Partial<
      ReturnType<OpinionRepository['details']>
    >;
    const date = (value?: string) => (value ? new Date(value) : undefined);

    // Build jurisdiction
    const jurisdiction = Jurisdiction.create({
      country: caseDetails.jurisdiction?.country || 'Saudi Arabia',
      region: caseDetails.jurisdiction?.region,
      city: caseDetails.jurisdiction?.city,
      legalSystem: caseDetails.jurisdiction?.legalSystem,
    });

    // Build money value objects
    if (
      data.quoteAmount != null &&
      (!data.quoteCurrency || data.quoteAmountMinor === null)
    )
      throw new ConflictException('Quote requires reconciliation');
    const estimatedCost =
      data.quoteAmount && data.quoteCurrency
        ? Money.create(majorChecked(data.quoteAmountMinor), data.quoteCurrency)
        : undefined;

    const finalCost =
      data.paymentStatus === 'paid' && data.quoteAmount && data.quoteCurrency
        ? Money.create(majorChecked(data.quoteAmountMinor), data.quoteCurrency)
        : undefined;

    return LegalOpinionRequest.reconstitute({
      id: OpinionRequestId.create(data.id),
      opinionNumber: OpinionNumber.create(data.requestNumber),
      clientId: UserId.create(data.subscriberId),
      assignedLawyerId: data.assignedProviderId
        ? UserId.create(data.assignedProviderId)
        : undefined,
      reviewedBy: undefined,

      // Opinion Details
      opinionType: OpinionTypeVO.create(
        caseDetails.opinionType || OpinionType.LEGAL_ANALYSIS,
      ),
      subject: OpinionSubject.create(data.subject),
      legalQuestion: LegalQuestion.create(data.description),
      backgroundContext: BackgroundContext.create(
        caseDetails.backgroundContext || data.description,
      ),
      relevantFacts: RelevantFacts.create(
        caseDetails.relevantFacts || 'See case details',
      ),
      specificIssues: caseDetails.specificIssues
        ? SpecificIssues.create(caseDetails.specificIssues)
        : undefined,
      jurisdiction,

      // Priority & Deadlines
      priority: OpinionPriorityVO.create(
        caseDetails.priority || OpinionPriority.STANDARD,
      ),
      requestedDeliveryDate: date(caseDetails.requestedDeliveryDate),
      actualDeliveryDate: data.deliveredAt ?? undefined,

      // Status & Workflow
      status: OpinionStatusVO.create(
        data.workflowStatus ?? OpinionStatus.RECONCILIATION_REQUIRED,
      ),
      draftVersion: caseDetails.draftVersion ?? 0,
      finalVersion: caseDetails.finalVersion,

      // Deliverables
      deliveryFormat: DeliveryFormatVO.create(
        caseDetails.deliveryFormat || DeliveryFormat.PDF,
      ),
      includeExecutiveSummary: caseDetails.includeExecutiveSummary ?? true,
      includeCitations: caseDetails.includeCitations ?? true,
      includeRecommendations: caseDetails.includeRecommendations ?? true,

      // Pricing
      estimatedCost,
      finalCost,
      isPaid: data.paymentStatus === 'paid',
      paymentReference: data.paymentReference ?? undefined,

      // Timestamps
      submittedAt:
        data.workflowStatus === 'draft' ? undefined : data.submittedAt,
      assignedAt: date(caseDetails.assignedAt),
      researchStartedAt: date(caseDetails.researchStartedAt),
      draftCompletedAt: date(caseDetails.draftCompletedAt),
      completedAt: data.completedAt ?? undefined,
      expectedCompletionDate: data.slaDeadline ?? undefined,

      // Metadata
      confidentialityLevel: ConfidentialityLevel.create(
        caseDetails.confidentialityLevel || 'standard',
      ),
      isUrgent: caseDetails.priority === OpinionPriority.URGENT,
      requiresCollaboration: false,

      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      deletedAt: data.deletedAt ?? undefined,
    });
  }
}
