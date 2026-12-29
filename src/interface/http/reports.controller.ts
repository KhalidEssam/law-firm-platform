import { Permission, Role } from '../../authorization/catalog';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import { reportReaders } from '../../core/application/reports/report-access.policy';
// src/interface/http/reports.controller.ts

import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { ReportType } from '../../core/domain/reports/value-objects/report.vo';

// Report Use Cases
import {
  // CreateReportUseCase,
  GetReportByIdUseCase,
  ListReportsUseCase,
  DeleteReportUseCase,
  GenerateFinancialReportUseCase,
  GenerateOperationalReportUseCase,
  GeneratePerformanceReportUseCase,
  GenerateComplianceReportUseCase,
  GetReportStatisticsUseCase,
} from '../../core/application/reports/use-cases/report-generation.use-cases';

// Analytics Use Cases
import {
  RecordMetricUseCase,
  RecordMetricBatchUseCase,
  QueryMetricsUseCase,
  AggregateMetricsUseCase,
  GetTimeSeriesUseCase,
  GetMetricSummaryUseCase,
  ListMetricNamesUseCase,
  DeleteOldMetricsUseCase,
} from '../../core/application/reports/use-cases/analytics-metrics.use-cases';

// DTOs
import {
  ReportListQueryDto,
  ProviderQuery,
  ProviderReport,
  OperationalReport,
  ComplianceReport,
  RecordMetricDto,
  RecordMetricBatchDto,
  MetricQueryDto,
  AggregateMetricDto,
  TimeSeriesQueryDto,
  MetricName,
  CleanupQuery,
} from './reports.requests';
import { ReportParametersData } from '../../core/domain/reports/value-objects/report.vo';
// ============================================
// REPORTS CONTROLLER
// ============================================

@LocalGrants(true)
@Controller('reports')
export class ReportsController {
  constructor(
    // private readonly createReport: CreateReportUseCase,
    private readonly getReportById: GetReportByIdUseCase,
    private readonly listReports: ListReportsUseCase,
    private readonly deleteReport: DeleteReportUseCase,
    private readonly generateFinancialReport: GenerateFinancialReportUseCase,
    private readonly generateOperationalReport: GenerateOperationalReportUseCase,
    private readonly generatePerformanceReport: GeneratePerformanceReportUseCase,
    private readonly generateComplianceReport: GenerateComplianceReportUseCase,
    private readonly getReportStatistics: GetReportStatisticsUseCase,
  ) {}

  // ============================================
  // REPORT CRUD ENDPOINTS
  // ============================================

  /**
   * List all reports with filtering
   */
  @Roles(...reportReaders)
  @Permissions(Permission.READ_REPORTS)
  @Get()
  async list(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: ReportListQueryDto,
  ) {
    return this.listReports.execute(actor, query);
  }

  /**
   * Get report by ID
   */
  @Roles(...reportReaders)
  @Permissions(Permission.READ_REPORTS)
  @Get(':id')
  async findOne(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return this.getReportById.execute(actor, id);
  }

  /**
   * Delete a report
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN)
  @Permissions(Permission.DELETE_REPORTS)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    await this.deleteReport.execute(actor, id);
  }

  /**
   * Get report statistics
   */
  @Roles(...reportReaders)
  @Permissions(Permission.READ_REPORTS)
  @Get('statistics/summary')
  async getStatistics(@CurrentUser() actor: AuthorizationActor) {
    return this.getReportStatistics.execute(actor);
  }

  // ============================================
  // REPORT GENERATION ENDPOINTS
  // ============================================

