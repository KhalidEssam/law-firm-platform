import type { IBaseUnitOfWork } from '../../shared/ports/base-unit-of-work.interface';
import type { IRefundRepository } from './refund.repository';
import type { IDisputeRepository } from './dispute.repository';
import type { ITransactionLogRepository } from './transaction-log.repository';
import type { IMembershipInvoiceRepository } from './membership-invoice.repository';
import type { IServiceUsageRepository } from '../../membership/repositories/service-usage.repository';

export type Matter =
  | 'consultation'
  | 'legal_opinion'
  | 'service_request'
  | 'litigation_case';
export type BillingSource = Matter | 'membership' | 'payment_method';

export interface BillingRepositories {
  readonly refunds: IRefundRepository;
  readonly disputes: IDisputeRepository;
  readonly transactionLogs: ITransactionLogRepository;
  readonly invoices: IMembershipInvoiceRepository;
}
export interface BillingTransaction extends BillingRepositories {
  readonly usage: Pick<
    IServiceUsageRepository,
    'getUnbilledUsage' | 'markAsBilled'
  >;
  // Keep the source stable until the write and audit entry commit together.
  lockSource(
    kind: BillingSource,
    id: string,
    ownerId?: string,
  ): Promise<boolean>;
  lockPayment(
    kind: 'transaction' | 'payment',
    id: string,
    ownerId: string,
  ): Promise<string | null>;
  audit(userId: string, action: string, entityId: string): Promise<void>;
}
export interface IBillingUnitOfWork
  extends BillingRepositories,
    IBaseUnitOfWork<BillingTransaction> {}
export const BILLING_UNIT_OF_WORK = Symbol('IBillingUnitOfWork');
