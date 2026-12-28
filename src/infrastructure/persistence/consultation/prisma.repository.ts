import { recordLifecycle } from '../document/document-history';
import { ConflictException } from '@nestjs/common';
// ============================================
// CONSULTATION REQUEST PRISMA REPOSITORY
// ============================================

import type {
  ConsultationScope,
  ConsultationTransaction,
  ConsultationRequestFilters as ConsultationFilters,
  PaginatedResult,
  PaginationParams as DomainPagination,
} from '../../../core/domain/consultation/ports/consultation-request.repository';
import type { RequestStatusHistory } from '../../../core/domain/consultation/entities/consultation-request-entities';

// Prisma 7 imports from generated path
import {
  Prisma,
  RequestStatus as PrismaRequestStatus,
  Priority as PrismaPriority,
  SLAStatus as PrismaSLAStatus,
  type ConsultationRequest as ConsultationRow,
  type Document as DocumentRow,
  type RequestRating as RatingRow,
  type RequestMessage as MessageRow,
  MessageType as PrismaMessageType,
} from '@prisma/client';
// Domain imports
import {
  ConsultationRequest,
  ConsultationId,
  UserId,
  RequestNumber,
  ConsultationTypeVO,
  // ConsultationType - unused
  ConsultationStatusVO,
  mapPrismaStatusToConsultationStatus,
  mapConsultationStatusToPrisma,
  Urgency,
  SLAStatus,
  ConsultationCategory,
  Subject,
  Description,
} from '../../../core/domain/consultation/value-objects/consultation-request-domain';

import {
  Document,
  DocumentId,
  FileName,
  FileSize,
  RequestMessage,
  MessageId,
  MessageContent,
  MessageType,
  RequestRating,
  RatingId,
  RatingValue,
  RatingComment,
} from '../../../core/domain/consultation/entities/consultation-request-entities';

// ============================================
// ENUM MAPPERS
// ============================================

// Compatibility export for legal opinion queries.
export type PaginationParams = Partial<DomainPagination>;

class ConsultationStatusMapper {
  static toPrisma(status: ConsultationStatusVO): PrismaRequestStatus {
    return mapConsultationStatusToPrisma(
      status.getValue(),
    ) as PrismaRequestStatus;
  }
  static toDomain(status: PrismaRequestStatus): ConsultationStatusVO {
    return ConsultationStatusVO.create(
      mapPrismaStatusToConsultationStatus(status),
    );
  }
}

class UrgencyMapper {
  private static readonly toPrismaMap: Record<string, PrismaPriority> = {
    low: PrismaPriority.low,
    normal: PrismaPriority.normal,
    high: PrismaPriority.high,
    urgent: PrismaPriority.urgent,
  };

  private static readonly toDomainMap: Record<PrismaPriority, string> = {
    [PrismaPriority.low]: 'low',
    [PrismaPriority.normal]: 'normal',
    [PrismaPriority.high]: 'high',
    [PrismaPriority.urgent]: 'urgent',
  };

  static toPrisma(urgency: Urgency): PrismaPriority {
    return this.toPrismaMap[urgency.getValue()] || PrismaPriority.normal;
  }

  static toDomain(prismaPriority: PrismaPriority): Urgency {
    return Urgency.create(this.toDomainMap[prismaPriority]);
  }
}

class SLAStatusMapper {
  private static readonly toPrismaMap: Record<string, PrismaSLAStatus> = {
    on_time: PrismaSLAStatus.on_track,
    at_risk: PrismaSLAStatus.at_risk,
    breached: PrismaSLAStatus.breached,
  };

  private static readonly toDomainMap: Record<PrismaSLAStatus, string> = {
    [PrismaSLAStatus.on_track]: 'on_time',
    [PrismaSLAStatus.at_risk]: 'at_risk',
    [PrismaSLAStatus.breached]: 'breached',
  };