  /**
   * Generate Financial Report
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.FINANCE_ADMIN)
  @Permissions(
    Permission.CREATE_FINANCIAL_REPORTS,
    Permission.READ_FINANCIAL_REPORTS,
    Permission.READ_REPORTS,
  )
  @Post('generate/financial')
  @HttpCode(HttpStatus.CREATED)
  async generateFinancial(
    @CurrentUser() actor: AuthorizationActor,
    @Body() body: ProviderReport,
  ) {
    const parameters: ReportParametersData = {
      startDate: body.startDate,
      endDate: body.endDate,
      providerId: body.providerId,
      format: body.format,
    };

    return this.generateFinancialReport.execute(actor, {
      generatedBy: actor.userId,
      reportType: ReportType.FINANCIAL,
      name: body.name,
      parameters,
    });
  }

  /**
   * Generate Operational Report
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.CREATE_REPORTS)
  @Post('generate/operational')
  @HttpCode(HttpStatus.CREATED)
  async generateOperational(
    @CurrentUser() actor: AuthorizationActor,
    @Body() body: OperationalReport,
  ) {
    const parameters: ReportParametersData = {
      startDate: body.startDate,
      endDate: body.endDate,
      requestType: body.requestType,
      format: body.format,
    };

    return this.generateOperationalReport.execute({
      generatedBy: actor.userId,
      reportType: ReportType.OPERATIONAL,
      name: body.name,
      parameters,
    });
  }

  /**
   * Generate Performance Report
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.CREATE_REPORTS)
  @Post('generate/performance')
  @HttpCode(HttpStatus.CREATED)
  async generatePerformance(
    @CurrentUser() actor: AuthorizationActor,
    @Body() body: ProviderReport,
  ) {
    if (body.providerId !== undefined)
      throw new BadRequestException(
        'Provider-scoped generation is unavailable',
      );
    const parameters: ReportParametersData = {
      startDate: body.startDate,
      endDate: body.endDate,
      providerId: body.providerId,
      format: body.format,
    };

    return this.generatePerformanceReport.execute({
      generatedBy: actor.userId,
      reportType: ReportType.PERFORMANCE,
      name: body.name,
      parameters,
    });
  }

  /**
   * Generate Compliance Report
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.COMPLIANCE_OFFICER)
  @Permissions(
    Permission.CREATE_COMPLIANCE_REPORTS,
    Permission.READ_COMPLIANCE_REPORTS,
    Permission.READ_REPORTS,
  )
  @Post('generate/compliance')
  @HttpCode(HttpStatus.CREATED)
  async generateCompliance(
    @CurrentUser() actor: AuthorizationActor,
    @Body() body: ComplianceReport,
  ) {
    const parameters: ReportParametersData = {
      startDate: body.startDate,
      endDate: body.endDate,
      includeDetails: body.includeDetails,
      format: body.format,
    };

    return this.generateComplianceReport.execute(actor, {
      generatedBy: actor.userId,
      reportType: ReportType.COMPLIANCE,
      name: body.name,
      parameters,
    });
  }
}

// ============================================
// ANALYTICS METRICS CONTROLLER
// ============================================

@LocalGrants(true)
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly recordMetric: RecordMetricUseCase,
    private readonly recordMetricBatch: RecordMetricBatchUseCase,
    private readonly queryMetrics: QueryMetricsUseCase,
    private readonly aggregateMetrics: AggregateMetricsUseCase,
    private readonly getTimeSeries: GetTimeSeriesUseCase,
    private readonly getMetricSummary: GetMetricSummaryUseCase,
    private readonly listMetricNames: ListMetricNamesUseCase,
    private readonly deleteOldMetrics: DeleteOldMetricsUseCase,
  ) {}

  // ============================================
  // METRIC RECORDING ENDPOINTS
  // ============================================

  /**
   * Record a single metric
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.SYSTEM)
  @Permissions(Permission.CREATE_ANALYTICS)
  @Post('metrics')
  @HttpCode(HttpStatus.CREATED)
  async record(@Body() dto: RecordMetricDto) {
    return this.recordMetric.execute(dto);
  }

  /**
   * Record multiple metrics in batch
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.SYSTEM)
  @Permissions(Permission.CREATE_ANALYTICS)
  @Post('metrics/batch')
  @HttpCode(HttpStatus.CREATED)
  async recordBatch(@Body() dto: RecordMetricBatchDto) {
    return this.recordMetricBatch.execute(dto);
  }

  // ============================================
  // METRIC QUERY ENDPOINTS
  // ============================================

  /**
   * Query metrics with filters
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.READ_ANALYTICS)
  @Get('metrics')
  async query(@Query() query: MetricQueryDto) {
    return this.queryMetrics.execute(query);
  }

  /**
   * List all available metric names
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.READ_ANALYTICS)
  @Get('metrics/names')
  async getMetricNames() {
    const names = await this.listMetricNames.execute();
    return { metricNames: names };
  }

  /**
   * Get metric summary
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.READ_ANALYTICS)
  @Get('metrics/:metricName/summary')
  async getSummary(@Param() { metricName }: MetricName) {
    return this.getMetricSummary.execute(metricName);
  }

  // ============================================
  // AGGREGATION ENDPOINTS
  // ============================================

  /**
   * Aggregate metrics
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.READ_ANALYTICS)
  @Post('metrics/aggregate')
  async aggregate(@Body() dto: AggregateMetricDto) {
    return this.aggregateMetrics.execute(dto);
  }

  /**
   * Get time series data
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(Permission.READ_ANALYTICS)
  @Post('metrics/timeseries')
  async timeSeries(@Body() dto: TimeSeriesQueryDto) {
    return this.getTimeSeries.execute(dto);
  }

  // ============================================
  // MAINTENANCE ENDPOINTS
  // ============================================

  /**
   * Delete old metrics (data retention)
   */
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.DELETE_ANALYTICS)
  @Delete('metrics/cleanup')
  async cleanup(
    @CurrentUser() actor: AuthorizationActor,
    @Query() query: CleanupQuery,
  ) {
    return this.deleteOldMetrics.execute(
      actor,
      query.olderThanDays,
      query.preview,
    );
  }
}

