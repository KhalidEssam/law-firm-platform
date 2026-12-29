import { Role, Permission } from '../../authorization/catalog';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
// src/interface/http/sla.controller.ts

import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  ParseEnumPipe,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';

import {
  CreateSLAPolicyUseCase,
  UpdateSLAPolicyUseCase,
  GetSLAPolicyUseCase,
  GetSLAPolicyByTypeUseCase,
  ListSLAPoliciesUseCase,
  DeleteSLAPolicyUseCase,
  ActivateSLAPolicyUseCase,
  DeactivateSLAPolicyUseCase,
  CalculateSLADeadlinesUseCase,
  SeedDefaultSLAPoliciesUseCase,
} from '../../core/application/sla/use-cases/sla-policy.use-cases';

import {
  CheckSLAStatusUseCase,
  CheckSLABreachesUseCase,
  // GetUrgencyScoreUseCase,
  BatchCheckSLAStatusUseCase,
} from '../../core/application/sla/use-cases/sla-tracking.use-cases';

import { SLASchedulerService } from '../../core/application/sla/services/sla-scheduler.service';

import {
  // CreateSLAPolicyDto,
  // UpdateSLAPolicyDto,
  SLAPolicyResponseDto,
  // CheckSLAStatusDto,
  SLAStatusResponseDto,
} from '../../core/application/sla/dto/sla-policy.dto';

// ============================================
// REQUEST DTOs (for validation)
// ============================================

import {
  CreatePolicyRequestDto,
  UpdatePolicyRequestDto,
  ListPoliciesQueryDto,
  CalculateDeadlinesQueryDto,
  CheckStatusRequestDto,
  PriorityQuery,
  SlaBatchPipe,
} from './sla.requests';
import { RequestType } from '../../core/domain/sla/value-objects/request-type.vo';
import { ApiBody } from '@nestjs/swagger';
@LocalGrants(true)
@Controller('sla')
export class SLAController {
  constructor(
    private readonly createPolicy: CreateSLAPolicyUseCase,
    private readonly updatePolicy: UpdateSLAPolicyUseCase,
    private readonly getPolicy: GetSLAPolicyUseCase,
    private readonly getPolicyByType: GetSLAPolicyByTypeUseCase,
    private readonly listPolicies: ListSLAPoliciesUseCase,
    private readonly deletePolicy: DeleteSLAPolicyUseCase,
    private readonly activatePolicy: ActivateSLAPolicyUseCase,
    private readonly deactivatePolicy: DeactivateSLAPolicyUseCase,
    private readonly calculateDeadlines: CalculateSLADeadlinesUseCase,
    private readonly seedDefaults: SeedDefaultSLAPoliciesUseCase,
    private readonly checkStatus: CheckSLAStatusUseCase,
    private readonly checkBreaches: CheckSLABreachesUseCase,
    // private readonly getUrgencyScore: GetUrgencyScoreUseCase,
    private readonly batchCheckStatus: BatchCheckSLAStatusUseCase,
    private readonly schedulerService: SLASchedulerService,
  ) {}

  // ============================================
  // POLICY MANAGEMENT ENDPOINTS
  // ============================================

  /**
   * Create a new SLA policy
   */
  @Post('policies')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  async create(
    @Body() dto: CreatePolicyRequestDto,
  ): Promise<{ policy: SLAPolicyResponseDto }> {
    const policy = await this.createPolicy.execute(dto);
    return { policy };
  }

  /**
   * List all SLA policies
   */
  @Get('policies')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  async list(
    @Query() query: ListPoliciesQueryDto,
  ): Promise<{ policies: SLAPolicyResponseDto[]; total: number }> {
    return this.listPolicies.execute(query);
  }

  /**
   * Get SLA policy by ID
   */
  @Get('policies/:id')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  async getById(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ policy: SLAPolicyResponseDto }> {
    const policy = await this.getPolicy.execute(id);
    return { policy };
  }