  static toPrisma(slaStatus: SLAStatus): PrismaSLAStatus {
    return this.toPrismaMap[slaStatus.getValue()];
  }

  static toDomain(prismaSLAStatus: PrismaSLAStatus): SLAStatus {
    return SLAStatus.create(this.toDomainMap[prismaSLAStatus]);
  }
}

class ConsultationTypeMapper {
  // consultationType in Prisma is a plain String field, not RequestType enum
  // So we just pass through the value directly

  static toPrisma(type: ConsultationTypeVO): string {
    return type.getValue();
  }

  static toDomain(prismaType: string): ConsultationTypeVO {
    return ConsultationTypeVO.create(prismaType);
  }
}

class MessageTypeMapper {
  static toPrisma(type: MessageType): PrismaMessageType {
    const map: Record<string, PrismaMessageType> = {
      text: PrismaMessageType.text,
      info_request: PrismaMessageType.info_request,
      document_request: PrismaMessageType.document_request,
      system: PrismaMessageType.system,
    };
    return map[type] || PrismaMessageType.text;
  }

  static toDomain(prismaType: PrismaMessageType): MessageType {
    return prismaType as MessageType;
  }
}

// ============================================
// INTERFACES
// ============================================

export class ConsultationRequestRepository implements ConsultationTransaction {
  constructor(private readonly prisma: Prisma.TransactionClient) {}
  async findScoped(id: string, scope: ConsultationScope, lock = false) {
    const where: Prisma.ConsultationRequestWhereInput = { id, deletedAt: null };
    if (scope.kind === 'subscriber') where.subscriberId = scope.userId;
    if (scope.kind === 'provider') where.assignedProviderId = scope.userId;
    if (scope.kind === 'participant')
      where.OR = [
        { subscriberId: scope.userId },
        { assignedProviderId: scope.userId },
      ];
    const found = await this.prisma.consultationRequest.findFirst({ where });
    if (!found) return null;
    // Serializable snapshot + row lock rejects concurrent reassignment or deletion.
    if (lock)
      await this.prisma
        .$queryRaw`SELECT id FROM "ConsultationRequest" WHERE id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
    if (
      scope.kind === 'provider' ||
      (scope.kind === 'participant' && found.subscriberId !== scope.userId)
    ) {
      if (!(await this.lockProvider(scope.userId, false))) return null;
    }
    return this.toDomain(found);
  }

  async lockProvider(userId: string, accepting: boolean) {
    // Assignment is to User.id, never ProviderProfile.id or ProviderUser.id.
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
 SELECT pu.id FROM "ProviderUser" pu JOIN "ProviderProfile" p ON p.id=pu."providerId"
 JOIN "User" u ON u.id=pu."userId"
 JOIN "UserRole" ur ON ur."userId"=u.id JOIN "Role" r ON r.id=ur."roleId"
 WHERE u.id=${userId} AND u."profileStatus"='active' AND u."deletedAt" IS NULL
 AND r.name='provider' AND r."deletedAt" IS NULL AND ur."deletedAt" IS NULL
 AND pu."isActive" AND pu."deletedAt" IS NULL AND (NOT ${accepting} OR pu."canAcceptRequests")
 AND p."isActive" AND p."verificationStatus"='approved' AND p."deletedAt" IS NULL
 ORDER BY pu.id LIMIT 1 FOR SHARE OF pu,p,u,ur,r`;
    return rows.length === 1;
  }

  async update(record: ConsultationRequest) {
    const updated = await this.prisma.consultationRequest.update({
      where: { id: record.id.getValue(), deletedAt: null },
      data: {
        status: ConsultationStatusMapper.toPrisma(record.status),
        assignedProviderId: record.assignedProviderId?.getValue(),
        assignedAt: record.assignedAt,
        respondedAt: record.respondedAt,
        completedAt: record.completedAt,
        slaStatus: record.slaStatus
          ? SLAStatusMapper.toPrisma(record.slaStatus)
          : undefined,
      },
    });
    return this.toDomain(updated);
  }

