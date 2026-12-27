import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { BillingController } from '../../../../interface/http/billing.controller';
import { IS_PUBLIC_KEY } from '../../../../auth/decorators/public.decorator';
import { ROLES_KEY } from '../../../../auth/roles.decorator';
import { PATH_METADATA } from '@nestjs/common/constants';
import {
  billingFixture,
  owner,
  staff,
} from '../../../../../test/support/billing.fixture';
import {
  CreateMembershipInvoiceUseCase,
  GetMembershipInvoiceByNumberUseCase,
  GetTotalUnpaidAmountUseCase,
  CreateServicePaymentUseCase,
  CreateWalletTopupUseCase,
  GetTotalSpentUseCase,
  GetUserTransactionSummaryUseCase,
  GetUserTransactionsUseCase,
  CreateSubscriptionPaymentUseCase,
  GetTransactionLogByIdUseCase,
} from './index';
import { GenerateServiceUsageInvoiceUseCase } from './service-usage-billing.use-cases';

describe('Billing entry points', () => {
  it('requires authorization metadata on every billing route', () => {
    const prototype = BillingController.prototype;
    const routes = Object.values(Object.getOwnPropertyDescriptors(prototype))
      .map((d) => d.value as object)
      .filter(
        (fn) =>
          fn !== BillingController && Reflect.hasMetadata(PATH_METADATA, fn),
      );
    expect(routes.length).toBe(53);
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, BillingController),
    ).toBeUndefined();
    for (const route of routes) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, route)).toBeUndefined();
      expect(Reflect.getMetadata(ROLES_KEY, route)).toBeDefined();
    }
  });
  it.each([
    { ...owner, status: 'pending' as const },
    { ...owner, userId: '' },
    { ...owner, roles: [] },
  ])('blocks invalid actor %# before repository access', async (actor) => {
    const { access, tx } = billingFixture();
    await expect(
      new GetTransactionLogByIdUseCase(access).execute(actor, 'txn'),
    ).rejects.toThrow(ForbiddenException);
    expect(tx.transactionLogs.findById).not.toHaveBeenCalled();
  });
  it.each([
    owner,
    { ...owner, permissions: staff.permissions },
    { ...staff, permissions: [] },
  ])(
    'requires both issuer role and grant %# even on direct calls',
    async (actor) => {
      const { access, transaction } = billingFixture();
      await expect(
        new CreateMembershipInvoiceUseCase(access).execute(actor, {
          amount: 20,
          membershipId: 'member',
          dueDate: '2030-01-01',
        }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        new GenerateServiceUsageInvoiceUseCase(access).execute(actor, {
          membershipId: 'member',
          userId: owner.userId,
          dueDate: new Date(),
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it('constrains invoice number and total before returning results', async () => {
    const { access, repo, tx } = billingFixture();
    await expect(
      new GetMembershipInvoiceByNumberUseCase(access).execute(owner, 'one'),
    ).rejects.toThrow(NotFoundException);
    expect(repo.findByInvoiceNumber).toHaveBeenCalledWith('one', owner.userId);
    tx.lockSource.mockResolvedValue(false);
    await expect(
      new GetTotalUnpaidAmountUseCase(access).execute(owner, 'member'),
    ).rejects.toThrow(NotFoundException);
    expect(repo.getTotalUnpaidAmount).not.toHaveBeenCalled();
  });
  it.each([
    owner,
    { ...staff, permissions: [] },
    { ...owner, roles: ['partner'], permissions: ['read:transactions'] },
  ])(
    'never aggregates another account without staff authority %#',
    async (actor) => {
      const { access, tx } = billingFixture();
      for (const UseCase of [
        GetTotalSpentUseCase,
        GetUserTransactionSummaryUseCase,
        GetUserTransactionsUseCase,
      ]) {
        await expect(
          new UseCase(access).execute(actor, 'other'),
        ).rejects.toThrow(NotFoundException);
      }
      expect(tx.transactionLogs.findByUserId).not.toHaveBeenCalled();
      expect(tx.transactionLogs.getTotalSpent).not.toHaveBeenCalled();
      expect(
        tx.transactionLogs.getUserTransactionSummary,
      ).not.toHaveBeenCalled();
    },
  );
  it('blocks unowned references before recording any transaction', async () => {
    const { access, tx } = billingFixture();
    tx.lockSource.mockResolvedValue(false);
    await expect(
      new CreateServicePaymentUseCase(access).execute(owner, {
        amount: 20,
        serviceRequestId: 'other',
      }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      new CreateWalletTopupUseCase(access).execute(owner, {
        amount: 20,
        paymentMethodId: 'other',
      }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      new CreateSubscriptionPaymentUseCase(access).execute(staff, {
        amount: 20,
        userId: 'owner',
        membershipId: 'other',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(tx.transactionLogs.create).not.toHaveBeenCalled();
    expect(tx.audit).not.toHaveBeenCalled();
  });
});