// ============================================
// DASHBOARD CONTROLLER
// ============================================

@LocalGrants(true)
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly getReportStatistics: GetReportStatisticsUseCase,
    private readonly queryMetrics: QueryMetricsUseCase,
    private readonly aggregateMetrics: AggregateMetricsUseCase,
  ) {}

  /**
   * Get admin dashboard summary
   */
  @Roles(Role.SYSTEM_ADMIN, Role.PLATFORM_ADMIN, Role.MANAGER)
  @Permissions(
    Permission.READ_DASHBOARD,
    Permission.READ_REPORTS,
    Permission.READ_ANALYTICS,
  )
  @Get('admin/summary')
  async getAdminSummary(@CurrentUser() actor: AuthorizationActor) {
    const reportStats = await this.getReportStatistics.execute(actor);

    // Get key metrics for the last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const requestsCreated = await this.aggregateMetrics.execute({
      metricName: 'requests.created',
      startDate: thirtyDaysAgo.toISOString(),
      endDate: new Date().toISOString(),
    });

    const requestsCompleted = await this.aggregateMetrics.execute({
      metricName: 'requests.completed',
      startDate: thirtyDaysAgo.toISOString(),
      endDate: new Date().toISOString(),
    });

    return {
      reports: reportStats,
      last30Days: {
        requestsCreated: Array.isArray(requestsCreated)
          ? requestsCreated
          : requestsCreated,
        requestsCompleted: Array.isArray(requestsCompleted)
          ? requestsCompleted
          : requestsCompleted,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Get provider dashboard summary
   */
  @Roles(Role.PROVIDER, Role.PROVIDER_ADMIN)
  @Permissions(Permission.READ_DASHBOARD)
  @Get('provider/summary')
  async getProviderSummary(
    @CurrentUser() actor: AuthorizationActor,
    @Query() { providerId }: ProviderQuery,
  ) {
    const total = await this.queryMetrics.providerAssignments(
      actor,
      providerId,
    );
    return {
      providerId,
      last7Days: {
        assignments: total,
      },
      generatedAt: new Date().toISOString(),
    };
  }
}
