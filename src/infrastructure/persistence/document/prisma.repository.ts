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
import { requirePrivate } from '../../../core/application/document/private-file';

const standalone = {
  deletedAt: null,
  serviceRequestId: null,
  consultationId: null,
  legalOpinionId: null,
  litigationCaseId: null,
  supportTicketId: null,
};
const fields = {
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
  requirePermission(actor, ['admin', 'verifier'], 'documents:verify');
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
      hasPermission(actor, ['provider'], 'service:read-documents') &&
      (!write ||
        hasPermission(actor, ['provider'], 'service:upload-documents')) &&
      (await eligibleProfessional(tx, actor.userId, false, ['provider']))
    )
      return 'provider';
    if (
      parent.documentManagerId === actor.userId &&
      parent.subscriberId !== actor.userId &&
      parent.assignedProviderId !== actor.userId &&
      hasPermission(actor, ['admin'], 'service:manage-documents')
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
    const {
      id,
      uploadedBy,
      fileName,
      fileSize,
      fileType,
      uploadedAt,
      category,
      description,
      serviceRequestId,
    } = file;
    await this.db.$transaction(async (tx) => {
      const role = serviceRequestId
        ? await this.service(tx, actor, serviceRequestId, true)
        : null;
      await tx.document.create({
        data: {
          id,
          uploadedBy,
          fileName,
          fileSize,
          fileType,
          uploadedAt,
          category,
          description,
          serviceRequestId,
          fileUrl: file.fileUrl,
          reviewRequested: !role && file.reviewRequested,
          serviceAudience: role
            ? role === 'subscriber'
              ? 'evidence'
              : 'internal'
            : null,
          ...requirePrivate(file),
        },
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
            reviewStatus:
              f.verificationStatus === 'verified'
                ? undefined
                : f.verificationStatus,
          }),
      AND: {
        uploadedBy: f.uploadedBy,
        isVerified:
          f.verificationStatus === undefined
            ? undefined
            : f.verificationStatus === 'verified',
      },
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
    const byVerificationStatus = { verified: 0, pending: 0, rejected: 0 };
    for (const row of groups) {
      total += row._count;
      totalSize += row._sum.fileSize ?? 0;
      byVerificationStatus[
        row.isVerified
          ? 'verified'
          : row.reviewStatus === 'rejected'
            ? 'rejected'
            : 'pending'
      ] += row._count;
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
    verified: boolean,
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
        ...(verified
          ? { isVerified: false }
          : { reviewStatus: { not: 'rejected' } }),
      };
      const { count } = await tx.document.updateMany({
        where,
        data: {
          isVerified: verified,
          reviewStatus: verified ? 'verified' : 'rejected',
        },
      });
      if (!count) throw new NotFoundException();
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          entityId: id,
          action: verified ? 'document.verified' : 'document.rejected',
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
