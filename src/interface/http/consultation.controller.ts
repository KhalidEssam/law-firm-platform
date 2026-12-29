import { Role, Permission } from '../../authorization/catalog';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
// ============================================
// CONSULTATION REQUEST CONTROLLER
// REST API Endpoints with RBAC
// ============================================

import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { type AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';

// Use Cases
import {
  CreateConsultationRequestUseCase,
  GetConsultationRequestUseCase,
  ListConsultationRequestsUseCase,
  AssignConsultationToProviderUseCase,
  MarkConsultationAsInProgressUseCase,
  CompleteConsultationRequestUseCase,
  CancelConsultationRequestUseCase,
  DisputeConsultationRequestUseCase,
  UploadDocumentUseCase,
  SendMessageUseCase,
  AddRatingUseCase,
  GetConsultationStatisticsUseCase,
  UpdateSLAStatusesUseCase,
} from '../../core/application/consultation/use-cases/consultation.use-cases';

// DTOs
import {
  CreateConsultationRequestDTO,
  ConsultationRequestResponseDTO,
  ListConsultationRequestsQueryDTO,
  PaginatedConsultationResponseDTO,
  AssignConsultationDTO,
  CancelConsultationDTO,
  DisputeConsultationDTO,
  UploadDocumentDTO,
  DocumentResponseDTO,
  SendMessageDTO,
  MessageResponseDTO,
  AddRatingDTO,
  RatingResponseDTO,
  ConsultationStatisticsDTO,
  UpdateSLAStatusesResponseDTO,
  ErrorResponseDTO,
  StatisticsQueryDTO,
} from '../../core/application/consultation/consultation request.dtos';

// Notification Integration

@ApiTags('Consultation Requests')
@LocalGrants(true)
@Controller('consultation-requests')
@ApiBearerAuth()
export class ConsultationRequestController {
  constructor(
    private readonly createUseCase: CreateConsultationRequestUseCase,
    private readonly getUseCase: GetConsultationRequestUseCase,
    private readonly listUseCase: ListConsultationRequestsUseCase,
    private readonly assignUseCase: AssignConsultationToProviderUseCase,
    private readonly markInProgressUseCase: MarkConsultationAsInProgressUseCase,
    private readonly completeUseCase: CompleteConsultationRequestUseCase,
    private readonly cancelUseCase: CancelConsultationRequestUseCase,
    private readonly disputeUseCase: DisputeConsultationRequestUseCase,
    private readonly uploadDocumentUseCase: UploadDocumentUseCase,
    private readonly sendMessageUseCase: SendMessageUseCase,
    private readonly addRatingUseCase: AddRatingUseCase,
    private readonly statisticsUseCase: GetConsultationStatisticsUseCase,
    private readonly updateSLAUseCase: UpdateSLAStatusesUseCase,
  ) {}

  // ============================================
  // COLLECTION ENDPOINTS (no path params)
  // These must be defined BEFORE parameterized routes
  // ============================================

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles(Role.SUBSCRIBER)
  @Permissions(Permission.CONSULTATION_CREATE)
  @ApiOperation({
    summary: 'Create a new consultation request',
    description: 'Allows subscribers to create a new consultation request',
  })
  @ApiResponse({
    status: 201,
    description: 'Consultation request created successfully',
    type: ConsultationRequestResponseDTO,
  })
  @ApiResponse({
    status: 400,
    description: 'Bad request - validation failed',
    type: ErrorResponseDTO,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing token',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - insufficient permissions',
  })
  async create(
    @Body() dto: CreateConsultationRequestDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.createUseCase.execute(user, dto);
  }

  @Get()
  @Roles(Role.SUBSCRIBER, Role.PROVIDER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_READ)
  @ApiOperation({
    summary: 'List consultation requests with filters and pagination',
    description:
      'Get paginated list of consultation requests with optional filters',
  })
  @ApiResponse({
    status: 200,
    description: 'List of consultation requests',
    type: PaginatedConsultationResponseDTO,
  })
  async list(
    @Query() query: ListConsultationRequestsQueryDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaginatedConsultationResponseDTO> {
    return this.listUseCase.execute(user, query, {
      page: query.page ?? 1,
      limit: query.limit ?? 10,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });
  }

  // ============================================
  // SPECIFIC PATH ENDPOINTS
  // Must come BEFORE /:id to avoid route conflicts
  // ============================================

  @Get('my/consultations')
  @Roles(Role.SUBSCRIBER)
  @Permissions(Permission.CONSULTATION_READ)
  @ApiOperation({
    summary: 'Get my consultation requests',
    description:
      'Get all consultation requests for the authenticated subscriber',
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({
    status: 200,
    description: "List of user's consultation requests",
    type: PaginatedConsultationResponseDTO,
  })
  async getMyConsultations(
    @Query() query: ListConsultationRequestsQueryDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaginatedConsultationResponseDTO> {
    return this.listUseCase.execute(
      user,
      query,
      {
        page: query.page ?? 1,
        limit: query.limit ?? 10,
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
      },
      'mine',
    );
  }

  @Get('assigned/me')
  @Roles(Role.PROVIDER)
  @Permissions(Permission.CONSULTATION_READ)
  @ApiOperation({
    summary: 'Get consultations assigned to me',
    description:
      'Get all consultation requests assigned to the authenticated provider',
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({
    status: 200,
    description: 'List of assigned consultation requests',
    type: PaginatedConsultationResponseDTO,
  })
  async getAssignedToMe(
    @Query() query: ListConsultationRequestsQueryDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaginatedConsultationResponseDTO> {
    return this.listUseCase.execute(
      user,
      query,
      {
        page: query.page ?? 1,
        limit: query.limit ?? 10,
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
      },
      'assigned',
    );
  }

  @Get('statistics/overview')
  @Roles(Role.ADMIN, Role.ANALYTICS)
  @Permissions(Permission.CONSULTATION_VIEW_STATISTICS)
  @ApiOperation({
    summary: 'Get consultation statistics',
    description: 'Get comprehensive statistics about consultations',
  })
  @ApiQuery({ name: 'subscriberId', required: false, type: String })
  @ApiQuery({ name: 'assignedProviderId', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiResponse({
    status: 200,
    description: 'Consultation statistics',
    type: ConsultationStatisticsDTO,
  })
  async getStatistics(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: StatisticsQueryDTO,
  ): Promise<ConsultationStatisticsDTO> {
    return this.statisticsUseCase.execute(user, query);
  }

  @Post('sla/update')
  @Roles(Role.ADMIN, Role.SYSTEM)
  @Permissions(Permission.CONSULTATION_UPDATE_SLA)
  @ApiOperation({
    summary: 'Update SLA statuses (Background job)',
    description:
      'Batch update SLA statuses for all consultations. Typically called by cron job.',
  })
  @ApiResponse({
    status: 201,
    description: 'SLA statuses updated successfully',
    type: UpdateSLAStatusesResponseDTO,
  })
  async updateSLAStatuses(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UpdateSLAStatusesResponseDTO> {
    return this.updateSLAUseCase.execute(user);
  }

  // ============================================
  // PARAMETERIZED ENDPOINTS (/:id)
  // Must come AFTER specific path endpoints
  // ============================================

  @Get(':id')
  @Roles(Role.SUBSCRIBER, Role.PROVIDER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_READ)
  @ApiOperation({
    summary: 'Get consultation request by ID',
    description: 'Retrieve a specific consultation request',
  })
  @ApiParam({
    name: 'id',
    description: 'Consultation request ID',
    type: 'string',
    format: 'uuid',
  })
  @ApiResponse({
    status: 200,
    description: 'Consultation request found',
    type: ConsultationRequestResponseDTO,
  })
  @ApiResponse({
    status: 404,
    description: 'Consultation request not found',
  })
  async getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.getUseCase.execute(user, id);
  }

  @Put(':id/assign')
  @Roles(Role.ADMIN)
  @Permissions(Permission.CONSULTATION_ASSIGN)
  @ApiOperation({
    summary: 'Assign consultation to a provider',
    description: 'Assign a pending consultation request to a legal provider',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 200,
    description: 'Consultation assigned successfully',
    type: ConsultationRequestResponseDTO,
  })
  @ApiResponse({
    status: 409,
    description: 'Cannot assign - invalid status',
  })
  @ApiResponse({
    status: 404,
    description: 'Consultation not found',
  })
  async assign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignConsultationDTO,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.assignUseCase.execute(user, id, dto.providerId);
  }

  @Put(':id/in-progress')
  @Roles(Role.PROVIDER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_UPDATE)
  @ApiOperation({
    summary: 'Mark consultation as in progress',
    description: 'Provider marks the consultation as in progress',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 200,
    description: 'Consultation marked as in progress',
    type: ConsultationRequestResponseDTO,
  })
  async markInProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.markInProgressUseCase.execute(user, id);
  }

  @Put(':id/complete')
  @Roles(Role.PROVIDER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_COMPLETE)
  @ApiOperation({
    summary: 'Mark consultation as completed',
    description: 'Provider marks the consultation as completed',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 200,
    description: 'Consultation completed successfully',
    type: ConsultationRequestResponseDTO,
  })
  @ApiResponse({
    status: 409,
    description: 'Cannot complete - invalid status',
  })
  async complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.completeUseCase.execute(user, id);
  }

  @Put(':id/cancel')
  @Roles(Role.SUBSCRIBER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_CANCEL)
  @ApiOperation({
    summary: 'Cancel consultation request',
    description: 'Subscriber or admin can cancel a consultation',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 200,
    description: 'Consultation cancelled successfully',
    type: ConsultationRequestResponseDTO,
  })
  @ApiResponse({
    status: 409,
    description: 'Cannot cancel - already completed',
  })
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelConsultationDTO,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.cancelUseCase.execute(user, id, dto.reason);
  }

  @Post(':id/dispute')
  @Roles(Role.SUBSCRIBER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_DISPUTE)
  @ApiOperation({
    summary: 'Dispute a completed consultation',
    description:
      'Subscriber can dispute a completed consultation within 48 hours',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 201,
    description: 'Consultation disputed successfully',
    type: ConsultationRequestResponseDTO,
  })
  @ApiResponse({
    status: 409,
    description: 'Cannot dispute - period expired or invalid status',
  })
  async dispute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DisputeConsultationDTO,
  ): Promise<ConsultationRequestResponseDTO> {
    return this.disputeUseCase.execute(user, id, dto.reason);
  }

  @Post(':id/documents')
  @Roles(Role.SUBSCRIBER, Role.PROVIDER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_UPLOAD_DOCUMENT)
  @ApiOperation({
    summary: 'Attach an existing upload to a consultation',
    description:
      'Supply the documentId returned by a standalone upload belonging to the authenticated user',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 201,
    description: 'Document uploaded successfully',
    type: DocumentResponseDTO,
  })
  async uploadDocument(
    @Param('id', ParseUUIDPipe) consultationId: string,
    @Body() dto: UploadDocumentDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DocumentResponseDTO> {
    return this.uploadDocumentUseCase.execute(user, consultationId, dto);
  }

  @Post(':id/messages')
  @Roles(Role.SUBSCRIBER, Role.PROVIDER, Role.ADMIN)
  @Permissions(Permission.CONSULTATION_SEND_MESSAGE)
  @ApiOperation({
    summary: 'Send message in consultation',
    description: 'Send a message in the consultation conversation',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 201,
    description: 'Message sent successfully',
    type: MessageResponseDTO,
  })
  async sendMessage(
    @Param('id', ParseUUIDPipe) consultationId: string,
    @Body() dto: SendMessageDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MessageResponseDTO> {
    return this.sendMessageUseCase.execute(user, consultationId, dto);
  }

  @Post(':id/rating')
  @Roles(Role.SUBSCRIBER)
  @Permissions(Permission.CONSULTATION_RATE)
  @ApiOperation({
    summary: 'Add rating to completed consultation',
    description: 'Subscriber can rate a completed consultation',
  })
  @ApiParam({ name: 'id', description: 'Consultation request ID' })
  @ApiResponse({
    status: 201,
    description: 'Rating added successfully',
    type: RatingResponseDTO,
  })
  @ApiResponse({
    status: 409,
    description: 'Cannot rate - not completed or already rated',
  })
  async addRating(
    @Param('id', ParseUUIDPipe) consultationId: string,
    @Body() dto: AddRatingDTO,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RatingResponseDTO> {
    return this.addRatingUseCase.execute(user, consultationId, dto);
  }
}
