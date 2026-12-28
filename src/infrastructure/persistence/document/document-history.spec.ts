import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { reviewDocument } from './document-history';

function fixture(overrides: Record<string, unknown> = {}) {
  const tx = {
    document: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'file',
        uploadedBy: 'uploader',
        reviewRevision: 2,
        currentVersion: 1,
        reviewStatus: 'pending',
        deliveryState: 'private',
        checksum: '1'.repeat(64),
        ...overrides,
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    documentEvent: { create: jest.fn() },
    documentReview: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  return { tx, db: tx as unknown as Prisma.TransactionClient };
}
const actor = { actorId: 'reviewer', correlationId: 'trace' };
describe('DOC-03 document reviews', () => {
  it('records the decision against the exact version without copying the reason or notes into audit records', async () => {
    const { tx, db } = fixture();
    await reviewDocument(
      db,
      { id: 'file' },
      {
        ...actor,
        decision: 'rejected',
        reason: 'client reason',
        notes: 'sensitive details',
      },
    );
    expect(tx.document.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'file',
        deletedAt: null,
        reviewRevision: 2,
        reviewStatus: 'pending',
      },
      data: { reviewStatus: 'rejected', isVerified: false, reviewRevision: 3 },
    });
    expect(tx.documentReview.create).toHaveBeenCalledWith({
      data: {
        documentId: 'file',
        version: 1,
        previous: 'pending',
        decision: 'rejected',
        reviewerId: 'reviewer',
        revision: 3,
        correlationId: 'trace',
        reason: 'client reason',
        notes: 'sensitive details',
      },
    });
    expect(
      JSON.stringify([
        tx.auditLog.create.mock.calls,
        tx.documentEvent.create.mock.calls,
      ]),
    ).not.toMatch(/sensitive details|client reason/);
  });
  it.each(['verified', 'rejected', 'unknown', 'not_requested', 'expired'])(
    'refuses implicit approval from %s',
    async (reviewStatus) => {
      const { tx, db } = fixture({ reviewStatus });
      await expect(reviewDocument(db, { id: 'file' }, actor)).rejects.toThrow(
        ConflictException,
      );
      expect(tx.document.updateMany).not.toHaveBeenCalled();
    },
  );
  it.each([{ deliveryState: 'blocked' }, { checksum: null }])(
    'refuses unverifiable content %o',
    async (overrides) => {
      await expect(
        reviewDocument(fixture(overrides).db, { id: 'file' }, actor),
      ).rejects.toThrow(ConflictException);
    },
  );
  it('prevents self-review', async () => {
    await expect(
      reviewDocument(
        fixture({ uploadedBy: 'reviewer' }).db,
        { id: 'file' },
        actor,
      ),
    ).rejects.toThrow(ForbiddenException);
  });
  it('does not record a decision on a stale revision', async () => {
    const { db, tx } = fixture();
    tx.document.updateMany.mockResolvedValue({ count: 0 });
    await expect(reviewDocument(db, { id: 'file' }, actor)).rejects.toThrow(
      ConflictException,
    );
    expect(tx.documentReview.create).not.toHaveBeenCalled();
  });
  it('denies missing scope before making any change', async () => {
    const { db, tx } = fixture();
    tx.document.findFirst.mockResolvedValue(null);
    await expect(reviewDocument(db, { id: 'file' }, actor)).rejects.toThrow(
      NotFoundException,
    );
    expect(tx.document.updateMany).not.toHaveBeenCalled();
  });
});