  async history(entry: RequestStatusHistory) {
    await this.prisma.requestStatusHistory.create({
      data: {
        id: entry.id.getValue(),
        consultationId: entry.consultationId.getValue(),
        fromStatus: entry.fromStatus?.getValue(),
        toStatus: entry.toStatus.getValue(),
        reason: entry.reason,
        changedBy: entry.changedBy?.getValue(),
        changedAt: entry.changedAt,
      },
    });
  }
  async audit(
    userId: string,
    action: string,
    id: string,
    details?: Record<string, string | null>,
  ) {
    await this.prisma.auditLog.create({
      data: {
        userId,
        action: 'consultation.' + action,
        entityId: id,
        entityType: 'consultation',
        details,
      },
    });
  }

  async changeDocument(
    consultationId: string,
    id: string,
    action: 'delete' | 'restore',
    actorId: string,
    correlationId: string,
  ) {
    const { count } = await this.prisma.document.updateMany({
      where: {
        id,
        consultationId,
        legalOpinionId: null,
        serviceRequestId: null,
        litigationCaseId: null,
        supportTicketId: null,
        consultation: { deletedAt: null },
        deletedAt: action === 'restore' ? { not: null } : null,
      },
      data: { deletedAt: action === 'restore' ? null : new Date() },
    });
    if (count)
      await recordLifecycle(
        this.prisma,
        [id],
        actorId,
        action === 'restore' ? 'DOCUMENT_RESTORED' : 'DOCUMENT_SOFT_DELETED',
        correlationId,
      );
    return count === 1;
  }
  files(consultationId: string, id?: string) {
    return this.prisma.document.findMany({
      where: {
        consultationId,
        id,
        deletedAt: null,
        legalOpinionId: null,
        litigationCaseId: null,
        serviceRequestId: null,
        supportTicketId: null,
        consultation: { deletedAt: null },
      },
      orderBy: { uploadedAt: 'desc' },
    });
  }
  async attachDocument(id: string, consultationId: string, userId: string) {
    if (!id?.trim() || !consultationId?.trim() || !userId?.trim()) return null;
    const { count } = await this.prisma.document.updateMany({
      where: {
        id,
        uploadedBy: userId,
        deletedAt: null,
        consultationId: null,
        legalOpinionId: null,
        serviceRequestId: null,
        litigationCaseId: null,
        supportTicketId: null,
      },
      data: { consultationId, reviewRequested: false },
    });
    if (!count) return null;
    await recordLifecycle(this.prisma, [id], userId, 'DOCUMENT_ATTACHED');
    const row = await this.prisma.document.findUniqueOrThrow({ where: { id } });
    return this.toDocumentDomain(row);
  }

