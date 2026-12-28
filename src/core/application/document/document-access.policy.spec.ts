import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Document } from '../../domain/document/entities/document.entity';
import {
  StorageProvider,
  DocumentVerificationStatus,
} from '../../domain/document/value-objects/document.vo';
import {
  DocumentAccessPolicy as Policy,
  documentAudit,
  type LifecycleCommand,
} from './document-access.policy';

describe('DOC-01 scope and lifecycle', () => {
  const id = randomUUID();
  const actor = {
    userId: randomUUID(),
    status: 'active' as const,
    roles: ['user'],
    permissions: ['documents:delete-own'],
  };
  const command = {
    actor,
    action: 'delete' as const,
    documentId: id,
    correlationId: randomUUID(),
  };
  it.each([
    { hardDelete: false },
    { hardDelete: 'true' },
    { purge: 'yes' },
    { serviceRequestId: '' },
    { supportTicketId: [id, id] },
    { legalOpinionId: id, litigationCaseId: id },
    { consultationId: '   ' },
  ])('rejects ambiguous or unsupported scope %p', (query) => {
    expect(() => Policy.parent(query)).toThrow(BadRequestException);
  });
  it('rejects invalid input before any batch is constructed', () => {
    expect(() => Policy.bulk('unknown', id)).toThrow(BadRequestException);
    expect(() => Policy.bulk('service_request', ' ')).toThrow(
      BadRequestException,
    );
    expect(() => Policy.bulk('consultation', id)).toThrow(ForbiddenException);
    expect(Policy.bulk('service_request', id)).toBe(id);
  });
  it('checks runtime commands even for internal calls', () => {
    for (const invalid of [
      { action: 'purge' },
      { hardDelete: true },
      { action: 'delete-bulk' },
      { serviceRequestId: '' },
      { documentId: undefined },
    ]) {
      expect(() =>
        Policy.authorize({ ...command, ...invalid } as LifecycleCommand),
      ).toThrow(BadRequestException);
    }
  });
  it('separates personal, administrative, bulk and restoration authority', () => {
    expect(Policy.authorize(command).required).toEqual([
      'documents:delete-own',
    ]);
    expect(() => Policy.authorize({ ...command, action: 'restore' })).toThrow(
      ForbiddenException,
    );
    expect(() =>
      Policy.authorize({ ...command, serviceRequestId: id }),
    ).toThrow(ForbiddenException);
    const admin = {
      ...actor,
      roles: ['admin'],
      permissions: ['documents:delete', 'service:manage-documents'],
    };
    expect(() =>
      Policy.authorize({
        actor: admin,
        serviceRequestId: id,
        action: 'delete-bulk',
        correlationId: id,
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      Policy.authorize({ ...command, actor: { ...actor, status: 'pending' } }),
    ).toThrow(ForbiddenException);
  });
  it('normalizes SQL null and restored state', () => {
    const file = Document.create({
      uploadedBy: actor.userId,
      fileName: 'a',
      fileSize: 1,
      fileType: 'application/pdf',
      fileUrl: 'private',
      uploadedAt: new Date(),
      isVerified: false,
      storageProvider: StorageProvider.AWS_S3,
      verificationStatus: DocumentVerificationStatus.PENDING,
      deletedAt: null,
    });
    expect(file.isDeleted).toBe(false);
    file.softDelete();
    expect(file.isDeleted).toBe(true);
    file.restore();
    expect(file.isDeleted).toBe(false);
  });
  it('records lifecycle state and discards arbitrary correlation text', () => {
    const correlation = Policy.correlation('private-contents');
    expect(correlation).not.toBe('private-contents');
    expect(documentAudit('restore', Policy.correlation(correlation))).toEqual({
      from: 'deleted',
      to: 'active',
      correlationId: correlation,
    });
  });
});
