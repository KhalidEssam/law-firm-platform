import { Role, Permission } from '../../authorization/catalog';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  DateRangeQuery,
  PageQuery,
  PositiveIdPipe,
  QueryBoolean,
  DaysQuery,
  Identifier,
  OptionalField,
} from '../../common/request-validation';
import { units } from '../../core/domain/payments/amount';
import type { MembershipTier } from '../../core/domain/membership/entities/membership-tier.entity';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
// ============================================
// MEMBERSHIP CONTROLLER - COMPLETE
// interface/http/MembershipController.ts
// ============================================

import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { Public } from '../../auth/decorators/public.decorator';

// Use Cases
import {
  CreateMembershipUseCase,
  GetMembershipByIdUseCase,
  GetActiveMembershipByUserUseCase,
  CancelMembershipUseCase,
  RenewMembershipUseCase,
  ToggleAutoRenewUseCase,
  ApplyCouponUseCase,
  CheckQuotaUseCase,
  ConsumeQuotaUseCase,
  ListMembershipTiersUseCase,
  CreateMembershipTierUseCase,
  UpdateMembershipTierUseCase,
  DeleteMembershipTierUseCase,
  GetMembershipTierByIdUseCase,
  CreatePaymentUseCase,
  CompletePaymentUseCase,
} from '../../core/application/membership/use-cases/membership.use-cases';

// Tier Service Use Cases
import {
  CreateTierServiceUseCase,
  // GetTierServiceByIdUseCase,
  GetTierServicesByTierIdUseCase,
  UpdateTierServiceUseCase,
  DeleteTierServiceUseCase,
  CheckServiceQuotaUseCase,
} from '../../core/application/membership/use-cases/tier-service.use-cases';

// Service Usage Use Cases
import {
  RecordServiceUsageUseCase,
  GetServiceUsageHistoryUseCase,
  GetServiceUsageSummaryUseCase,
  CheckRemainingServiceQuotaUseCase,
  GetUnbilledUsageUseCase,
  MarkUsageAsBilledUseCase,
} from '../../core/application/membership/use-cases/service-usage.use-cases';

// Tier Change Use Cases
import {
  ChangeMembershipTierUseCase,
  UpgradeMembershipUseCase,
  DowngradeMembershipUseCase,
  GetMembershipChangeHistoryUseCase,
  GetTierChangeStatisticsUseCase,
} from '../../core/application/membership/use-cases/tier-change.use-cases';

// Lifecycle Use Cases
import {
  PauseMembershipUseCase,
  ResumeMembershipUseCase,
  GetExpiringMembershipsUseCase,
  ReactivateMembershipUseCase,
  CheckMembershipStatusUseCase,
} from '../../core/application/membership/use-cases/membership-lifecycle.use-cases';

// Admin Use Cases
import {
  ListMembershipsUseCase,
  GetMembershipStatisticsUseCase,
  GetTierDistributionUseCase,
} from '../../core/application/membership/use-cases/membership-admin.use-cases';

// DTOs
import {
  CreateMembershipDto,
  // CancelMembershipDto,
  RenewMembershipDto,
  ToggleAutoRenewDto,
  ApplyCouponDto,
  ConsumeQuotaDto,
  CreateMembershipTierDto,
  ListMembershipsQueryDto,
  ListTiersQueryDto,
  UpdateMembershipTierDto,
  // CreateCouponDto,
  // UpdateCouponDto,
  CreatePaymentDto,
  CompletePaymentDto,
  // ListMembershipsQueryDto,
  RecordMembershipUsageDto,
  AddTierServiceDto,
  EditTierServiceDto,
  BillMembershipUsageDto,
  TierSelectionDto,
  TierChangeRequestDto,
  PauseMembershipRequestDto,
  ResumeMembershipRequestDto,
  ReactivateMembershipRequestDto,
  // ListCouponsQueryDto,
  MembershipResponseDto,
  MembershipTierResponseDto,
  QuotaResponseDto,
  PaymentResponseDto,
  // CouponResponseDto,
  ApplyCouponResponseDto,
} from '../../core/application/membership/dto/index.dto';

import { QuotaResource } from '../../core/domain/membership/value-objects/quota-resource.vo';