  async activeIds() {
    const records = await this.prisma.consultationRequest.findMany({
      where: {
        deletedAt: null,
        status: {
          in: ['pending', 'assigned', 'in_progress', 'scheduled', 'closed'],
        },
        completedAt: null,
        slaDeadline: { not: null },
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return records.map((row) => row.id);
  }

  // ============================================
  // USE CASE 1: CREATE
  // ============================================

  async create(
    consultation: ConsultationRequest,
  ): Promise<ConsultationRequest> {
    const data: Prisma.ConsultationRequestCreateInput = {
      id: consultation.id.getValue(),
      requestNumber: consultation.requestNumber.getValue(),
      subscriber: {
        connect: { id: consultation.subscriberId?.getValue() || '' },
      },
      assignedProvider: consultation.assignedProviderId
        ? { connect: { id: consultation.assignedProviderId.getValue() } }
        : undefined,
      consultationType: ConsultationTypeMapper.toPrisma(
        consultation.consultationType,
      ),
      category: consultation.category?.getValue(),
      subject: consultation.subject.getValue(),
      description: consultation.description.getValue(),
      urgency: UrgencyMapper.toPrisma(consultation.urgency),
      status: ConsultationStatusMapper.toPrisma(consultation.status),
      submittedAt: consultation.submittedAt,
      assignedAt: consultation.assignedAt,
      respondedAt: consultation.respondedAt,
      completedAt: consultation.completedAt,
      slaDeadline: consultation.slaDeadline,
      slaStatus: consultation.slaStatus
        ? SLAStatusMapper.toPrisma(consultation.slaStatus)
        : undefined,
      createdAt: consultation.createdAt,
      updatedAt: consultation.updatedAt,
      deletedAt: consultation.deletedAt,
    };

    const created = await this.prisma.consultationRequest.create({ data });
    return this.toDomain(created);
  }

  // ============================================
  // USE CASE 2: GET BY ID
  // ============================================

  async findAll(
    filters?: ConsultationFilters,
    pagination?: PaginationParams,
  ): Promise<PaginatedResult<ConsultationRequest>> {
    const where = this.buildWhereClause(filters);
    const page = pagination?.page || 1;
    const limit = pagination?.limit || 10;
    const skip = (page - 1) * limit;

    const orderBy = this.buildOrderBy(pagination);

    const [data, total] = await Promise.all([
      this.prisma.consultationRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy,
      }),
      this.prisma.consultationRequest.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
      data: data.map((cr) => this.toDomain(cr)),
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

  // ============================================
  // USE CASE 4: ASSIGN TO PROVIDER
  // ============================================

  async createMessage(message: RequestMessage): Promise<RequestMessage> {
    const created = await this.prisma.requestMessage.create({
      data: {
        id: message.id.getValue(),
        consultationId: message.consultationId.getValue(), // Direct string
        senderId: message.senderId.getValue(), // Direct string assignment
        message: message.message.getValue(),
        messageType: MessageTypeMapper.toPrisma(message.messageType),
        isRead: message.isRead,
        sentAt: message.sentAt,
        deletedAt: message.deletedAt,
      },
    });

    return this.toMessageDomain(created);
  }

  // ============================================
  // USE CASE 11: ADD RATING
  // ============================================

  async createRating(rating: RequestRating): Promise<RequestRating> {
    const consultationId = rating.consultationId.getValue();
    if (
      await this.prisma.requestRating.findUnique({
        where: { consultationId },
        select: { id: true },
      })
    )
      throw new ConflictException('Already rated');
    const created = await this.prisma.requestRating.create({
      data: {
        id: rating.id.getValue(),
        consultationId,
        subscriberId: rating.subscriberId.getValue(),
        rating: rating.rating.getValue(),
        comment: rating.comment?.getValue(),
        createdAt: rating.createdAt,
      },
    });

    return this.toRatingDomain(created);
  }

  async getStatistics(filters?: ConsultationFilters): Promise<{
    total: number;
    byStatus: Record<string, number>;
    byUrgency: Record<string, number>;
    bySLAStatus: Record<string, number>;
    averageResponseTime: number;
    averageCompletionTime: number;
    slaBreachRate: number;
  }> {
    const where = this.buildWhereClause(filters);

    const total = await this.prisma.consultationRequest.count({ where });

    const statusGroups = await this.prisma.consultationRequest.groupBy({
      by: ['status'],
      where,
      _count: true,
    });

    const byStatus = statusGroups.reduce(
      (acc, group) => {
        const status = ConsultationStatusMapper.toDomain(
          group.status,
        ).getValue();
        acc[status] = (acc[status] ?? 0) + group._count;
        return acc;
      },
      {} as Record<string, number>,
    );

    const urgencyGroups = await this.prisma.consultationRequest.groupBy({
      by: ['urgency'],
      where,
      _count: true,
    });

    const byUrgency = urgencyGroups.reduce(
      (acc, group) => {
        acc[group.urgency] = group._count;
        return acc;
      },
      {} as Record<string, number>,
    );

    const slaGroups = await this.prisma.consultationRequest.groupBy({
      by: ['slaStatus'],
      where,
      _count: true,
    });

    const bySLAStatus = slaGroups.reduce(
      (acc, group) => {
        if (group.slaStatus) {
          acc[SLAStatusMapper.toDomain(group.slaStatus).getValue()] =
            group._count;
        }
        return acc;
      },
      {} as Record<string, number>,
    );

    const assignedRecords = await this.prisma.consultationRequest.findMany({
      where: {
        ...where,
        assignedAt: { not: null },
      },
      select: {
        submittedAt: true,
        assignedAt: true,
      },
    });

    const averageResponseTime =
      assignedRecords.length > 0
        ? assignedRecords.reduce((sum, record) => {
            const diff =
              record.assignedAt!.getTime() - record.submittedAt.getTime();
            return sum + diff / (1000 * 60 * 60);
          }, 0) / assignedRecords.length
        : 0;

    const completedRecords = await this.prisma.consultationRequest.findMany({
      where: {
        ...where,
        completedAt: { not: null },
      },
      select: {
        submittedAt: true,
        completedAt: true,
      },
    });

    const averageCompletionTime =
      completedRecords.length > 0
        ? completedRecords.reduce((sum, record) => {
            const diff =
              record.completedAt!.getTime() - record.submittedAt.getTime();
            return sum + diff / (1000 * 60 * 60);
          }, 0) / completedRecords.length
        : 0;

    const breachedCount = bySLAStatus[PrismaSLAStatus.breached] || 0;
    const slaBreachRate = total > 0 ? (breachedCount / total) * 100 : 0;

    return {
      total,
      byStatus,
      byUrgency,
      bySLAStatus,
      averageResponseTime: Math.round(averageResponseTime * 10) / 10,
      averageCompletionTime: Math.round(averageCompletionTime * 10) / 10,
      slaBreachRate: Math.round(slaBreachRate * 10) / 10,
    };
  }

  // ============================================
  // USE CASE 13: UPDATE SLA STATUSES (BATCH)
  // ============================================

  async updateSLAStatus(
    id: ConsultationId,
    slaStatus: SLAStatus,
  ): Promise<ConsultationRequest> {
    const updated = await this.prisma.consultationRequest.update({
      where: { id: id.getValue(), deletedAt: null },
      data: {
        slaStatus: SLAStatusMapper.toPrisma(slaStatus),
        updatedAt: new Date(),
      },
    });

    return this.toDomain(updated);
  }

  // ============================================
  // HELPER METHODS FOR LIST/FILTERS
  // ============================================

  private buildWhereClause(
    filters?: ConsultationFilters,
  ): Prisma.ConsultationRequestWhereInput {
    if (!filters) {
      return { deletedAt: null };
    }

    const where: Prisma.ConsultationRequestWhereInput = { deletedAt: null };

    if (filters.subscriberId) {
      where.subscriberId = filters.subscriberId;
    }

    if (filters.assignedProviderId) {
      where.assignedProviderId = filters.assignedProviderId;
    }

    if (filters.status) {
      const states = Array.isArray(filters.status)
        ? filters.status
        : [filters.status];
      where.status = {
        in: states.map((v) =>
          ConsultationStatusMapper.toPrisma(ConsultationStatusVO.create(v)),
        ),
      };
    }

    if (filters.consultationType) {
      where.consultationType = Array.isArray(filters.consultationType)
        ? { in: filters.consultationType }
        : filters.consultationType;
    }

    if (filters.urgency) {
      where.urgency = Array.isArray(filters.urgency)
        ? { in: filters.urgency as PrismaPriority[] }
        : (filters.urgency as PrismaPriority);
    }

    if (filters.slaStatus) {
      const states = Array.isArray(filters.slaStatus)
        ? filters.slaStatus
        : [filters.slaStatus];
      where.slaStatus = {
        in: states.map((v) =>
          v === 'on_time' ? 'on_track' : (v as PrismaSLAStatus),
        ),
      };
    }

    if (filters.submittedFrom || filters.submittedTo) {
      where.submittedAt = {};
      if (filters.submittedFrom) {
        where.submittedAt.gte = filters.submittedFrom;
      }
      if (filters.submittedTo) {
        where.submittedAt.lte = filters.submittedTo;
      }
    }

    if (filters.searchTerm) {
      where.OR = [
        {
          requestNumber: { contains: filters.searchTerm, mode: 'insensitive' },
        },
        { subject: { contains: filters.searchTerm, mode: 'insensitive' } },
        { description: { contains: filters.searchTerm, mode: 'insensitive' } },
      ];
    }

    return where;
  }

  private buildOrderBy(
    pagination?: PaginationParams,
  ): Prisma.ConsultationRequestOrderByWithRelationInput {
    if (!pagination?.sortBy) {
      return { createdAt: 'desc' };
    }

    const sortOrder = pagination.sortOrder || 'desc';
    return { [pagination.sortBy]: sortOrder };
  }

  private toDomain(data: ConsultationRow): ConsultationRequest {
    return ConsultationRequest.reconstitute({
      id: ConsultationId.create(data.id),
      requestNumber: RequestNumber.create(data.requestNumber),
      subscriberId: UserId.create(data.subscriberId),
      assignedProviderId: data.assignedProviderId
        ? UserId.create(data.assignedProviderId)
        : undefined,
      consultationType: ConsultationTypeMapper.toDomain(data.consultationType),
      category: data.category
        ? ConsultationCategory.create(data.category)
        : undefined,
      subject: Subject.create(data.subject),
      description: Description.create(data.description),
      urgency: UrgencyMapper.toDomain(data.urgency),
      status: ConsultationStatusMapper.toDomain(data.status),
      submittedAt: data.submittedAt,
      assignedAt: data.assignedAt ?? undefined,
      respondedAt: data.respondedAt ?? undefined,
      completedAt: data.completedAt ?? undefined,
      slaDeadline: data.slaDeadline ?? undefined,
      slaStatus: data.slaStatus
        ? SLAStatusMapper.toDomain(data.slaStatus)
        : undefined,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      deletedAt: data.deletedAt ?? undefined,
    });
  }

  private toDocumentDomain(data: DocumentRow): Document {
    if (!data.consultationId) throw new Error('Missing consultation parent');
    return Document.reconstitute({
      id: DocumentId.create(data.id),
      consultationId: ConsultationId.create(data.consultationId),
      uploadedBy: UserId.create(data.uploadedBy),
      fileName: FileName.create(data.fileName),

      fileType: data.fileType,
      fileSize: FileSize.create(data.fileSize),
      description: data.description ?? undefined,
      isVerified: data.isVerified,
      uploadedAt: data.uploadedAt,
      deletedAt: data.deletedAt ?? undefined,
    });
  }

  private toMessageDomain(data: MessageRow): RequestMessage {
    if (!data.consultationId) throw new Error('Missing consultation parent');
    return RequestMessage.reconstitute({
      id: MessageId.create(data.id),
      consultationId: ConsultationId.create(data.consultationId),
      senderId: UserId.create(data.senderId),
      message: MessageContent.create(data.message),
      messageType: MessageTypeMapper.toDomain(data.messageType),
      isRead: data.isRead,
      sentAt: data.sentAt,
      deletedAt: data.deletedAt ?? undefined,
    });
  }

  private toRatingDomain(data: RatingRow): RequestRating {
    if (!data.consultationId) throw new Error('Missing consultation parent');
    return RequestRating.reconstitute({
      id: RatingId.create(data.id),
      consultationId: ConsultationId.create(data.consultationId),
      subscriberId: UserId.create(data.subscriberId),
      rating: RatingValue.create(data.rating),
      comment: data.comment ? RatingComment.create(data.comment) : undefined,
      createdAt: data.createdAt,
    });
  }
}
