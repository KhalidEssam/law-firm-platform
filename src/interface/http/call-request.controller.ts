import { Role, Permission } from '../../authorization/catalog';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Query,
  Param,
  HttpCode,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import * as dto from '../../core/application/call-request/dto';
import * as calls from '../../core/application/call-request/use-cases/call-request.use-cases';
@LocalGrants(true)
@Controller('call-requests')
export class CallRequestController {
  constructor(
    private readonly createUseCase: calls.CreateCallRequestUseCase,
    private readonly findAllUseCase: calls.GetCallRequestsUseCase,
    private readonly cancelUseCase: calls.CancelCallUseCase,
    private readonly assignUseCase: calls.AssignProviderUseCase,
    private readonly scheduleUseCase: calls.ScheduleCallUseCase,
    private readonly rescheduleUseCase: calls.RescheduleCallUseCase,
    private readonly updateLinkUseCase: calls.UpdateCallLinkUseCase,
    private readonly startUseCase: calls.StartCallUseCase,
    private readonly endUseCase: calls.EndCallUseCase,
    private readonly noShowUseCase: calls.MarkNoShowUseCase,
    private readonly findBySubscriberUseCase: calls.GetSubscriberCallsUseCase,
    private readonly getMinutesSummaryUseCase: calls.GetCallMinutesSummaryUseCase,
    private readonly findByProviderUseCase: calls.GetProviderCallsUseCase,
    private readonly findUpcomingUseCase: calls.GetUpcomingCallsUseCase,
    private readonly checkAvailabilityUseCase: calls.CheckProviderAvailabilityUseCase,
    private readonly findOverdueUseCase: calls.GetOverdueCallsUseCase,
    private readonly findScheduledUseCase: calls.GetScheduledCallsUseCase,
    private readonly findByIdUseCase: calls.GetCallRequestByIdUseCase,
  ) {}

  @Post()
  @Roles(Role.SUBSCRIBER)
  @Permissions(Permission.CALL_CREATE)
  async create(
    @CurrentUser() actor: AuthorizationActor,
    @Body() input: dto.CreateCallRequestDto,
  ) {
    return { callRequest: await this.createUseCase.execute(actor, input) };
  }

  @Get()
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CALL_READ)
  async findAll(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.GetCallRequestsQueryDto,
  ) {
    return this.findAllUseCase.execute(actor, input);
  }

  @Delete(':id')
  @Roles(Role.SUBSCRIBER, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  // The policy requires call:update for owners or call:manage for operational access.
  async cancel(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.CancelCallDto,
  ) {
    return { callRequest: await this.cancelUseCase.execute(actor, id, input) };
  }

  @Post(':id/assign')
  @HttpCode(200)
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CALL_ASSIGN)
  async assign(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.AssignProviderDto,
  ) {
    return {
      callRequest: await this.assignUseCase.execute(
        actor,
        id,
        input.providerId,
      ),
    };
  }

  @Post(':id/schedule')
  @HttpCode(200)
  @Roles(
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.CALL_SCHEDULE)
  async schedule(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.ScheduleCallDto,
  ) {
    return {
      callRequest: await this.scheduleUseCase.execute(actor, id, input),
    };
  }

  @Post(':id/reschedule')
  @HttpCode(200)
  @Roles(
    Role.SUBSCRIBER,
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  // The policy requires call:update for owners or call:schedule for operational access.
  async reschedule(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.RescheduleCallDto,
  ) {
    return {
      callRequest: await this.rescheduleUseCase.execute(actor, id, input),
    };
  }

  @Patch(':id/call-link')
  @Roles(
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.CALL_SCHEDULE)
  async updateLink(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.UpdateCallLinkDto,
  ) {
    return {
      callRequest: await this.updateLinkUseCase.execute(actor, id, input),
    };
  }

  @Post(':id/start')
  @HttpCode(200)
  @Roles(Role.PROVIDER, Role.LAWYER)
  @Permissions(Permission.CALL_CONDUCT)
  async start(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _input: dto.EmptyCallDto,
  ) {
    return { callRequest: await this.startUseCase.execute(actor, id) };
  }

  @Post(':id/end')
  @HttpCode(200)
  @Roles(Role.PROVIDER, Role.LAWYER)
  @Permissions(Permission.CALL_CONDUCT)
  async end(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: dto.EndCallDto,
  ) {
    return { callRequest: await this.endUseCase.execute(actor, id, input) };
  }

  @Post(':id/no-show')
  @HttpCode(200)
  @Roles(Role.PROVIDER, Role.LAWYER)
  @Permissions(Permission.CALL_CONDUCT)
  async noShow(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _input: dto.EmptyCallDto,
  ) {
    return { callRequest: await this.noShowUseCase.execute(actor, id) };
  }

  @Get('subscriber/:subscriberId')
  @Roles(Role.SUBSCRIBER, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CALL_READ)
  async findBySubscriber(
    @CurrentUser() actor: AuthorizationActor,
    @Param('subscriberId', ParseUUIDPipe) id: string,
    @Query() input: dto.PageDto,
  ) {
    return {
      callRequests: await this.findBySubscriberUseCase.execute(
        actor,
        id,
        input,
      ),
    };
  }

  @Get('subscriber/:subscriberId/minutes')
  @Roles(Role.SUBSCRIBER, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CALL_READ)
  async getMinutesSummary(
    @CurrentUser() actor: AuthorizationActor,
    @Param('subscriberId', ParseUUIDPipe) id: string,
    @Query() input: dto.DateRangeDto,
  ) {
    return {
      summary: await this.getMinutesSummaryUseCase.execute(actor, id, input),
    };
  }

  @Get('provider/:providerId')
  @Roles(
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.CALL_READ)
  async findByProvider(
    @CurrentUser() actor: AuthorizationActor,
    @Param('providerId', ParseUUIDPipe) id: string,
    @Query() input: dto.PageDto,
  ) {
    return {
      callRequests: await this.findByProviderUseCase.execute(actor, id, input),
    };
  }

  @Get('provider/:providerId/upcoming')
  @Roles(
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.CALL_READ)
  async findUpcoming(
    @CurrentUser() actor: AuthorizationActor,
    @Param('providerId', ParseUUIDPipe) id: string,
    @Query() input: dto.PageDto,
  ) {
    return {
      callRequests: await this.findUpcomingUseCase.execute(actor, id, input),
    };
  }

  @Get('provider/:providerId/availability')
  @Roles(
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.CALL_READ)
  async checkAvailability(
    @CurrentUser() actor: AuthorizationActor,
    @Param('providerId', ParseUUIDPipe) id: string,
    @Query() input: dto.AvailabilityDto,
  ) {
    return this.checkAvailabilityUseCase.execute(actor, id, input);
  }

  @Get('admin/overdue')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CALL_READ)
  async findOverdue(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      callRequests: await this.findOverdueUseCase.execute(actor, input),
    };
  }

  @Get('admin/scheduled')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.CALL_READ)
  async findScheduled(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.ScheduledQueryDto,
  ) {
    return {
      callRequests: await this.findScheduledUseCase.execute(actor, input),
    };
  }

  @Get(':id')
  @Roles(
    Role.SUBSCRIBER,
    Role.PROVIDER,
    Role.LAWYER,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.CALL_READ)
  async findById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return { callRequest: await this.findByIdUseCase.execute(actor, id) };
  }
}
