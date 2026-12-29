import { Role, Permission } from '../../authorization/catalog';
import { DaysQuery, OptionalPeriod } from '../../common/request-validation';
import { compatibilityAmount } from '../../core/domain/payments/amount';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import type {
  MembershipInvoice,
  TransactionLog,
  Refund,
  Dispute,
} from '../../core/domain/billing/entities';
// ============================================
// BILLING CONTROLLER
// src/interface/http/billing.controller.ts
// ============================================

import {
  Controller,
  Get,
  Post,
  // Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  // Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
// import {
//   StrictRateLimit,
//   StandardRateLimit,
//   RelaxedRateLimit,
// } from '../../common/decorators/throttle.decorator';

// ============================================
// MEMBERSHIP INVOICE USE CASES
// ============================================
import {
  CreateMembershipInvoiceUseCase,
  GetMembershipInvoiceByIdUseCase,
  GetMembershipInvoiceByNumberUseCase,
  ListMembershipInvoicesUseCase,
  GetInvoicesByMembershipUseCase,
  MarkInvoicePaidUseCase,
  MarkInvoiceOverdueUseCase,
  CancelMembershipInvoiceUseCase,
  GetOverdueInvoicesUseCase,
  GetInvoicesDueSoonUseCase,
  GetUnpaidInvoicesByMembershipUseCase,
} from '../../core/application/billing/use-cases/membership-invoice.use-cases';

// ============================================
// TRANSACTION LOG USE CASES
// ============================================
import {
  CreateSubscriptionPaymentUseCase,
  CreateWalletTopupUseCase,
  CreateServicePaymentUseCase,
  GetTransactionLogByIdUseCase,
  GetTransactionByReferenceUseCase,
  ListTransactionLogsUseCase,
  GetUserTransactionsUseCase,
  MarkTransactionPaidUseCase,
  MarkTransactionFailedUseCase,
  MarkTransactionRefundedUseCase,
  GetUserTransactionSummaryUseCase,
  GetPendingTransactionsUseCase,
  GetFailedTransactionsUseCase,
} from '../../core/application/billing/use-cases/transaction-log.use-cases';

// ============================================
// REFUND USE CASES
// ============================================
import {
  RequestRefundUseCase,
  GetRefundByIdUseCase,
  ListRefundsUseCase,
  GetUserRefundsUseCase,
  ApproveRefundUseCase,
  RejectRefundUseCase,
  ProcessRefundUseCase,
  GetPendingRefundsUseCase,
  GetApprovedRefundsUseCase,
  GetRefundStatisticsUseCase,
  GetTotalRefundedAmountUseCase,
  GetPendingRefundAmountUseCase,
} from '../../core/application/billing/use-cases/refund.use-cases';

// ============================================
// DISPUTE USE CASES
// ============================================
import {
  CreateDisputeUseCase,
  GetDisputeByIdUseCase,
  ListDisputesUseCase,
  GetUserDisputesUseCase,
  StartDisputeReviewUseCase,
  EscalateDisputeUseCase,
  ResolveDisputeUseCase,
  CloseDisputeUseCase,
  UpdateDisputePriorityUseCase,
  AddDisputeEvidenceUseCase,
  GetOpenDisputesUseCase,
  GetActiveDisputesUseCase,
  GetEscalatedDisputesUseCase,
  GetHighPriorityDisputesUseCase,
  GetDisputesRequiringAttentionUseCase,
  GetDisputeStatisticsUseCase,
} from '../../core/application/billing/use-cases/dispute.use-cases';

// ============================================
// DTOs
// ============================================
import {
  CreateMembershipInvoiceDto,
  ListMembershipInvoicesQueryDto,
  MembershipInvoiceResponseDto,
  MembershipInvoiceListResponseDto,
} from '../../core/application/billing/dto/membership-invoice.dto';

import {
  CreateSubscriptionPaymentDto,
  CreateWalletTopupDto,
  CreateServicePaymentDto,
  ListTransactionLogsQueryDto,
  TransactionLogResponseDto,
  TransactionLogListResponseDto,
  TransactionSummaryResponseDto,
} from '../../core/application/billing/dto/transaction-log.dto';

import {
  RequestRefundDto,
  ReviewRefundDto,
  ProcessRefundDto,
  ListRefundsQueryDto,
  RefundResponseDto,
  RefundListResponseDto,
  RefundStatisticsResponseDto,
} from '../../core/application/billing/dto/refund.dto';

import {
  CreateDisputeDto,
  EscalateDisputeDto,
  ResolveDisputeDto,
  UpdateDisputePriorityDto,
  AddDisputeEvidenceDto,
  ListDisputesQueryDto,
  DisputeResponseDto,
  DisputeListResponseDto,
  DisputeStatisticsResponseDto,
} from '../../core/application/billing/dto/dispute.dto';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';

@LocalGrants(true)
@Controller('billing')
export class BillingController {
  constructor(
    // Invoice use cases
    private readonly createInvoiceUseCase: CreateMembershipInvoiceUseCase,
    private readonly getInvoiceByIdUseCase: GetMembershipInvoiceByIdUseCase,
    private readonly getInvoiceByNumberUseCase: GetMembershipInvoiceByNumberUseCase,
    private readonly listInvoicesUseCase: ListMembershipInvoicesUseCase,
    private readonly getInvoicesByMembershipUseCase: GetInvoicesByMembershipUseCase,
    private readonly markInvoicePaidUseCase: MarkInvoicePaidUseCase,
    private readonly markInvoiceOverdueUseCase: MarkInvoiceOverdueUseCase,
    private readonly cancelInvoiceUseCase: CancelMembershipInvoiceUseCase,
    private readonly getOverdueInvoicesUseCase: GetOverdueInvoicesUseCase,
    private readonly getInvoicesDueSoonUseCase: GetInvoicesDueSoonUseCase,
    private readonly getUnpaidInvoicesByMembershipUseCase: GetUnpaidInvoicesByMembershipUseCase,
    // Transaction use cases
    private readonly createSubscriptionPaymentUseCase: CreateSubscriptionPaymentUseCase,
    private readonly createWalletTopupUseCase: CreateWalletTopupUseCase,
    private readonly createServicePaymentUseCase: CreateServicePaymentUseCase,
    private readonly getTransactionByIdUseCase: GetTransactionLogByIdUseCase,
    private readonly getTransactionByReferenceUseCase: GetTransactionByReferenceUseCase,
    private readonly listTransactionsUseCase: ListTransactionLogsUseCase,
    private readonly getUserTransactionsUseCase: GetUserTransactionsUseCase,
    private readonly markTransactionPaidUseCase: MarkTransactionPaidUseCase,
    private readonly markTransactionFailedUseCase: MarkTransactionFailedUseCase,
    private readonly markTransactionRefundedUseCase: MarkTransactionRefundedUseCase,
    private readonly getUserTransactionSummaryUseCase: GetUserTransactionSummaryUseCase,
    private readonly getPendingTransactionsUseCase: GetPendingTransactionsUseCase,
    private readonly getFailedTransactionsUseCase: GetFailedTransactionsUseCase,
    // Refund use cases
    private readonly requestRefundUseCase: RequestRefundUseCase,
    private readonly getRefundByIdUseCase: GetRefundByIdUseCase,
    private readonly listRefundsUseCase: ListRefundsUseCase,
    private readonly getUserRefundsUseCase: GetUserRefundsUseCase,
    private readonly approveRefundUseCase: ApproveRefundUseCase,
    private readonly rejectRefundUseCase: RejectRefundUseCase,
    private readonly processRefundUseCase: ProcessRefundUseCase,
    private readonly getPendingRefundsUseCase: GetPendingRefundsUseCase,
    private readonly getApprovedRefundsUseCase: GetApprovedRefundsUseCase,
    private readonly getRefundStatisticsUseCase: GetRefundStatisticsUseCase,
    private readonly getTotalRefundedAmountUseCase: GetTotalRefundedAmountUseCase,
    private readonly getPendingRefundAmountUseCase: GetPendingRefundAmountUseCase,
    // Dispute use cases
    private readonly createDisputeUseCase: CreateDisputeUseCase,
    private readonly getDisputeByIdUseCase: GetDisputeByIdUseCase,
    private readonly listDisputesUseCase: ListDisputesUseCase,
    private readonly getUserDisputesUseCase: GetUserDisputesUseCase,
    private readonly startDisputeReviewUseCase: StartDisputeReviewUseCase,
    private readonly escalateDisputeUseCase: EscalateDisputeUseCase,
    private readonly resolveDisputeUseCase: ResolveDisputeUseCase,
    private readonly closeDisputeUseCase: CloseDisputeUseCase,
    private readonly updateDisputePriorityUseCase: UpdateDisputePriorityUseCase,
    private readonly addDisputeEvidenceUseCase: AddDisputeEvidenceUseCase,
    private readonly getOpenDisputesUseCase: GetOpenDisputesUseCase,
    private readonly getActiveDisputesUseCase: GetActiveDisputesUseCase,
    private readonly getEscalatedDisputesUseCase: GetEscalatedDisputesUseCase,
    private readonly getHighPriorityDisputesUseCase: GetHighPriorityDisputesUseCase,
    private readonly getDisputesRequiringAttentionUseCase: GetDisputesRequiringAttentionUseCase,
    private readonly getDisputeStatisticsUseCase: GetDisputeStatisticsUseCase,
  ) {}

  // ============================================
  // INVOICE ENDPOINTS
  // ============================================

  @Post('invoices')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.CREATE_INVOICES)
  @HttpCode(HttpStatus.CREATED)
  async createMembershipInvoice(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateMembershipInvoiceDto,
  ): Promise<{ invoice: MembershipInvoiceResponseDto }> {
    const invoice = await this.createInvoiceUseCase.execute(actor, dto);
    return { invoice: this.mapInvoiceToResponse(invoice) };
  }

  @Get('invoices')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_INVOICES)
  async listMembershipInvoices(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: ListMembershipInvoicesQueryDto,
  ): Promise<MembershipInvoiceListResponseDto> {
    const result = await this.listInvoicesUseCase.execute(actor, query);
    return {
      invoices: result.invoices.map((inv) => this.mapInvoiceToResponse(inv)),
      total: result.total,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    };
  }

  @Get('invoices/overdue')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_INVOICES)
  async getOverdueInvoicesList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{
    invoices: MembershipInvoiceResponseDto[];
  }> {
    const invoices = await this.getOverdueInvoicesUseCase.execute(actor);
    return { invoices: invoices.map((inv) => this.mapInvoiceToResponse(inv)) };
  }

  @Get('invoices/due-soon')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_INVOICES)
  async getInvoicesDueSoonList(
    @CurrentUser() actor: AuthorizationActor,
    @Query() { days }: DaysQuery,
  ): Promise<{ invoices: MembershipInvoiceResponseDto[] }> {
    const invoices = await this.getInvoicesDueSoonUseCase.execute(
      actor,
      days ?? 7,
    );
    return { invoices: invoices.map((inv) => this.mapInvoiceToResponse(inv)) };
  }

  @Get('invoices/number/:invoiceNumber')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getInvoiceByInvoiceNumber(
    @CurrentUser() actor: AuthorizationActor,
    @Param('invoiceNumber') invoiceNumber: string,
  ): Promise<{ invoice: MembershipInvoiceResponseDto }> {
    const invoice = await this.getInvoiceByNumberUseCase.execute(
      actor,
      invoiceNumber,
    );
    return { invoice: this.mapInvoiceToResponse(invoice) };
  }

  @Get('invoices/membership/:membershipId')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getInvoicesForMembership(
    @CurrentUser() actor: AuthorizationActor,
    @Param('membershipId') membershipId: string,
  ): Promise<{ invoices: MembershipInvoiceResponseDto[] }> {
    const invoices = await this.getInvoicesByMembershipUseCase.execute(
      actor,
      membershipId,
    );
    return { invoices: invoices.map((inv) => this.mapInvoiceToResponse(inv)) };
  }

  @Get('invoices/membership/:membershipId/unpaid')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getUnpaidInvoicesForMembership(
    @CurrentUser() actor: AuthorizationActor,
    @Param('membershipId') membershipId: string,
  ): Promise<{
    invoices: MembershipInvoiceResponseDto[];
    totalUnpaid: number | null;
    currency: string | null;
    byCurrency: { currency: string; amountMinor: string }[];
  }> {
    const invoices = await this.getUnpaidInvoicesByMembershipUseCase.execute(
      actor,
      membershipId,
    );
    const totals = new Map<string, bigint>();
    for (const { amount } of invoices)
      totals.set(
        amount.currency,
        (totals.get(amount.currency) ?? 0n) + amount.amountMinor,
      );
    const byCurrency = [...totals].map(([currency, n]) => ({
      currency,
      amountMinor: String(n),
    }));
    return {
      invoices: invoices.map((inv) => this.mapInvoiceToResponse(inv)),
      byCurrency,
      currency: byCurrency.length === 1 ? byCurrency[0].currency : null,
      totalUnpaid:
        byCurrency.length > 1
          ? null
          : compatibilityAmount(BigInt(byCurrency[0]?.amountMinor ?? 0)),
    };
  }

  @Get('invoices/:id')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getInvoiceById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ invoice: MembershipInvoiceResponseDto }> {
    const invoice = await this.getInvoiceByIdUseCase.execute(actor, id);
    return { invoice: this.mapInvoiceToResponse(invoice) };
  }

  @Patch('invoices/:id/paid')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.SETTLE_INVOICES)
  async markInvoiceAsPaid(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ invoice: MembershipInvoiceResponseDto }> {
    const invoice = await this.markInvoicePaidUseCase.execute(actor, id);
    return { invoice: this.mapInvoiceToResponse(invoice) };
  }

  @Patch('invoices/:id/overdue')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_INVOICES)
  async markInvoiceAsOverdue(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ invoice: MembershipInvoiceResponseDto }> {
    const invoice = await this.markInvoiceOverdueUseCase.execute(actor, id);
    return { invoice: this.mapInvoiceToResponse(invoice) };
  }

  @Delete('invoices/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.DELETE_INVOICES)
  async cancelMembershipInvoice(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ invoice: MembershipInvoiceResponseDto }> {
    const invoice = await this.cancelInvoiceUseCase.execute(actor, id);
    return { invoice: this.mapInvoiceToResponse(invoice) };
  }

  // ============================================
  // TRANSACTION ENDPOINTS
  // ============================================

  @Post('transactions/subscription')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.CREATE_TRANSACTIONS)
  @HttpCode(HttpStatus.CREATED)
  async createSubscription(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateSubscriptionPaymentDto,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.createSubscriptionPaymentUseCase.execute(
      actor,
      dto,
    );
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Post('transactions/wallet-topup')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createTopup(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateWalletTopupDto,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.createWalletTopupUseCase.execute(actor, dto);
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Post('transactions/service-payment')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createServicePmt(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateServicePaymentDto,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.createServicePaymentUseCase.execute(
      actor,
      dto,
    );
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Get('transactions')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_TRANSACTIONS)
  async listAllTransactions(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: ListTransactionLogsQueryDto,
  ): Promise<TransactionLogListResponseDto> {
    const result = await this.listTransactionsUseCase.execute(actor, query);
    return {
      transactions: result.transactions.map((txn) =>
        this.mapTransactionToResponse(txn),
      ),
      total: result.total,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    };
  }

  @Get('transactions/pending')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_TRANSACTIONS)
  async getPendingTransactionsList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{
    transactions: TransactionLogResponseDto[];
  }> {
    const transactions =
      await this.getPendingTransactionsUseCase.execute(actor);
    return {
      transactions: transactions.map((txn) =>
        this.mapTransactionToResponse(txn),
      ),
    };
  }

  @Get('transactions/failed')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_TRANSACTIONS)
  async getFailedTransactionsList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{
    transactions: TransactionLogResponseDto[];
  }> {
    const transactions = await this.getFailedTransactionsUseCase.execute(actor);
    return {
      transactions: transactions.map((txn) =>
        this.mapTransactionToResponse(txn),
      ),
    };
  }

  @Get('transactions/reference/:reference')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_TRANSACTIONS)
  async getTransactionByRef(
    @CurrentUser() actor: AuthorizationActor,
    @Param('reference') reference: string,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.getTransactionByReferenceUseCase.execute(
      actor,
      reference,
    );
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Get('transactions/user/:userId')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getUserTransactionsList(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ): Promise<{ transactions: TransactionLogResponseDto[] }> {
    const transactions = await this.getUserTransactionsUseCase.execute(
      actor,
      userId,
    );
    return {
      transactions: transactions.map((txn) =>
        this.mapTransactionToResponse(txn),
      ),
    };
  }

  @Get('transactions/user/:userId/summary')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getUserSummary(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ): Promise<{ summary: TransactionSummaryResponseDto }> {
    const summary = await this.getUserTransactionSummaryUseCase.execute(
      actor,
      userId,
    );
    return { summary };
  }

  @Get('transactions/user/:userId/total-spent')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getUserTotalSpent(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ) {
    const summary = await this.getUserTransactionSummaryUseCase.execute(
      actor,
      userId,
    );
    return {
      totalSpent: summary.totalDebits,
      currency: summary.currency,
      byCurrency: summary.byCurrency.map((x) => ({
        currency: x.currency,
        amountMinor: x.debitsMinor,
      })),
    };
  }

  @Get('transactions/:id')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getTransaction(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.getTransactionByIdUseCase.execute(actor, id);
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Patch('transactions/:id/paid')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.SETTLE_TRANSACTIONS)
  async markTransactionAsPaid(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.markTransactionPaidUseCase.execute(
      actor,
      id,
    );
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Patch('transactions/:id/failed')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_TRANSACTIONS)
  async markTransactionAsFailed(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.markTransactionFailedUseCase.execute(
      actor,
      id,
    );
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  @Patch('transactions/:id/refunded')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.REFUND_TRANSACTIONS)
  async markTransactionAsRefunded(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ transaction: TransactionLogResponseDto }> {
    const transaction = await this.markTransactionRefundedUseCase.execute(
      actor,
      id,
    );
    return { transaction: this.mapTransactionToResponse(transaction) };
  }

  // ============================================
  // REFUND ENDPOINTS
  // ============================================

  @Post('refunds')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async requestNewRefund(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: RequestRefundDto,
  ): Promise<{ refund: RefundResponseDto }> {
    const refund = await this.requestRefundUseCase.execute(actor, dto);
    return { refund: this.mapRefundToResponse(refund) };
  }

  @Get('refunds')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_REFUNDS)
  async listAllRefunds(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: ListRefundsQueryDto,
  ): Promise<RefundListResponseDto> {
    const result = await this.listRefundsUseCase.execute(actor, query);
    return {
      refunds: result.refunds.map((r) => this.mapRefundToResponse(r)),
      total: result.total,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    };
  }

  @Get('refunds/pending')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_REFUNDS)
  async getPendingRefundsList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ refunds: RefundResponseDto[] }> {
    const refunds = await this.getPendingRefundsUseCase.execute(actor);
    return { refunds: refunds.map((r) => this.mapRefundToResponse(r)) };
  }

  @Get('refunds/approved')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_REFUNDS)
  async getApprovedRefundsList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ refunds: RefundResponseDto[] }> {
    const refunds = await this.getApprovedRefundsUseCase.execute(actor);
    return { refunds: refunds.map((r) => this.mapRefundToResponse(r)) };
  }

  @Get('refunds/statistics')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_REFUNDS)
  async getRefundStats(
    @CurrentUser() actor: AuthorizationActor,
    @Query() { fromDate, toDate }: OptionalPeriod,
  ): Promise<{ statistics: RefundStatisticsResponseDto }> {
    const statistics = await this.getRefundStatisticsUseCase.execute(
      actor,
      fromDate ? new Date(fromDate) : undefined,
      toDate ? new Date(toDate) : undefined,
    );
    return { statistics };
  }

  @Get('refunds/total-refunded')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_REFUNDS)
  async getTotalRefunded(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ totalRefunded: number; currency: string }> {
    const totalRefunded =
      await this.getTotalRefundedAmountUseCase.execute(actor);
    return { totalRefunded, currency: 'EGP' };
  }

  @Get('refunds/pending-amount')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_REFUNDS)
  async getPendingAmount(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ pendingAmount: number; currency: string }> {
    const pendingAmount =
      await this.getPendingRefundAmountUseCase.execute(actor);
    return { pendingAmount, currency: 'EGP' };
  }

  @Get('refunds/user/:userId')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getUserRefundsList(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ): Promise<{ refunds: RefundResponseDto[] }> {
    const refunds = await this.getUserRefundsUseCase.execute(actor, userId);
    return { refunds: refunds.map((r) => this.mapRefundToResponse(r)) };
  }

  @Get('refunds/:id')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getRefund(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ refund: RefundResponseDto }> {
    const refund = await this.getRefundByIdUseCase.execute(actor, id);
    return { refund: this.mapRefundToResponse(refund) };
  }

  @Patch('refunds/:id/approve')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.APPROVE_REFUNDS)
  async approveRefundRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: ReviewRefundDto,
  ): Promise<{ refund: RefundResponseDto }> {
    const refund = await this.approveRefundUseCase.execute(actor, id, dto);
    return { refund: this.mapRefundToResponse(refund) };
  }

  @Patch('refunds/:id/reject')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.APPROVE_REFUNDS)
  async rejectRefundRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: ReviewRefundDto,
  ): Promise<{ refund: RefundResponseDto }> {
    const refund = await this.rejectRefundUseCase.execute(actor, id, dto);
    return { refund: this.mapRefundToResponse(refund) };
  }

  @Patch('refunds/:id/process')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.PROCESS_REFUNDS)
  async processRefundRequest(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: ProcessRefundDto,
  ): Promise<{ refund: RefundResponseDto }> {
    const refund = await this.processRefundUseCase.execute(actor, id, dto);
    return { refund: this.mapRefundToResponse(refund) };
  }

  // ============================================
  // DISPUTE ENDPOINTS
  // ============================================

  @Post('disputes')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createNewDispute(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateDisputeDto,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.createDisputeUseCase.execute(actor, dto);
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Get('disputes')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async listAllDisputes(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: ListDisputesQueryDto,
  ): Promise<DisputeListResponseDto> {
    const result = await this.listDisputesUseCase.execute(actor, query);
    return {
      disputes: result.disputes.map((d) => this.mapDisputeToResponse(d)),
      total: result.total,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    };
  }

  @Get('disputes/open')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async getOpenDisputesList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ disputes: DisputeResponseDto[] }> {
    const disputes = await this.getOpenDisputesUseCase.execute(actor);
    return { disputes: disputes.map((d) => this.mapDisputeToResponse(d)) };
  }

  @Get('disputes/active')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async getActiveDisputesList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ disputes: DisputeResponseDto[] }> {
    const disputes = await this.getActiveDisputesUseCase.execute(actor);
    return { disputes: disputes.map((d) => this.mapDisputeToResponse(d)) };
  }

  @Get('disputes/escalated')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async getEscalatedDisputesList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{
    disputes: DisputeResponseDto[];
  }> {
    const disputes = await this.getEscalatedDisputesUseCase.execute(actor);
    return { disputes: disputes.map((d) => this.mapDisputeToResponse(d)) };
  }

  @Get('disputes/high-priority')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async getHighPriorityDisputesList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{
    disputes: DisputeResponseDto[];
  }> {
    const disputes = await this.getHighPriorityDisputesUseCase.execute(actor);
    return { disputes: disputes.map((d) => this.mapDisputeToResponse(d)) };
  }

  @Get('disputes/requiring-attention')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async getDisputesRequiringAttentionList(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{
    disputes: DisputeResponseDto[];
  }> {
    const disputes =
      await this.getDisputesRequiringAttentionUseCase.execute(actor);
    return { disputes: disputes.map((d) => this.mapDisputeToResponse(d)) };
  }

  @Get('disputes/statistics')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_DISPUTES)
  async getDisputeStats(
    @CurrentUser() actor: AuthorizationActor,
    @Query() { fromDate, toDate }: OptionalPeriod,
  ): Promise<{ statistics: DisputeStatisticsResponseDto }> {
    const statistics = await this.getDisputeStatisticsUseCase.execute(
      actor,
      fromDate ? new Date(fromDate) : undefined,
      toDate ? new Date(toDate) : undefined,
    );
    return { statistics };
  }

  @Get('disputes/user/:userId')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getUserDisputesList(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ): Promise<{ disputes: DisputeResponseDto[] }> {
    const disputes = await this.getUserDisputesUseCase.execute(actor, userId);
    return { disputes: disputes.map((d) => this.mapDisputeToResponse(d)) };
  }

  @Get('disputes/:id')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getDispute(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.getDisputeByIdUseCase.execute(actor, id);
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Patch('disputes/:id/review')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_DISPUTES)
  async startReview(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.startDisputeReviewUseCase.execute(actor, id);
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Patch('disputes/:id/escalate')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_DISPUTES)
  async escalate(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: EscalateDisputeDto,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.escalateDisputeUseCase.execute(actor, id, dto);
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Patch('disputes/:id/resolve')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_DISPUTES)
  async resolve(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: ResolveDisputeDto,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.resolveDisputeUseCase.execute(actor, id, dto);
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Patch('disputes/:id/close')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_DISPUTES)
  async close(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.closeDisputeUseCase.execute(actor, id);
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Patch('disputes/:id/priority')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.UPDATE_DISPUTES)
  async updatePriority(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: UpdateDisputePriorityDto,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.updateDisputePriorityUseCase.execute(
      actor,
      id,
      dto,
    );
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  @Patch('disputes/:id/evidence')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async addEvidence(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: AddDisputeEvidenceDto,
  ): Promise<{ dispute: DisputeResponseDto }> {
    const dispute = await this.addDisputeEvidenceUseCase.execute(
      actor,
      id,
      dto,
    );
    return { dispute: this.mapDisputeToResponse(dispute) };
  }

  // ============================================
  // HELPER METHODS
  // ============================================

  private mapInvoiceToResponse(
    invoice: MembershipInvoice,
  ): MembershipInvoiceResponseDto {
    return {
      id: invoice.id,
      membershipId: invoice.membershipId,
      invoiceNumber: invoice.invoiceNumber,
      amount: invoice.amount.amount,
      amountMinor: String(invoice.amount.amountMinor),
      currency: invoice.amount.currency,
      dueDate: invoice.dueDate.toISOString(),
      status: invoice.status.getValue(),
      isOverdue: invoice.isOverdue(),
      daysUntilDue: invoice.getDaysUntilDue(),
      createdAt: invoice.createdAt.toISOString(),
      updatedAt: invoice.updatedAt.toISOString(),
    };
  }

  private mapTransactionToResponse(
    transaction: TransactionLog,
  ): TransactionLogResponseDto {
    return {
      id: transaction.id,
      userId: transaction.userId,
      type: transaction.type.getValue(),
      amount: transaction.amount.amount,
      amountMinor: String(transaction.amount.amountMinor),
      currency: transaction.amount.currency,
      status: transaction.status.getValue(),
      reference: transaction.reference,
      metadata: transaction.metadata,
      isCredit: transaction.isCredit(),
      isDebit: transaction.isDebit(),
      createdAt: transaction.createdAt.toISOString(),
    };
  }

  private mapRefundToResponse(refund: Refund): RefundResponseDto {
    return {
      id: refund.id,
      stage: refund.stage,
      amountMinor: refund.amountMinor,
      userId: refund.userId,
      transactionLogId: refund.transactionLogId,
      paymentId: refund.paymentId,
      amount: refund.amount.amount,
      currency: refund.amount.currency,
      reason: refund.reason,
      status: refund.status.getValue(),
      reviewedBy: refund.reviewedBy,
      reviewedAt: refund.reviewedAt?.toISOString(),
      reviewNotes: refund.reviewNotes,
      processedAt: refund.processedAt?.toISOString(),
      refundReference: refund.refundReference,
      createdAt: refund.createdAt.toISOString(),
      updatedAt: refund.updatedAt.toISOString(),
    };
  }

  private mapDisputeToResponse(dispute: Dispute): DisputeResponseDto {
    return {
      id: dispute.id,
      userId: dispute.userId,
      consultationId: dispute.consultationId,
      legalOpinionId: dispute.legalOpinionId,
      serviceRequestId: dispute.serviceRequestId,
      litigationCaseId: dispute.litigationCaseId,
      reason: dispute.reason,
      description: dispute.description,
      evidence: dispute.evidence,
      status: dispute.status.getValue(),
      priority: dispute.priority.getValue(),
      resolution: dispute.resolution,
      resolvedBy: dispute.resolvedBy,
      resolvedAt: dispute.resolvedAt?.toISOString(),
      escalatedAt: dispute.escalatedAt?.toISOString(),
      escalatedTo: dispute.escalatedTo,
      relatedEntityType: dispute.getRelatedEntityType() ?? undefined,
      relatedEntityId: dispute.getRelatedEntityId() ?? undefined,
      ageInDays: dispute.getAgeInDays(),
      createdAt: dispute.createdAt.toISOString(),
      updatedAt: dispute.updatedAt.toISOString(),
    };
  }
}
