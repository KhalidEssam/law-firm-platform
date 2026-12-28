import type { AuthorizationActor } from '../../src/core/application/auth/authorization-actor';
import type {
  BillingTransaction,
  IBillingUnitOfWork,
} from '../../src/core/domain/billing/ports/billing.uow';
import { BillingAccessPolicy } from '../../src/core/application/billing/policies/billing-access.policy';

export const owner: AuthorizationActor = {
  userId: 'owner',
  status: 'active',
  roles: ['user'],
  permissions: [],
};
export const staff: AuthorizationActor = {
  ...owner,
  userId: 'reviewer',
  roles: ['platform'],
  permissions: [
    'read:disputes',
    'update:disputes',
    'read:refunds',
    'approve:refunds',
    'process:refunds',
    'create:invoices',
    'read:invoices',
    'create:transactions',
    'read:transactions',
  ],
};

export function billingFixture() {
  const save = jest.fn((record: unknown) => Promise.resolve(record));
  const repo = {
    create: jest.fn(save),
    update: jest.fn(save),
    findById: jest.fn(),
    list: jest.fn(),
    count: jest.fn(),
    hasActiveDispute: jest.fn(),
    findByUserId: jest.fn(),
    getUserTransactionSummary: jest.fn(),
    getTotalSpent: jest.fn(),
    findByInvoiceNumber: jest.fn(),
    getTotalUnpaidAmount: jest.fn(),
  };
  const transactionLogs = {
    ...repo,
    create: jest.fn(save),
    update: jest.fn(save),
    findById: jest.fn(),
  };
  const tx = {
    refunds: repo,
    disputes: repo,
    invoices: repo,
    transactionLogs,
    lockSource: jest.fn().mockResolvedValue(true),
    lockPayment: jest.fn().mockResolvedValue('paid'),
    audit: jest.fn(),
  };
  const transaction = jest.fn(
    (work: (t: BillingTransaction) => Promise<unknown>) =>
      work(tx as unknown as BillingTransaction),
  );
  const uow = { ...tx, transaction };
  return {
    repo,
    tx,
    transaction,
    access: new BillingAccessPolicy(uow as unknown as IBillingUnitOfWork, {
      requireSettlement: jest.fn(),
      requireEntitlement: jest.fn(),
    }),
  };
}