class UsageQuery extends PageQuery {
  @ApiPropertyOptional() @OptionalField() @Identifier() serviceId?: string;
}
class ExpiringQuery extends DaysQuery {
  @ApiPropertyOptional()
  @OptionalField()
  @QueryBoolean()
  includeAutoRenew?: boolean;
}
interface PublicTierServiceResponseDto {
  serviceId: string;
  quotaPerMonth: number | null;
  quotaPerYear: number | null;
  rolloverUnused: boolean;
  discountPercent: number;
}
type PublicQuotaDto = Pick<
  PublicTierServiceResponseDto,
  'quotaPerMonth' | 'quotaPerYear' | 'rolloverUnused'
> & { isUnlimited: boolean };

@LocalGrants(true)
@Controller('memberships')
export class MembershipController {
  constructor(
    // Core membership use cases
    private readonly createMembership: CreateMembershipUseCase,
    private readonly getMembershipById: GetMembershipByIdUseCase,
    private readonly getActiveMembershipByUser: GetActiveMembershipByUserUseCase,
    private readonly cancelMembership: CancelMembershipUseCase,
    private readonly renewMembership: RenewMembershipUseCase,
    private readonly toggleAutoRenew: ToggleAutoRenewUseCase,
    private readonly applyCoupon: ApplyCouponUseCase,
    private readonly checkQuota: CheckQuotaUseCase,
    private readonly consumeQuota: ConsumeQuotaUseCase,
    private readonly listTiers: ListMembershipTiersUseCase,
    private readonly createTier: CreateMembershipTierUseCase,
    private readonly updateTier: UpdateMembershipTierUseCase,
    private readonly deleteTier: DeleteMembershipTierUseCase,
    private readonly getTierById: GetMembershipTierByIdUseCase,
    private readonly createPayment: CreatePaymentUseCase,
    private readonly completePayment: CompletePaymentUseCase,

    // Tier Service use cases
    private readonly createTierService: CreateTierServiceUseCase,
    // private readonly getTierServiceById: GetTierServiceByIdUseCase,
    private readonly getTierServicesByTierId: GetTierServicesByTierIdUseCase,
    private readonly updateTierService: UpdateTierServiceUseCase,
    private readonly deleteTierService: DeleteTierServiceUseCase,
    private readonly checkServiceQuota: CheckServiceQuotaUseCase,

    // Service Usage use cases
    private readonly recordServiceUsage: RecordServiceUsageUseCase,
    private readonly getServiceUsageHistory: GetServiceUsageHistoryUseCase,
    private readonly getServiceUsageSummary: GetServiceUsageSummaryUseCase,
    private readonly checkRemainingServiceQuota: CheckRemainingServiceQuotaUseCase,
    private readonly getUnbilledUsage: GetUnbilledUsageUseCase,
    private readonly markUsageAsBilled: MarkUsageAsBilledUseCase,

    // Tier Change use cases
    private readonly changeMembershipTier: ChangeMembershipTierUseCase,
    private readonly upgradeMembership: UpgradeMembershipUseCase,
    private readonly downgradeMembership: DowngradeMembershipUseCase,
    private readonly getMembershipChangeHistory: GetMembershipChangeHistoryUseCase,
    private readonly getTierChangeStatistics: GetTierChangeStatisticsUseCase,

    // Lifecycle use cases
    private readonly pauseMembership: PauseMembershipUseCase,
    private readonly resumeMembership: ResumeMembershipUseCase,
    private readonly getExpiringMemberships: GetExpiringMembershipsUseCase,
    private readonly reactivateMembership: ReactivateMembershipUseCase,
    private readonly checkMembershipStatus: CheckMembershipStatusUseCase,

    // Admin use cases
    private readonly listMemberships: ListMembershipsUseCase,
    private readonly getMembershipStatistics: GetMembershipStatisticsUseCase,
    private readonly getTierDistribution: GetTierDistributionUseCase,
  ) {}

  // ============================================
  // MEMBERSHIP ENDPOINTS
  // ============================================

