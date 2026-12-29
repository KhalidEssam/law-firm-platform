import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Refund } from '../../../domain/billing/entities/refund.entity';
import { RefundService } from '../refunds/refund.service';
import { independent, type Instruction } from '../refunds/refund-policy';
import { matchesRefund } from '../refunds/refund.worker';
import { PrismaService } from '../../../../prisma/prisma.service';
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
  ProcessRefundUseCase,
} from './refund.use-cases';

const dto = {
  requestKey: 'dbad11e8-76da-44a1-bec8-c95d4707311b',
  amount: 100,
  reason: 'Incorrect charge',
  transactionLogId: 'original',
};
const amount = Money.create({ amount: 100, currency: 'SAR' });
const refund = Refund.create({ ...dto, userId: owner.userId, amount });
const processDto = { refundReference: 'ref' };

describe('Refund authorization and workflow', () => {
  const refunds = new RefundService({} as PrismaService, null);
  it.each([
    { paymentId: 'duplicate' },
    { transactionLogId: '' },
    { amount: 0 },
    { amount: 0.001 },
    { amount: NaN },
    { requestKey: 'invalid' },
  ])('rejects invalid terms %j', async (change) => {
    await expect(
      new RequestRefundUseCase(refunds).execute(owner, { ...dto, ...change }),
    ).rejects.toThrow(BadRequestException);
  });
  it('refuses payer substitution', async () => {
    await expect(
      new RequestRefundUseCase(refunds).execute(owner, {
        ...dto,
        userId: 'other',
      }),
    ).rejects.toThrow(NotFoundException);
  });
  it('forbids manual proof', async () => {
    await expect(
      new ProcessRefundUseCase(refunds).execute(staff, 'x', processDto),
    ).rejects.toThrow(ForbiddenException);
  });
  it('rejects self review and shared processors', () => {
    expect(() => independent('owner', 'owner')).toThrow(ForbiddenException);
    expect(() => independent('owner', 'staff', 'staff')).toThrow(
      ForbiddenException,
    );
  });
  const input: Instruction = {
    merchant: '1',
    environment: 'test',
    provider: 'paymob',
    parent: '123',
    integrationId: '4',
    orderId: '1',
    amountMinor: 10n,
    currency: 'EGP',
    requestId: 'refund',
  };
  it.each([
    'merchant',
    'environment',
    'provider',
    'parent',
    'integrationId',
    'orderId',
    'amountMinor',
    'currency',
    'requestId',
    'refundId',
  ])('checks %s in provider proof', (key) => {
    const result = {
      ...input,
      refundId: '456',
      totalMinor: 10n,
      state: 'confirmed' as const,
    };
    expect(matchesRefund(input, result)).toBe(true);
    expect(matchesRefund(input, { ...result, [key]: 'invalid' })).toBe(false);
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
