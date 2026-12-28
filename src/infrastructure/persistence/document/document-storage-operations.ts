import { ConflictException, Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { DocumentStorageService } from '../../../core/application/document/services/storage';
import type {
  StorageOperations,
  UploadIntent,
} from '../../../core/domain/document/ports/document.repository';

const deadline = () => new Date(Date.now() + 5 * 60_000);
@Injectable()
export class DocumentStorageOperations implements StorageOperations {
  constructor(
    private readonly db: PrismaService,
    private readonly storage: DocumentStorageService,
  ) {}
  async begin(intent: UploadIntent) {
    const op = {
      ...intent,
      id: randomUUID(),
      objectKey: randomUUID(),
      documentId: randomUUID(),
      nextAttemptAt: deadline(),
    };
    const { count } = await this.db.documentStorageOperation.createMany({
      data: [op],
      skipDuplicates: true,
    });
    if (!count) throw new ConflictException('Upload request already recorded');
    await this.db.documentStorageOperation.update({
      where: { id: op.id, state: 'pending' },
      data: { state: 'uploading' },
    });
    return op;
  }
  async uploaded(id: string, storageVersion: string, assetId?: string) {
    const result = await this.db.documentStorageOperation.updateMany({
      where: { id, state: 'uploading' },
      data: {
        state: 'uploaded',
        storageVersion,
        assetId,
        nextAttemptAt: deadline(),
      },
    });
    if (!result.count) throw new ConflictException('Upload expired');
  }
  async failed(id: string) {
    // A lost commit acknowledgement must never demote a committed document.
    await this.db.documentStorageOperation.updateMany({
      where: { id, state: { in: ['uploading', 'uploaded'] } },
      data: { state: 'failed', nextAttemptAt: new Date(Date.now() + 60000) },
    });
  }

  // Probe only. No retry may publish, overwrite, reassign or delete an asset.
  @Interval(60_000)
  async reconcile() {
    const due = await this.db.documentStorageOperation.findMany({
      where: {
        state: {
          in: ['pending', 'failed', 'retry_pending', 'uploaded', 'uploading'],
        },
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: { nextAttemptAt: 'asc' },
      take: 20,
    });
    for (const op of due) {
      const attempts = op.attempts + 1;
      const claim = await this.db.documentStorageOperation.updateMany({
        where: {
          id: op.id,
          state: op.state,
          attempts: op.attempts,
          nextAttemptAt: op.nextAttemptAt,
        },
        data: { state: 'retry_pending', nextAttemptAt: deadline(), attempts },
      });
      if (!claim.count) continue;
      let observed: { assetId?: string; storageVersion: string } | undefined;
      if (attempts <= 4) {
        try {
          observed = await this.storage.inspect(op.objectKey, op.fileSize);
        } catch {
          /* Ambiguous provider response. Retry with a bounded delay. */
        }
      }
      const quarantine = !!observed || attempts >= 4;
      await this.db.$transaction(async (tx) => {
        // Repair a stale operation only when both the exact immutable version and
        // provider identity already exist. Reconciliation never creates a link.
        const matched =
          observed &&
          op.assetId &&
          op.assetId === observed.assetId &&
          op.storageVersion === observed.storageVersion
            ? await tx.documentVersion.findFirst({
                where: {
                  documentId: op.documentId,
                  assetId: op.assetId,
                  storageVersion: observed.storageVersion,
                  objectKey: op.objectKey,
                  checksum: op.checksum,
                  fileSize: op.fileSize,
                  storageProvider: 'cloudinary',
                  deliveryMode: 'authenticated',
                  resourceType: 'raw',
                  document: {
                    uploadedBy: op.userId,
                    deliveryState: 'private',
                    deletedAt: null,
                  },
                },
                select: { version: true },
              })
            : null;
        const result = await tx.documentStorageOperation.updateMany({
          where: { id: op.id, state: 'retry_pending', attempts },
          data: {
            state: matched
              ? 'committed'
              : quarantine
                ? 'reconciliation_required'
                : 'retry_pending',
            assetId: op.assetId ?? observed?.assetId,
            storageVersion: op.storageVersion ?? observed?.storageVersion,
            nextAttemptAt: new Date(
              Date.now() + 60000 * 2 ** Math.min(4, attempts),
            ),
          },
        });
        if (result.count && matched) {
          await tx.documentEvent.create({
            data: {
              documentId: op.documentId,
              version: matched.version,
              kind: 'STORAGE_RECONCILED',
              correlationId: op.id,
            },
          });
          await tx.auditLog.create({
            data: {
              entityId: op.documentId,
              action: 'document.storage_reconciled',
            },
          });
        } else if (result.count && quarantine)
          await tx.auditLog.create({
            data: {
              action: 'document.storage_reconciliation_required',
              entityId: op.id,
              details: { attempts, observed: !!observed },
            },
          });
      });
    }
  }
}