  /**
   * Create a new membership
   * Accessible by: user, partner, platform, system admin
   */
  @Post()
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateMembershipDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.createMembership.execute(actor, dto);
    return {
      membership: this.mapMembershipToResponse(membership),
    };
  }

  /**
   * Get current user's active membership
   * Accessible by: user, partner, platform, system admin
   */
  @Get('me')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async getMyMembership(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ membership: MembershipResponseDto | null }> {
    const membership = await this.getActiveMembershipByUser.execute(actor);
    return {
      membership: membership ? this.mapMembershipToResponse(membership) : null,
    };
  }

  /**
   * Get user's active membership by user ID
   * Accessible by: system admin, platform
   */
  @Get('user/:userId')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_MEMBERSHIPS)
  async getByUserId(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ): Promise<{ membership: MembershipResponseDto | null }> {
    const membership = await this.getActiveMembershipByUser.execute(
      actor,
      userId,
    );
    return {
      membership: membership ? this.mapMembershipToResponse(membership) : null,
    };
  }

  /**
   * Cancel membership
   * Accessible by: owner, system admin
   */
  @Delete(':id')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    // @Body() dto: CancelMembershipDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.cancelMembership.execute(actor, id);
    return {
      membership: this.mapMembershipToResponse(membership),
    };
  }

  /**
   * Renew membership
   * Accessible by: owner, system admin
   */
  @Post(':id/renew')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async renew(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: RenewMembershipDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.renewMembership.execute(actor, {
      membershipId: id,
      durationInMonths: dto.durationInMonths,
    });
    return {
      membership: this.mapMembershipToResponse(membership),
    };
  }

  /**
   * Toggle auto-renew
   * Accessible by: owner, system admin
   */
  @Patch(':id/auto-renew')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  async toggleAutoRenewStatus(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: ToggleAutoRenewDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.toggleAutoRenew.execute(
      actor,
      id,
      dto.autoRenew,
    );
    return {
      membership: this.mapMembershipToResponse(membership),
    };
  }

  // ============================================
  // TIER ENDPOINTS
  // ============================================

  /**
   * List all tiers (Public)
   * Accessible by: everyone
   */
  @Public()
  @Get('tiers')
  async listAllTiers(
    @Query() query: ListTiersQueryDto,
  ): Promise<{ tiers: MembershipTierResponseDto[] }> {
    const tiers = await this.listTiers.execute();
    return {
      tiers: tiers
        .filter(
          (tier) =>
            (query.isActive === undefined ||
              query.isActive === tier.isActive) &&
            (query.billingCycle === undefined ||
              query.billingCycle === tier.billingCycle.value),
        )
        .map((tier) => this.mapTierToResponse(tier)),
    };
  }

  /**
   * Get tier by ID (Public)
   * Accessible by: everyone
   */
  @Public()
  @Get('tiers/:id')
  async getTier(
    @Param('id', PositiveIdPipe) id: number,
  ): Promise<{ tier: MembershipTierResponseDto }> {
    const tier = await this.getTierById.execute(id);
    return {
      tier: this.mapTierToResponse(tier),
    };
  }

  /**
   * Get membership by ID
   * Accessible by: system admin, platform
   */
  @Get(':id')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_MEMBERSHIPS)
  async getById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.getMembershipById.execute(actor, id);
    return {
      membership: this.mapMembershipToResponse(membership),
    };
  }

  /**
   * Create new tier
   * Accessible by: system admin only
   */
  @Post('tiers')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.CREATE_TIERS)
  @HttpCode(HttpStatus.CREATED)
  async createNewTier(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateMembershipTierDto,
  ): Promise<{ tier: MembershipTierResponseDto }> {
    const tier = await this.createTier.execute(actor, dto);
    return {
      tier: this.mapTierToResponse(tier),
    };
  }

  /**
   * Update tier
   * Accessible by: system admin only
   */
  @Put('tiers/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.UPDATE_TIERS)
  @HttpCode(HttpStatus.OK)
  async updateExistingTier(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', PositiveIdPipe) id: number,
    @Body() dto: UpdateMembershipTierDto,
  ): Promise<{ tier: MembershipTierResponseDto }> {
    const tier = await this.updateTier.execute(actor, id, dto);
    return {
      tier: this.mapTierToResponse(tier),
    };
  }

  /**
   * Delete tier (soft delete)
   * Accessible by: system admin only
   */
  @Delete('tiers/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.DELETE_TIERS)
  @HttpCode(HttpStatus.OK)
  async deleteTierById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', PositiveIdPipe) id: number,
  ): Promise<{ message: string }> {
    await this.deleteTier.execute(actor, id);
    return {
      message: 'Tier deleted successfully',
    };
  }

  // ============================================
  // COUPON ENDPOINTS
  // ============================================

  /**
   * Apply coupon to membership
   * Accessible by: owner, system admin
   */
  @Post(':id/coupons/apply')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async applyCouponCode(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: ApplyCouponDto,
  ): Promise<ApplyCouponResponseDto> {
    const result = await this.applyCoupon.execute(actor, id, dto.couponCode);
    return {
      redemptionId: result.redemptionId,
      currency: 'EGP',
      discountAmount: result.discountAmount,
      discountAmountMinor: String(units(result.discountAmount)),
      message: 'Coupon applied successfully',
    };
  }

  // ============================================
  // QUOTA ENDPOINTS
  // ============================================

  /**
   * Check quota for a resource
   * Accessible by: owner, system admin, platform
   */
  @Get(':id/quota/:resource')
  @Roles(Role.USER, Role.PARTNER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async checkResourceQuota(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Param('resource') resource: QuotaResource,
  ): Promise<{ quota: QuotaResponseDto }> {
    const quota = await this.checkQuota.execute(actor, id, resource);
    return { quota };
  }

  /**
   * Consume quota (internal use by other services)
   * Accessible by: system admin, platform
   */
  @Put(':id/quota/:resource/consume')
  @Roles(Role.PLATFORM, Role.SYSTEM_ADMIN)
  @Permissions(Permission.UPDATE_QUOTAS)
  @HttpCode(HttpStatus.OK)
  async consumeResourceQuota(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Param('resource') resource: QuotaResource,
    @Body() dto: ConsumeQuotaDto,
  ): Promise<{ message: string }> {
    await this.consumeQuota.execute(actor, id, resource, dto.amount);
    return {
      message: `Successfully consumed ${dto.amount} ${resource}`,
    };
  }

  // ============================================
  // PAYMENT ENDPOINTS
  // ============================================

  /**
   * Create payment for membership
   * Accessible by: owner, system admin
   */
  @Post(':id/payments')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createMembershipPayment(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: CreatePaymentDto,
  ): Promise<{ payment: PaymentResponseDto }> {
    const payment = await this.createPayment.execute(actor, membershipId, {
      invoiceId: dto.invoiceId,
      provider: dto.provider,
      amount: dto.amount,
      currency: dto.currency,
      metadata: dto.metadata,
    });
    return {
      payment: this.mapPaymentToResponse(payment),
    };
  }

  /**
   * Record payment completion (privileged staff only)
   * Accessible by: system admin, platform
   */
  @Post('payments/:paymentId/complete')
  @Roles(Role.PLATFORM, Role.SYSTEM_ADMIN)
  @Permissions(Permission.COMPLETE_MEMBERSHIP_PAYMENTS)
  @HttpCode(HttpStatus.OK)
  async completePaymentTransaction(
    @CurrentUser() actor: AuthorizationActor,
    @Param('paymentId') paymentId: string,
    @Body() dto: CompletePaymentDto,
  ): Promise<{ payment: PaymentResponseDto }> {
    const payment = await this.completePayment.execute(
      actor,
      paymentId,
      dto.providerTxnId,
    );
    return {
      payment: this.mapPaymentToResponse(payment),
    };
  }

  // ============================================
  // TIER SERVICE ENDPOINTS
  // ============================================

  /**
   * Create tier service
   * Accessible by: system admin only
   */
  @Post('tiers/:tierId/services')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.CREATE_TIER_SERVICES)
  @HttpCode(HttpStatus.CREATED)
  async createNewTierService(
    @CurrentUser() actor: AuthorizationActor,
    @Param('tierId', PositiveIdPipe) tierId: number,
    @Body() dto: AddTierServiceDto,
  ): Promise<{ tierService: any }> {
    const tierService = await this.createTierService.execute(actor, {
      ...dto,
      tierId,
    });
    return { tierService };
  }

  /**
   * Get tier services for a tier
   * Accessible by: everyone
   */
  @Public()
  @Get('tiers/:tierId/services')
  async getTierServices(
    @Param('tierId', PositiveIdPipe) tierId: number,
  ): Promise<{ tierServices: PublicTierServiceResponseDto[] }> {
    await this.getTierById.execute(tierId);
    const tierServices = await this.getTierServicesByTierId.execute(tierId);
    return {
      tierServices: tierServices.map(
        ({
          serviceId,
          quotaPerMonth,
          quotaPerYear,
          rolloverUnused,
          discountPercent,
        }) => ({
          serviceId,
          quotaPerMonth,
          quotaPerYear,
          rolloverUnused,
          discountPercent,
        }),
      ),
    };
  }

  /**
   * Update tier service
   * Accessible by: system admin only
   */
  @Put('tier-services/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.UPDATE_TIER_SERVICES)
  async updateTierServiceById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() dto: EditTierServiceDto,
  ): Promise<{ tierService: any }> {
    const tierService = await this.updateTierService.execute(actor, id, dto);
    return { tierService };
  }

  /**
   * Delete tier service
   * Accessible by: system admin only
   */
  @Delete('tier-services/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.DELETE_TIER_SERVICES)
  @HttpCode(HttpStatus.OK)
  async deleteTierServiceById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ): Promise<{ message: string }> {
    await this.deleteTierService.execute(actor, id);
    return { message: 'Tier service deleted successfully' };
  }

  /**
   * Check service quota for tier
   * Accessible by: everyone
   */
  @Public()
  @Get('tiers/:tierId/services/:serviceId/quota')
  async checkTierServiceQuota(
    @Param('tierId', PositiveIdPipe) tierId: number,
    @Param('serviceId') serviceId: string,
  ): Promise<{ quota: PublicQuotaDto | null }> {
    await this.getTierById.execute(tierId);
    const quota = await this.checkServiceQuota.execute(tierId, serviceId);
    return {
      quota: quota && {
        quotaPerMonth: quota.quotaPerMonth,
        quotaPerYear: quota.quotaPerYear,
        rolloverUnused: quota.rolloverUnused,
        isUnlimited: quota.isUnlimited,
      },
    };
  }

  // ============================================
  // SERVICE USAGE ENDPOINTS
  // ============================================

  /**
   * Record service usage
   * Accessible by: platform, system admin
   */
  @Post(':id/service-usage')
  @Roles(Role.PLATFORM, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CREATE_SERVICE_USAGE)
  @HttpCode(HttpStatus.CREATED)
  async recordUsage(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: RecordMembershipUsageDto,
  ): Promise<{ usage: any }> {
    const usage = await this.recordServiceUsage.execute(actor, {
      ...dto,
      membershipId,
    });
    return { usage };
  }

  /**
   * Get service usage history
   * Accessible by: owner, system admin
   */
  @Get(':id/service-usage')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  async getUsageHistory(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Query() query: UsageQuery,
  ): Promise<{ usage: any[] }> {
    const usage = await this.getServiceUsageHistory.execute(
      actor,
      membershipId,
      query,
    );
    return { usage };
  }

  /**
   * Get service usage summary
   * Accessible by: owner, system admin
   */
  @Get(':id/service-usage/summary')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  async getUsageSummary(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
  ): Promise<{ summary: any[] }> {
    const summary = await this.getServiceUsageSummary.execute(
      actor,
      membershipId,
    );
    return { summary };
  }

  /**
   * Check remaining service quota
   * Accessible by: owner, system admin, platform
   */
  @Get(':id/service-usage/:serviceId/remaining')
  @Roles(Role.USER, Role.PLATFORM, Role.SYSTEM_ADMIN)
  async checkRemainingQuota(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Param('serviceId') serviceId: string,
  ): Promise<{ quota: any }> {
    const quota = await this.checkRemainingServiceQuota.execute(
      actor,
      membershipId,
      serviceId,
    );
    return { quota };
  }

  /**
   * Get unbilled usage
   * Accessible by: system admin, platform
   */
  @Get(':id/service-usage/unbilled')
  @Roles(Role.PLATFORM, Role.SYSTEM_ADMIN)
  @Permissions(Permission.READ_MEMBERSHIPS)
  async getUnbilledServiceUsage(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
  ): Promise<{ usage: any[] }> {
    const usage = await this.getUnbilledUsage.execute(actor, membershipId);
    return { usage };
  }

  /**
   * Mark usage as billed
   * Accessible by: system admin, platform
   */
  @Patch('service-usage/:usageId/bill')
  @Roles(Role.PLATFORM, Role.SYSTEM_ADMIN)
  @Permissions(Permission.UPDATE_SERVICE_USAGE)
  async markAsBilled(
    @CurrentUser() actor: AuthorizationActor,
    @Param('usageId') usageId: string,
    @Body() dto: BillMembershipUsageDto,
  ): Promise<{ usage: any }> {
    const usage = await this.markUsageAsBilled.execute(
      actor,
      usageId,
      dto.amount,
      dto.currency || 'EGP',
    );
    return { usage };
  }

  // ============================================
  // TIER CHANGE ENDPOINTS
  // ============================================

  /**
   * Change membership tier (upgrade/downgrade)
   * Accessible by: owner, system admin
   */
  @Post(':id/change-tier')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async changeTier(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: TierChangeRequestDto,
  ): Promise<{ result: any }> {
    const result = await this.changeMembershipTier.execute(actor, {
      membershipId,
      newTierId: dto.newTierId,
      reason: dto.reason,
    });
    return { result };
  }

  /**
   * Upgrade membership
   * Accessible by: owner, system admin
   */
  @Post(':id/upgrade')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async upgrade(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: TierSelectionDto,
  ): Promise<{ result: any }> {
    const result = await this.upgradeMembership.execute(
      actor,
      membershipId,
      dto.newTierId,
    );
    return { result };
  }

  /**
   * Downgrade membership
   * Accessible by: owner, system admin
   */
  @Post(':id/downgrade')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async downgrade(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: TierSelectionDto,
  ): Promise<{ result: any }> {
    const result = await this.downgradeMembership.execute(
      actor,
      membershipId,
      dto.newTierId,
    );
    return { result };
  }

  /**
   * Get membership change history
   * Accessible by: owner, system admin
   */
  @Get(':id/change-history')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  async getChangeHistory(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Query() query: PageQuery,
  ): Promise<{ history: any[] }> {
    const history = await this.getMembershipChangeHistory.execute(
      actor,
      membershipId,
      query,
    );
    return { history };
  }

  // ============================================
  // LIFECYCLE ENDPOINTS
  // ============================================

  /**
   * Pause membership
   * Accessible by: owner, system admin
   */
  @Post(':id/pause')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async pause(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: PauseMembershipRequestDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.pauseMembership.execute(actor, {
      membershipId,
      reason: dto.reason,
      pauseUntil: dto.pauseUntil,
    });
    return { membership: this.mapMembershipToResponse(membership) };
  }

  /**
   * Resume membership
   * Accessible by: owner, system admin
   */
  @Post(':id/resume')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async resume(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: ResumeMembershipRequestDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.resumeMembership.execute(actor, {
      membershipId,
      extendEndDate: dto.extendEndDate,
    });
    return { membership: this.mapMembershipToResponse(membership) };
  }

  /**
   * Reactivate membership
   * Accessible by: owner, system admin
   */
  @Post(':id/reactivate')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  @HttpCode(HttpStatus.OK)
  async reactivate(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
    @Body() dto: ReactivateMembershipRequestDto,
  ): Promise<{ membership: MembershipResponseDto }> {
    const membership = await this.reactivateMembership.execute(
      actor,
      membershipId,
      dto.durationInMonths,
    );
    return { membership: this.mapMembershipToResponse(membership) };
  }

  /**
   * Check membership status
   * Accessible by: owner, system admin
   */
  @Get(':id/status')
  @Roles(Role.USER, Role.SYSTEM_ADMIN)
  async getMembershipStatus(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') membershipId: string,
  ): Promise<{ status: any }> {
    const status = await this.checkMembershipStatus.execute(
      actor,
      membershipId,
    );
    return { status };
  }

  // ============================================
  // ADMIN ENDPOINTS
  // ============================================

  /**
   * List all memberships (Admin)
   * Accessible by: system admin, platform
   */
  @Get('admin/list')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_MEMBERSHIPS)
  async listAllMemberships(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: ListMembershipsQueryDto,
  ): Promise<{ memberships: MembershipResponseDto[]; total: number }> {
    const result = await this.listMemberships.execute(actor, query);
    return {
      memberships: result.memberships.map((m) =>
        this.mapMembershipToResponse(m),
      ),
      total: result.total,
    };
  }

  /**
   * Get membership statistics (Admin)
   * Accessible by: system admin, platform
   */
  @Get('admin/statistics')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_STATISTICS)
  async getStatistics(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ statistics: any }> {
    const statistics = await this.getMembershipStatistics.execute(actor);
    return { statistics };
  }

  /**
   * Get tier distribution (Admin)
   * Accessible by: system admin, platform
   */
  @Get('admin/tier-distribution')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_STATISTICS)
  async tierDistribution(
    @CurrentUser() actor: AuthorizationActor,
  ): Promise<{ distribution: any[] }> {
    const distribution = await this.getTierDistribution.execute(actor);
    return { distribution };
  }

  /**
   * Get tier change statistics (Admin)
   * Accessible by: system admin, platform
   */
  @Get('admin/tier-change-stats')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_STATISTICS)
  async tierChangeStats(
    @CurrentUser() actor: AuthorizationActor,
    @Query() { startDate, endDate }: DateRangeQuery,
  ): Promise<{ stats: any }> {
    const stats = await this.getTierChangeStatistics.execute(
      actor,
      new Date(startDate),
      new Date(endDate),
    );
    return { stats };
  }

  /**
   * Get expiring memberships (Admin)
   * Accessible by: system admin, platform
   */
  @Get('admin/expiring')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @Permissions(Permission.READ_MEMBERSHIPS)
  async getExpiring(
    @CurrentUser() actor: AuthorizationActor,
    @Query() { days, includeAutoRenew }: ExpiringQuery,
  ): Promise<{ memberships: MembershipResponseDto[] }> {
    const memberships = await this.getExpiringMemberships.execute(actor, {
      days: days ?? 30,
      includeAutoRenew: includeAutoRenew ?? true,
    });
    return {
      memberships: memberships.map((m) => this.mapMembershipToResponse(m)),
    };
  }

  // ============================================
  // HELPER METHODS
  // ============================================

  private mapMembershipToResponse(membership: any): MembershipResponseDto {
    return {
      id: membership.id,
      userId: membership.userId,
      tierId: membership.tierId,
      startDate: membership.startDate,
      endDate: membership.endDate,
      isActive: membership.isActive,
      autoRenew: membership.autoRenew,
      createdAt: membership.createdAt,
      updatedAt: membership.updatedAt,
    };
  }

  private mapTierToResponse(tier: MembershipTier): MembershipTierResponseDto {
    const limit = (value: unknown) =>
      typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    return {
      id: tier.id,
      name: tier.name,
      nameAr: tier.nameAr ?? undefined,
      description: tier.description ?? undefined,
      descriptionAr: tier.descriptionAr ?? undefined,
      price: tier.price.amount,
      priceMinor: String(units(tier.price.amount)),
      currency: tier.price.currency,
      billingCycle: tier.billingCycle.value,
      quota: {
        consultationsPerMonth: limit(tier.quota.consultationsPerMonth),
        opinionsPerMonth: limit(tier.quota.opinionsPerMonth),
        servicesPerMonth: limit(tier.quota.servicesPerMonth),
        casesPerMonth: limit(tier.quota.casesPerMonth),
        callMinutesPerMonth: limit(tier.quota.callMinutesPerMonth),
      },
      benefits: tier.benefits.filter((item) => typeof item === 'string'),
      isActive: tier.isActive,
    };
  }

  private mapPaymentToResponse(payment: any): PaymentResponseDto {
    return {
      id: payment.id,
      invoiceId: payment.invoiceId,
      provider: payment.provider,
      providerTxnId: payment.providerTxnId,
      amount: payment.amount.amount,
      amountMinor: String(units(payment.amount.amount)),
      currency: payment.amount.currency,
      status: payment.status,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }
}
