import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Refund } from '../../../domain/billing/entities/refund.entity';
import { TransactionLog } from '../../../domain/billing/entities/transaction-log.entity';
import { Money } from '../../../domain/billing/value-objects/money.vo';
import {
  billingFixture,
  owner,
  staff,
} from '../../../../../test/support/billing.fixture';
import {
  RequestRefundUseCase,
  GetRefundByIdUseCase,
  GetUserRefundsUseCase,
  ListRefundsUseCase,
  ApproveRefundUseCase,
  RejectRefundUseCase,
  ProcessRefundUseCase,
} from './refund.use-cases';

const dto = {
  amount: 100,
  reason: 'Incorrect charge',
  transactionLogId: 'original',
};
const amount = Money.create({ amount: 100, currency: 'SAR' });
const refund = Refund.create({ ...dto, userId: owner.userId, amount });
const approved = refund.approve({ reviewedBy: staff.userId });
const processDto = { refundReference: 'ref' };

describe('Refund authorization and workflow', () => {
  it('verifies payer before creating a request and logs the actor', async () => {
    const { access, tx } = billingFixture();
    const result = await new RequestRefundUseCase(access).execute(owner, dto);
    expect(result.userId).toBe(owner.userId);
    expect(tx.lockPayment).toHaveBeenCalledWith(
      'transaction',
      'original',
      owner.userId,
    );
    expect(tx.audit).toHaveBeenCalledWith(
      owner.userId,
      'billing.refund.request',
      result.id,
    );
  });
  it.each([
    { transactionLogId: undefined },
    { paymentId: 'also' },
    { transactionLogId: '' },
  ])('rejects unprovable sources %j', async (fields) => {
    const { access, repo } = billingFixture();
    await expect(
      new RequestRefundUseCase(access).execute(owner, { ...dto, ...fields }),
    ).rejects.toThrow(BadRequestException);
    expect(repo.create).not.toHaveBeenCalled();
  });
  it('rejects mismatched payer claims before reading the source', async () => {
    const { access, tx } = billingFixture();
    await expect(
      new RequestRefundUseCase(access).execute(owner, {
        ...dto,
        userId: 'another',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(tx.lockPayment).not.toHaveBeenCalled();
  });
  it('scopes refund lookup to the caller', async () => {
    const { access, repo } = billingFixture();
    repo.findById.mockResolvedValue(refund);
    expect(
      await new GetRefundByIdUseCase(access).execute(owner, refund.id),
    ).toBe(refund);
    expect(repo.findById).toHaveBeenCalledWith(refund.id, owner.userId);
  });
  it('hides absent records and other users histories', async () => {
    const { access, repo } = billingFixture();
    await expect(
      new GetRefundByIdUseCase(access).execute(owner, 'missing'),
    ).rejects.toThrow(NotFoundException);
    await expect(
      new GetUserRefundsUseCase(access).execute(owner, 'another'),
    ).rejects.toThrow(NotFoundException);
    expect(repo.findByUserId).not.toHaveBeenCalled();
  });
  it.each([ApproveRefundUseCase, RejectRefundUseCase])(
    '%p derives reviewer and audits after update',
    async (UseCase) => {
      const { access, tx, repo, transaction } = billingFixture();
      repo.findById.mockResolvedValue(refund);
      const forged = { reviewedBy: 'other', reviewNotes: 'review' };
      const result = await new UseCase(access).execute(
        staff,
        refund.id,
        forged,
      );
      expect(result.reviewedBy).toBe(staff.userId);
      expect(result.status.getValue()).toBe(
        UseCase === ApproveRefundUseCase ? 'approved' : 'rejected',
      );
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(repo.update.mock.invocationCallOrder[0]).toBeLessThan(
        tx.audit.mock.invocationCallOrder[0],
      );
    },
  );
  it('rejects a second approval', async () => {
    const { access, repo } = billingFixture();
    repo.findById.mockResolvedValue(approved);
    await expect(
      new ApproveRefundUseCase(access).execute(staff, refund.id, {}),
    ).rejects.toThrow(ConflictException);
  });
  it('propagates an approval failure without a successful audit', async () => {
    const { access, repo, tx } = billingFixture();
    repo.findById.mockResolvedValue(refund);
    repo.update.mockRejectedValueOnce(new Error('write failed'));
    await expect(
      new ApproveRefundUseCase(access).execute(staff, refund.id, {}),
    ).rejects.toThrow('write failed');
    expect(tx.audit).not.toHaveBeenCalled();
  });
  it('processes, logs and updates the verified original in one transaction', async () => {
    const { access, repo, tx, transaction } = billingFixture();
    repo.findById.mockResolvedValue(approved);
    tx.transactionLogs.findById.mockResolvedValue(
      TransactionLog.createServicePayment({
        userId: owner.userId,
        amount,
      }).markAsPaid(),
    );
    const result = await new ProcessRefundUseCase(access).execute(
      staff,
      refund.id,
      processDto,
    );
    expect(result.isProcessed()).toBe(true);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.transactionLogs.findById).toHaveBeenCalledWith(
      'original',
      owner.userId,
    );
    expect(tx.transactionLogs.create).toHaveBeenCalledTimes(1);
    expect(tx.transactionLogs.update).toHaveBeenCalledTimes(2);
  });
  it('refuses to process a pending refund', async () => {
    const { access, repo } = billingFixture();
    repo.findById.mockResolvedValue(refund);
    await expect(
      new ProcessRefundUseCase(access).execute(staff, refund.id, processDto),
    ).rejects.toThrow(ConflictException);
  });
  it.each([null, 'pending', 'refunded'])(
    'rechecks source at processing time (%s)',
    async (status) => {
      const { access, repo, tx } = billingFixture();
      repo.findById.mockResolvedValue(approved);
      tx.lockPayment.mockResolvedValue(status);
      await expect(
        new ProcessRefundUseCase(access).execute(staff, refund.id, processDto),
      ).rejects.toThrow(status ? ConflictException : NotFoundException);
      expect(repo.update).not.toHaveBeenCalled();
      expect(tx.transactionLogs.create).not.toHaveBeenCalled();
    },
  );
  it('paginates only for authorized staff', async () => {
    const { access, repo } = billingFixture();
    repo.list.mockResolvedValue([refund]);
    repo.count.mockResolvedValue(5);
    const list = new ListRefundsUseCase(access);
    await expect(list.execute(owner, {})).rejects.toThrow(ForbiddenException);
    expect(await list.execute(staff, { limit: 1 })).toEqual({
      refunds: [refund],
      total: 5,
    });
    expect(repo.count).toHaveBeenCalledTimes(1);
  });
});
