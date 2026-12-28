import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, DocumentReviewStatus } from '@prisma/client';
import type {
  StoredFile,
  ChangeContext,
} from '../../../core/domain/document/ports/document.repository';
import { requirePrivate } from '../../../core/application/document/private-file';

type Tx = Prisma.TransactionClient;
type Upload = Omit<StoredFile, 'isVerified'> & {
  uploadedBy: string;
  description?: string | null;
  category?: string | null;
  reviewRequested?: boolean;
};
type Attachment = Pick<
  Prisma.DocumentUncheckedCreateInput,
  | 'legalOpinionId'
  | 'opinionAudience'
  | 'litigationCaseId'
  | 'litigationAudience'
  | 'supportTicketId'
  | 'ticketAudience'
  | 'serviceRequestId'
  | 'serviceAudience'
>;

// The initial version and upload events are inserted by the database in this transaction.
export async function saveDocument(
  tx: Tx,
  file: Upload,
  attachment: Attachment,
) {
  const {
    id,
    uploadedBy,
    fileName,
    fileSize,
    fileType,
    description,
    category,
    uploadedAt,
    checksum,
    assetId,
  } = file;
  const identity = requirePrivate(file);
  if (!checksum) throw new ConflictException('Missing digest');
  const operation = await tx.documentStorageOperation.updateMany({
    where: {
      documentId: id,
      userId: uploadedBy,
      state: 'uploaded',
      objectKey: identity.objectKey,
      storageVersion: identity.storageVersion,
      checksum,
      fileSize,
      assetId,
    },
    data: { state: 'committed' },
  });
  if (operation.count !== 1)
    throw new ConflictException('Upload is no longer available');
  const requested = file.reviewRequested === true;
  const linked = !!(
    attachment.legalOpinionId ||
    attachment.litigationCaseId ||
    attachment.serviceRequestId ||
    attachment.supportTicketId
  );
  await tx.document.create({
    data: {
      id,
      uploadedBy,
      fileName,
      fileSize,
      fileType,
      description,
      category,
      uploadedAt,
      checksum,
      assetId,
      ...identity,
      ...attachment,
      reviewRequested: requested,
      reviewStatus: requested || linked ? 'pending' : 'not_requested',
    },
  });
}

export async function recordLifecycle(
  tx: Tx,
  ids: string[],
  actorId: string,
  kind: string,
  correlationId?: string,
) {
  if (!ids.length) return;
  const files = await tx.document.findMany({
    where: { id: { in: ids } },
    select: { id: true, currentVersion: true },
  });
  if (files.length !== ids.length) throw new ConflictException();
  await tx.documentEvent.createMany({
    data: files.map(({ id, currentVersion }) => ({
      documentId: id,
      version: currentVersion,
      actorId,
      kind,
      correlationId,
    })),
  });
  await tx.documentDownloadGrant.deleteMany({
    where: { documentId: { in: ids } },
  });
}
const transitions: Partial<
  Record<DocumentReviewStatus, DocumentReviewStatus[]>
> = {
  pending: ['verified', 'rejected'],
  verified: ['expired'],
  expired: ['pending'],
  rejected: ['pending'],
};
export async function reviewDocument(
  tx: Tx,
  where: Prisma.DocumentWhereInput,
  ctx: ChangeContext,
) {
  const { actorId, correlationId, decision = 'verified', notes, reason } = ctx;
  const row = await tx.document.findFirst({
    where: { ...where, deletedAt: null },
    select: {
      id: true,
      currentVersion: true,
      reviewStatus: true,
      reviewRevision: true,
      uploadedBy: true,
      deliveryState: true,
      checksum: true,
    },
  });
  if (!row) throw new NotFoundException();
  if (row.uploadedBy === actorId)
    throw new ForbiddenException('Self-review is disabled');
  if (
    decision === 'verified' &&
    (!row.checksum || row.deliveryState !== 'private')
  )
    throw new ConflictException('Storage verification required');
  if (!transitions[row.reviewStatus]?.includes(decision))
    throw new ConflictException('Explicit review transition required');
  const revision = row.reviewRevision + 1;
  const result = await tx.document.updateMany({
    where: {
      ...where,
      id: row.id,
      deletedAt: null,
      reviewRevision: row.reviewRevision,
      reviewStatus: row.reviewStatus,
    },
    data: {
      reviewRevision: revision,
      isVerified: decision === 'verified',
      reviewStatus: decision,
    },
  });
  if (result.count !== 1) throw new ConflictException('Review changed');
  const documentId = row.id,
    version = row.currentVersion;
  await tx.documentReview.create({
    data: {
      documentId,
      version,
      revision,
      reviewerId: actorId,
      previous: row.reviewStatus,
      decision,
      reason,
      notes,
      correlationId,
    },
  });
  const kind =
    decision === 'pending'
      ? 'DOCUMENT_RESUBMITTED'
      : 'DOCUMENT_' + decision.toUpperCase();
  await tx.documentEvent.create({
    data: { documentId, version, actorId, kind, correlationId },
  });
  await tx.auditLog.create({
    data: {
      userId: actorId,
      entityId: documentId,
      action: 'document.' + (decision === 'pending' ? 'resubmitted' : decision),
      details: { version, revision, correlationId },
    },
  });
  return true;
}
export async function changeAttachment(
  tx: Tx,
  where: Prisma.DocumentWhereInput,
  id: string,
  action: 'verify' | 'delete' | 'restore',
  ctx: ChangeContext,
) {
  if (action === 'verify') return reviewDocument(tx, where, ctx);
  const { count } = await tx.document.updateMany({
    where,
    data: { deletedAt: action === 'restore' ? null : new Date() },
  });
  if (count)
    await recordLifecycle(
      tx,
      [id],
      ctx.actorId,
      action === 'restore' ? 'DOCUMENT_RESTORED' : 'DOCUMENT_SOFT_DELETED',
      ctx.correlationId,
    );
  return count === 1;
}