  /**
   * Get SLA policy by request type and priority
   */
  @Get('policies/by-type/:requestType')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM, Role.PROVIDER)
  async getByType(
    @Param('requestType', new ParseEnumPipe(RequestType))
    requestType: RequestType,
    @Query() { priority }: PriorityQuery,
  ): Promise<{ policy: SLAPolicyResponseDto | null }> {
    const policy = await this.getPolicyByType.execute(requestType, priority);
    return { policy };
  }

  /**
   * Update SLA policy
   */
  @Patch('policies/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePolicyRequestDto,
  ): Promise<{ policy: SLAPolicyResponseDto }> {
    const policy = await this.updatePolicy.execute(id, dto);
    return { policy };
  }

  /**
   * Delete SLA policy
   */
  @Delete('policies/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.deletePolicy.execute(id);
  }

  /**
   * Activate SLA policy
   */
  @Post('policies/:id/activate')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  async activate(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ policy: SLAPolicyResponseDto }> {
    const policy = await this.activatePolicy.execute(id);
    return { policy };
  }

  /**
   * Deactivate SLA policy
   */
  @Post('policies/:id/deactivate')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  async deactivate(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ policy: SLAPolicyResponseDto }> {
    const policy = await this.deactivatePolicy.execute(id);
    return { policy };
  }

  /**
   * Seed default SLA policies
   */
  @Post('policies/seed-defaults')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  async seedDefaultPolicies(): Promise<{ created: number; skipped: number }> {
    return this.seedDefaults.execute();
  }

  // ============================================
  // SLA CALCULATION ENDPOINTS
  // ============================================

  /**
   * Calculate SLA deadlines for a new request
   */
  @Get('calculate')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM, Role.PROVIDER)
  async calculateSLADeadlines(
    @Query() query: CalculateDeadlinesQueryDto,
  ): Promise<{
    deadlines: { response: Date; resolution: Date; escalation: Date | null };
    policyId: string | null;
  }> {
    const startDate = query.startDate ? new Date(query.startDate) : undefined;
    return this.calculateDeadlines.execute(
      query.requestType,
      query.priority,
      startDate,
    );
  }

  // ============================================
  // SLA STATUS CHECK ENDPOINTS
  // ============================================

  /**
   * Check SLA status for a request
   */
  @Post('check-status')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM, Role.PROVIDER)
  async checkSLAStatus(
    @Body() dto: CheckStatusRequestDto,
  ): Promise<SLAStatusResponseDto> {
    return this.checkStatus.execute({
      requestId: dto.requestId,
      requestType: dto.requestType,
      priority: dto.priority,
      responseDeadline: new Date(dto.responseDeadline),
      resolutionDeadline: new Date(dto.resolutionDeadline),
      escalationDeadline: dto.escalationDeadline
        ? new Date(dto.escalationDeadline)
        : undefined,
      createdAt: new Date(dto.createdAt),
      respondedAt: dto.respondedAt ? new Date(dto.respondedAt) : undefined,
      resolvedAt: dto.resolvedAt ? new Date(dto.resolvedAt) : undefined,
    });
  }

  /**
   * Check for SLA breaches
   */
  @Post('check-breaches')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM, Role.PROVIDER)
  async checkSLABreaches(@Body() dto: CheckStatusRequestDto): Promise<{
    breaches: Array<{
      requestId: string;
      requestType: string;
      breachType: 'response' | 'resolution';
      deadline: Date;
      breachedAt: Date;
      overdueDuration: string;
    }>;
  }> {
    const breaches = await this.checkBreaches.execute({
      requestId: dto.requestId,
      requestType: dto.requestType,
      priority: dto.priority,
      responseDeadline: new Date(dto.responseDeadline),
      resolutionDeadline: new Date(dto.resolutionDeadline),
      escalationDeadline: dto.escalationDeadline
        ? new Date(dto.escalationDeadline)
        : undefined,
      createdAt: new Date(dto.createdAt),
      respondedAt: dto.respondedAt ? new Date(dto.respondedAt) : undefined,
      resolvedAt: dto.resolvedAt ? new Date(dto.resolvedAt) : undefined,
    });
    return { breaches };
  }

  /**
   * Batch check SLA status for multiple requests
   */
  @Post('batch-check')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  @ApiBody({ type: [CheckStatusRequestDto] })
  async batchCheck(
    @Body(SlaBatchPipe) items: CheckStatusRequestDto[],
  ): Promise<{
    results: Array<{
      requestId: string;
      status: string;
      isBreached: boolean;
      isAtRisk: boolean;
      urgencyScore: number;
    }>;
  }> {
    const results = this.batchCheckStatus.execute(
      items.map((item) => ({
        requestId: item.requestId,
        requestType: item.requestType,
        priority: item.priority,
        responseDeadline: new Date(item.responseDeadline),
        resolutionDeadline: new Date(item.resolutionDeadline),
        escalationDeadline: item.escalationDeadline
          ? new Date(item.escalationDeadline)
          : undefined,
        createdAt: new Date(item.createdAt),
        respondedAt: item.respondedAt ? new Date(item.respondedAt) : undefined,
        resolvedAt: item.resolvedAt ? new Date(item.resolvedAt) : undefined,
      })),
    );
    return { results };
  }

  // ============================================
  // SCHEDULED JOB ENDPOINTS
  // ============================================

  /**
   * Manually trigger SLA status check across all active requests
   * This runs the same logic as the scheduled cron job
   */
  @Post('run-status-check')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SLA)
  async runManualStatusCheck(): Promise<{
    executedAt: Date;
    totalChecked: number;
    totalUpdated: number;
    breachesDetected: number;
    atRiskDetected: number;
  }> {
    const report = await this.schedulerService.triggerManualCheck();
    return {
      executedAt: report.executedAt,
      totalChecked: report.totalChecked,
      totalUpdated: report.totalUpdated,
      breachesDetected: report.breachesDetected,
      atRiskDetected: report.atRiskDetected,
    };
  }

  /**
   * Get daily SLA report
   */
  @Get('daily-report')
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM)
  async getDailyReport(): Promise<{
    date: Date;
    consultations: {
      total: number;
      breached: number;
      atRisk: number;
      onTrack: number;
    };
    legalOpinions: {
      total: number;
      breached: number;
      atRisk: number;
      onTrack: number;
    };
    serviceRequests: {
      total: number;
      breached: number;
      atRisk: number;
      onTrack: number;
    };
    litigationCases: {
      total: number;
      breached: number;
      atRisk: number;
      onTrack: number;
    };
    callRequests: {
      total: number;
      breached: number;
      atRisk: number;
      onTrack: number;
    };
  }> {
    return this.schedulerService.generateDailySLAReport();
  }
}
