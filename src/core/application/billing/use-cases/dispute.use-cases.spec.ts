import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Dispute } from '../../../domain/billing/entities/dispute.entity';
import {
  billingFixture,
  owner,
  staff,
} from '../../../../../test/support/billing.fixture';
import {
  CreateDisputeUseCase,
  GetDisputeByIdUseCase,
  GetUserDisputesUseCase,
  ListDisputesUseCase,
  EscalateDisputeUseCase,
  ResolveDisputeUseCase,
  AddDisputeEvidenceUseCase,
} from './dispute.use-cases';

const dto = {
  reason: 'Incorrect charge',
  description: 'Service not delivered as agreed',
  evidence: { document: 'receipt' },
};
const dispute = Dispute.create({
  ...dto,
  userId: owner.userId,
  relatedEntity: { consultationId: 'matter' },
});

describe('Dispute authorization and workflow', () => {
  it.each([
    ['consultationId', 'consultation'],
    ['legalOpinionId', 'legal_opinion'],
    ['serviceRequestId', 'service_request'],
    ['litigationCaseId', 'litigation_case'],
  ])('verifies %s before checking duplicates', async (field, kind) => {
    const { access, repo, tx } = billingFixture();
    const result = await new CreateDisputeUseCase(access).execute(owner, {
      ...dto,
      [field]: 'matter',
    });
    expect(tx.lockSource).toHaveBeenCalledWith(kind, 'matter', owner.userId);
    expect(tx.lockSource.mock.invocationCallOrder[0]).toBeLessThan(
      repo.hasActiveDispute.mock.invocationCallOrder[0],
    );
    expect(repo.hasActiveDispute).toHaveBeenCalledWith(kind, 'matter');
    expect(result.userId).toBe(owner.userId);
    expect(result.evidence).toEqual(dto.evidence);
  });
  it('blocks duplicate active disputes', async () => {
    const { access, repo } = billingFixture();
    repo.hasActiveDispute.mockResolvedValue(true);
    await expect(
      new CreateDisputeUseCase(access).execute(owner, {
        ...dto,
        consultationId: 'one',
      }),
    ).rejects.toThrow(ConflictException);
    expect(repo.create).not.toHaveBeenCalled();
  });
  it.each([{}, { consultationId: 'one', legalOpinionId: 'two' }])(
    'rejects missing or ambiguous sources %j',
    async (source) => {
      const { access } = billingFixture();
      await expect(
        new CreateDisputeUseCase(access).execute(owner, { ...dto, ...source }),
      ).rejects.toThrow(BadRequestException);
    },
  );
  it('hides duplicate state on an out-of-scope matter', async () => {
    const { access, repo, tx } = billingFixture();
    tx.lockSource.mockResolvedValue(false);
    await expect(
      new CreateDisputeUseCase(access).execute(owner, {
        ...dto,
        legalOpinionId: 'other',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(repo.hasActiveDispute).not.toHaveBeenCalled();
  });
  it('returns an owned dispute', async () => {
    const { access, repo } = billingFixture();
    repo.findById.mockResolvedValue(dispute);
    expect(
      await new GetDisputeByIdUseCase(access).execute(owner, dispute.id),
    ).toBe(dispute);
    expect(repo.findById).toHaveBeenCalledWith(dispute.id, owner.userId);
  });
  it('hides missing disputes and other users histories', async () => {
    const { access, repo } = billingFixture();
    await expect(
      new GetDisputeByIdUseCase(access).execute(owner, 'other'),
    ).rejects.toThrow(NotFoundException);
    await expect(
      new GetUserDisputesUseCase(access).execute(owner, 'another'),
    ).rejects.toThrow(NotFoundException);
    expect(repo.findByUserId).not.toHaveBeenCalled();
  });
  it('escalates to a target with a distinct audit actor', async () => {
    const { access, repo, tx, transaction } = billingFixture();
    repo.findById.mockResolvedValue(dispute);
    const result = await new EscalateDisputeUseCase(access).execute(
      staff,
      dispute.id,
      { escalatedTo: 'manager' },
    );
    expect(result.escalatedTo).toBe('manager');
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.audit).toHaveBeenCalledWith(
      staff.userId,
      'billing.dispute.escalate',
      dispute.id,
    );
    expect(repo.update.mock.invocationCallOrder[0]).toBeLessThan(
      tx.audit.mock.invocationCallOrder[0],
    );
  });
  it('resolves with the authenticated reviewer', async () => {
    const { access, repo } = billingFixture();
    repo.findById.mockResolvedValue(dispute);
    const forged = {
      resolvedBy: 'another',
      resolution: 'Resolved after review',
    };
    const result = await new ResolveDisputeUseCase(access).execute(
      staff,
      dispute.id,
      forged,
    );
    expect(result.resolvedBy).toBe(staff.userId);
  });
  it('propagates resolution failure without a success audit', async () => {
    const { access, repo, tx } = billingFixture();
    repo.findById.mockResolvedValue(dispute);
    repo.update.mockRejectedValueOnce(new Error('write failed'));
    await expect(
      new ResolveDisputeUseCase(access).execute(staff, dispute.id, {
        resolution: 'Resolved after review',
      }),
    ).rejects.toThrow('write failed');
    expect(tx.audit).not.toHaveBeenCalled();
  });
  it('rejects evidence if the underlying relationship changes', async () => {
    const { access, repo, tx } = billingFixture();
    repo.findById.mockResolvedValue(dispute);
    tx.lockSource.mockResolvedValue(false);
    await expect(
      new AddDisputeEvidenceUseCase(access).execute(owner, dispute.id, dto),
    ).rejects.toThrow(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
  });
  it('uses the same filters for staff listing and count', async () => {
    const { access, repo } = billingFixture();
    repo.list.mockResolvedValue([dispute]);
    repo.count.mockResolvedValue(1);
    const list = new ListDisputesUseCase(access);
    await expect(list.execute(owner, {})).rejects.toThrow(ForbiddenException);
    expect(await list.execute(staff, { consultationId: 'matter' })).toEqual({
      disputes: [dispute],
      total: 1,
    });
    expect(repo.count).toHaveBeenCalledWith(
      expect.objectContaining({ consultationId: 'matter' }),
    );
  });
});
