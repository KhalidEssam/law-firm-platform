import { Role, Permission } from '../../../authorization/catalog';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../../prisma/prisma.service';
import { eligibleProfessional } from '../shared/eligible-professional';
import {
  requireActiveActor,
  requirePermission,
  hasPermission,
  type AuthorizationActor as Actor,
} from '../../../core/application/auth/authorization-actor';
import type { Document } from '../../../core/domain/document/entities/document.entity';
import type {
  IDocumentRepository,
  Filters,
  AccessEvent,
} from '../../../core/domain/document/ports/document.repository';
import {
  saveDocument,
  reviewDocument,
  recordLifecycle,
} from './document-history';
import type {
  ChangeContext,
  HistoryView,
  HistoryParent,
} from '../../../core/domain/document/ports/document.repository';
import type { DocumentReviewStatus } from '@prisma/client';

const standalone = {
  deletedAt: null,
  serviceRequestId: null,
  consultationId: null,
  legalOpinionId: null,
  litigationCaseId: null,
  supportTicketId: null,
};
const fields = {
  checksum: true,
  id: true,
  fileName: true,
  fileSize: true,
  fileType: true,
  uploadedAt: true,
  isVerified: true,
  storageProvider: true,
  objectKey: true,
  resourceType: true,
  storageVersion: true,
  deliveryMode: true,
  deliveryState: true,
} as const;
type Tx = Prisma.TransactionClient;
const event = (actor: Actor, id: string, name: AccessEvent) => ({
  userId: actor.userId,
  entityId: id,
  action: 'document.' + name,
});
function reviewer(actor: Actor) {
  requirePermission(
    actor,
    ['admin', Role.VERIFIER],
    Permission.DOCUMENTS_VERIFY,
  );
}
export class PrismaDocumentRepository implements IDocumentRepository {
  constructor(private readonly db: PrismaService) {}
  private async service(tx: Tx, actor: Actor, id: string, write = false) {
    requireActiveActor(actor);
    const [parent] = await tx.$queryRaw<
      {
        subscriberId: string;
        assignedProviderId: string | null;
        documentManagerId: string | null;
        status: string;
      }[]
    >`SELECT "subscriberId","assignedProviderId","documentManagerId",status FROM "ServiceRequest" WHERE id=${id} AND "deletedAt" IS NULL FOR SHARE`;
    if (
      !parent ||
      (write &&
        ![
          'pending',
          'assigned',
          'scheduled',
          'in_progress',
          'quote_sent',
          'quote_accepted',
          'rescheduled',
        ].includes(parent.status))
    )
      throw new NotFoundException();
    if (
      parent.subscriberId === actor.userId &&
      actor.roles.includes('subscriber')
    )
      return 'subscriber';
    if (
      parent.assignedProviderId === actor.userId &&
      parent.subscriberId !== actor.userId &&
      hasPermission(actor, ['provider'], Permission.SERVICE_READ_DOCUMENTS) &&
      (!write ||
        hasPermission(
          actor,
          ['provider'],
          Permission.SERVICE_UPLOAD_DOCUMENTS,
        )) &&
      (await eligibleProfessional(tx, actor.userId, false, ['provider']))
    )
      return 'provider';
    if (
      parent.documentManagerId === actor.userId &&
      parent.subscriberId !== actor.userId &&
      parent.assignedProviderId !== actor.userId &&
      hasPermission(actor, ['admin'], Permission.SERVICE_MANAGE_DOCUMENTS)
    )
      return 'manager';
    throw new NotFoundException();
  }
  async checkServiceUpload(actor: Actor, id: string) {
    await this.db.$transaction((tx) => this.service(tx, actor, id, true));
  }
  async create(actor: Actor, file: Document) {
    requireActiveActor(actor);
    if (
      actor.userId !== file.uploadedBy ||
      file.consultationId ||
      file.legalOpinionId ||
      file.litigationCaseId ||
      file.supportTicketId
    )
      throw new ForbiddenException();
    const { serviceRequestId } = file;
    await this.db.$transaction(async (tx) => {
      const role = serviceRequestId
        ? await this.service(tx, actor, serviceRequestId, true)
        : null;
      await saveDocument(tx, file, {
        serviceRequestId,
        serviceAudience: role
          ? role === 'subscriber'
            ? 'evidence'
            : 'internal'
          : null,
      });
    });
  }
  files(actor: Actor, serviceRequestId?: string, id?: string) {
    requireActiveActor(actor);
    return this.db.$transaction(async (tx) => {
      const role = serviceRequestId
        ? await this.service(tx, actor, serviceRequestId)
        : null;
      const where: Prisma.DocumentWhereInput = role
        ? {
            ...standalone,
            serviceRequestId,
            id,
            serviceAudience: {
              in:
                role === 'subscriber' ? ['evidence'] : ['evidence', 'internal'],
            },
          }
        : { ...standalone, uploadedBy: actor.userId, id };
      return tx.document.findMany({
        where,
        select: fields,
        orderBy: { uploadedAt: 'desc' },
      });
    });
  }
  async list(actor: Actor, f: Filters, queue = false) {
    requireActiveActor(actor);
    if (queue) reviewer(actor);
    const where: Prisma.DocumentWhereInput = {
      ...standalone,
      ...(queue
        ? { reviewRequested: true, isVerified: false, reviewStatus: 'pending' }
        : {
            uploadedBy: actor.userId,
            isVerified: f.isVerified,
            reviewStatus: f.verificationStatus as
              | DocumentReviewStatus
              | undefined,
          }),
      AND: { uploadedBy: f.uploadedBy },
      category: f.category,
      fileName: f.searchTerm
        ? { contains: f.searchTerm, mode: 'insensitive' }
        : undefined,
    };
    return this.db.$transaction(
      async (tx) => {
        const rows = await tx.document.findMany({
          where,
          select: fields,
          take: f.limit,
          skip: f.offset,
          orderBy: [{ uploadedAt: 'desc' }, { id: 'asc' }],
        });
        return { rows, total: await tx.document.count({ where }) };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async statistics(actor: Actor) {
    requireActiveActor(actor);
    const groups = await this.db.document.groupBy({
      by: ['reviewStatus', 'isVerified'],
      where: { ...standalone, uploadedBy: actor.userId },
      _sum: { fileSize: true },
      _count: true,
    });
    let total = 0,
      totalSize = 0;
    const byVerificationStatus = {
      verified: 0,
      pending: 0,
      rejected: 0,
      expired: 0,
      unknown: 0,
      not_requested: 0,
    };
    for (const row of groups) {
      total += row._count;
      totalSize += row._sum.fileSize ?? 0;
      byVerificationStatus[row.reviewStatus] += row._count;
    }
    return {
      total,
      totalSize,
      byVerificationStatus,
      averageSize: totalSize / (total || 1),
    };
  }
  async review(
    actor: Actor,
    id: string,
    context: ChangeContext,
    serviceRequestId?: string,
  ) {
    reviewer(actor);
    await this.db.$transaction(async (tx) => {
      if (
        serviceRequestId &&
        (await this.service(tx, actor, serviceRequestId, true)) !== 'manager'
      )
        throw new NotFoundException();
      const where: Prisma.DocumentWhereInput = {
        ...standalone,
        id,
        ...(serviceRequestId
          ? {
              serviceRequestId,
              serviceAudience: { in: ['evidence', 'internal'] },
            }
          : { reviewRequested: true }),
      };
      await reviewDocument(tx, where, { ...context, actorId: actor.userId });
    });
  }
  async history(
    actor: Actor,
    id: string,
    view: HistoryView,
    parent: HistoryParent | undefined,
    offset: number,
    limit: number,
  ) {
    requireActiveActor(actor);
    const canReview = hasPermission(
      actor,
      ['admin', Role.VERIFIER],
      Permission.DOCUMENTS_VERIFY,
    );
    return this.db.$transaction(
      async (tx) => {
        const where: Prisma.DocumentWhereInput = parent
          ? { ...standalone, id, [parent.key]: parent.id }
          : {
              ...standalone,
              id,
              OR: [
                { uploadedBy: actor.userId },
                ...(canReview ? [{ reviewRequested: true }] : []),
              ],
            };
        const row = await tx.document.findFirst({
          where,
          select: {
            currentVersion: true,
            uploadedBy: true,
            reviewStatus: true,
            reviewRevision: true,
          },
        });
        if (!row) throw new NotFoundException();
        const filter = { documentId: id, version: row.currentVersion };
        const page = { skip: offset, take: limit };
        let data: object[], total: number;
        switch (view) {
          case 'versions': {
            const rows = await tx.documentVersion.findMany({
              ...page,
              where: filter,
              orderBy: { version: 'desc' },
              select: {
                version: true,
                fileType: true,
                fileSize: true,
                uploadedAt: true,
                checksum: true,
              },
            });
            data = rows.map(({ checksum, ...v }) => ({
              ...v,
              checksumRecorded: !!checksum,
            }));
            total = await tx.documentVersion.count({ where: filter });
            break;
          }
          case 'reviews': {
            const rows = await tx.documentReview.findMany({
              ...page,
              where: filter,
              orderBy: { revision: 'desc' },
              select: {
                version: true,
                revision: true,
                previous: true,
                decision: true,
                reviewedAt: true,
                reason: true,
                ...(canReview ? { reviewerId: true, notes: true } : {}),
              },
            });
            data = rows.map(({ notes, reviewerId, reason, ...record }) => ({
              ...record,
              ...(row.uploadedBy === actor.userId || canReview
                ? { reason }
                : {}),
              ...(canReview && reviewerId === actor.userId ? { notes } : {}),
            }));
            total = await tx.documentReview.count({ where: filter });
            break;
          }
          case 'history': {
            data = await tx.documentEvent.findMany({
              ...page,
              where: filter,
              orderBy: { sequence: 'desc' },
              select: { kind: true, version: true, at: true },
            });
            total = await tx.documentEvent.count({ where: filter });
            break;
          }
        }
        await tx.auditLog.create({
          data: {
            userId: actor.userId,
            entityId: id,
            action: 'document.' + view + '_viewed',
          },
        });
        return {
          data,
          total,
          offset,
          limit,
          status: row.reviewStatus,
          revision: row.reviewRevision,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async integrityFailure(actor: Actor, id: string, checksum: string) {
    await this.db.$transaction(async (tx) => {
      const result = await tx.document.updateMany({
        where: { id, checksum, deliveryState: 'private' },
        data: { deliveryState: 'blocked' },
      });
      if (!result.count) return;
      await recordLifecycle(tx, [id], actor.userId, 'INTEGRITY_CHECK_FAILED');
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          entityId: id,
          action: 'document.integrity_failed',
        },
      });
    });
  }
  async audit(actor: Actor, id: string, name: AccessEvent) {
    await this.db.auditLog.create({ data: event(actor, id, name) });
  }
  issue(actor: Actor, id: string, scope: string, expiresAt: Date) {
    return this.db.$transaction(async (tx) => {
      await tx.documentDownloadGrant.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      const grant = await tx.documentDownloadGrant.create({
        data: { userId: actor.userId, documentId: id, scope, expiresAt },
      });
      await tx.auditLog.create({
        data: event(actor, id, 'temporary_access_issued'),
      });
      return grant.id;
    });
  }
  async authorize(actor: Actor, id: string, scope: string, grant?: string) {
    await this.db.$transaction(async (tx) => {
      if (grant !== undefined) {
        const result = await tx.documentDownloadGrant.deleteMany({
          where: {
            id: grant,
            userId: actor.userId,
            documentId: id,
            scope,
            expiresAt: { gt: new Date() },
          },
        });
        if (result.count !== 1) throw new NotFoundException();
      }
      await tx.auditLog.create({
        data: event(actor, id, 'download_authorized'),
      });
    });
  }
}
