import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  IBillingUnitOfWork,
  BillingTransaction,
  BillingSource,
  BILLING_UNIT_OF_WORK,
} from '../../../core/domain/billing/ports/billing.uow';
import {
  FINANCIAL_TRANSACTION_OPTIONS,
  TransactionOptions,
} from '../../../core/domain/shared/ports/base-unit-of-work.interface';
import { toPrismaTransactionOptions } from '../shared/prisma-transaction.helper';
import { PrismaServiceUsageRepository } from '../membership/prisma.repository';
import { PrismaRefundRepository } from './prisma-refund.repository';
import { PrismaDisputeRepository } from './prisma-dispute.repository';
import { PrismaTransactionLogRepository } from './prisma-transaction-log.repository';
import { PrismaMembershipInvoiceRepository } from './prisma-membership-invoice.repository';

class BillingRepositories {
  readonly refunds: PrismaRefundRepository;
  readonly disputes: PrismaDisputeRepository;
  readonly transactionLogs: PrismaTransactionLogRepository;
  readonly invoices: PrismaMembershipInvoiceRepository;
  constructor(protected readonly db: Prisma.TransactionClient) {
    this.refunds = new PrismaRefundRepository(db);
    this.disputes = new PrismaDisputeRepository(db);
    this.transactionLogs = new PrismaTransactionLogRepository(db);
    this.invoices = new PrismaMembershipInvoiceRepository(db);
  }
}

class PrismaBillingTransaction
  extends BillingRepositories
  implements BillingTransaction
{
  readonly usage: PrismaServiceUsageRepository;
  constructor(tx: Prisma.TransactionClient) {
    super(tx);
    this.usage = new PrismaServiceUsageRepository(tx);
  }

  async lockSource(kind: BillingSource, id: string, ownerId?: string) {
    // Only invoice staff may look up an unscoped membership. Every other source requires its payer.
    if (!id || (!ownerId && kind !== 'membership')) return false;
    const tables = {
      consultation: Prisma.sql`"ConsultationRequest"`,
      legal_opinion: Prisma.sql`"LegalOpinionRequest"`,
      service_request: Prisma.sql`"ServiceRequest"`,
      litigation_case: Prisma.sql`"LitigationCase"`,
    };
    const source =
      kind === 'membership'
        ? Prisma.sql`SELECT id FROM "Membership" WHERE id=${id} ${ownerId === undefined ? Prisma.empty : Prisma.sql`AND "userId"=${ownerId}`}`
        : kind === 'payment_method'
          ? Prisma.sql`SELECT id FROM "PaymentMethod" WHERE id=${id} AND "userId"=${ownerId} AND "isActive" AND "deletedAt" IS NULL AND "details"->'isVerified' = 'true'::jsonb AND COALESCE("details"->'failedAttempts', '0'::jsonb) IN ('0'::jsonb,'1'::jsonb,'2'::jsonb)`
          : Prisma.sql`SELECT id FROM ${tables[kind]} WHERE id=${id} AND "subscriberId"=${ownerId} AND "deletedAt" IS NULL`;
    const rows = await this.db.$queryRaw<{ id: string }[]>`${source} FOR SHARE`;
    return rows.length === 1;
  }

  async lockPayment(
    kind: 'transaction' | 'payment',
    id: string,
    ownerId: string,
  ) {
    const query =
      kind === 'transaction'
        ? Prisma.sql`SELECT status FROM "TransactionLog" WHERE id=${id} AND "userId"=${ownerId} AND type <> 'refund' FOR UPDATE`
        : Prisma.sql`SELECT p.status FROM "MembershipPayment" p JOIN "MembershipInvoice" i ON i.id=p."invoiceId"
 JOIN "Membership" m ON m.id=i."membershipId" WHERE p.id=${id} AND m."userId"=${ownerId} FOR SHARE OF p,i,m`;
    const rows = await this.db.$queryRaw<{ status: string }[]>(query);
    return rows[0]?.status ?? null;
  }
  async audit(userId: string, action: string, entityId: string) {
    await this.db.auditLog.create({ data: { userId, action, entityId } });
  }
}

@Injectable()
export class PrismaBillingUnitOfWork
  extends BillingRepositories
  implements IBillingUnitOfWork
{
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }
  async transaction<R>(
    work: (tx: BillingTransaction) => Promise<R>,
    options: TransactionOptions = FINANCIAL_TRANSACTION_OPTIONS,
  ): Promise<R> {
    try {
      return await this.prisma.$transaction(
        (tx) => work(new PrismaBillingTransaction(tx)),
        toPrismaTransactionOptions(options),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        const adapter = error.meta?.driverAdapterError;
        const cause = adapter instanceof Error ? adapter.cause : undefined;
        const code =
          cause && typeof cause === 'object' && 'originalCode' in cause
            ? cause.originalCode
            : error.meta?.code;
        if (
          error.code === 'P2034' ||
          error.code === 'P2025' ||
          (error.code === 'P2010' && (code === '40001' || code === '40P01'))
        )
          throw new ConflictException('Billing record changed concurrently');
      }
      throw error;
    }
  }
}
export { BILLING_UNIT_OF_WORK };
