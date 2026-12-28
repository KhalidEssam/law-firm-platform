import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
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
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import * as dto from '../../core/application/support-ticket/dto';
import * as tickets from '../../core/application/support-ticket/use-cases';

@LocalGrants(true)
@Controller('support-tickets')
export class SupportTicketController {
  constructor(
    private readonly createSupportTicketUseCase: tickets.CreateSupportTicketUseCase,
    private readonly listSupportTicketsUseCase: tickets.ListSupportTicketsUseCase,
    private readonly getOpenTicketsUseCase: tickets.GetOpenTicketsUseCase,
    private readonly getActiveTicketsUseCase: tickets.GetActiveTicketsUseCase,
    private readonly getUnassignedTicketsUseCase: tickets.GetUnassignedTicketsUseCase,
    private readonly getHighPriorityTicketsUseCase: tickets.GetHighPriorityTicketsUseCase,
    private readonly getOverdueTicketsUseCase: tickets.GetOverdueTicketsUseCase,
    private readonly getTicketsRequiringAttentionUseCase: tickets.GetTicketsRequiringAttentionUseCase,
    private readonly getSupportTicketStatisticsUseCase: tickets.GetSupportTicketStatisticsUseCase,
    private readonly getTicketsByCategoryUseCase: tickets.GetTicketsByCategoryUseCase,
    private readonly getSupportTicketByNumberUseCase: tickets.GetSupportTicketByNumberUseCase,
    private readonly getUserSupportTicketsUseCase: tickets.GetUserSupportTicketsUseCase,
    private readonly getAssignedTicketsUseCase: tickets.GetAssignedTicketsUseCase,
    private readonly getAgentWorkloadUseCase: tickets.GetAgentWorkloadUseCase,
    private readonly getSupportTicketByIdUseCase: tickets.GetSupportTicketByIdUseCase,
    private readonly assignTicketUseCase: tickets.AssignTicketUseCase,
    private readonly startTicketProgressUseCase: tickets.StartTicketProgressUseCase,
    private readonly resolveTicketUseCase: tickets.ResolveTicketUseCase,
    private readonly closeTicketUseCase: tickets.CloseTicketUseCase,
    private readonly reopenTicketUseCase: tickets.ReopenTicketUseCase,
    private readonly updateTicketPriorityUseCase: tickets.UpdateTicketPriorityUseCase,
    private readonly updateTicketDetailsUseCase: tickets.UpdateTicketDetailsUseCase,
    private readonly deleteSupportTicketUseCase: tickets.DeleteSupportTicketUseCase,
  ) {}

  @Post()
  @Roles('user')
  @Permissions('create:support-tickets')
  async createSupportTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Body() input: dto.CreateSupportTicketDto,
  ) {
    return {
      ticket: await this.createSupportTicketUseCase.execute(actor, input),
    };
  }

  @Get()
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async listSupportTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.ListSupportTicketsQueryDto,
  ) {
    return this.listSupportTicketsUseCase.execute(actor, input);
  }

  @Get('open')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getOpenTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return { tickets: await this.getOpenTicketsUseCase.execute(actor, input) };
  }

  @Get('active')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getActiveTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getActiveTicketsUseCase.execute(actor, input),
    };
  }

  @Get('unassigned')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getUnassignedTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getUnassignedTicketsUseCase.execute(actor, input),
    };
  }

  @Get('high-priority')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getHighPriorityTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getHighPriorityTicketsUseCase.execute(actor, input),
    };
  }

  @Get('overdue')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getOverdueTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.OverdueDto,
  ) {
    return {
      tickets: await this.getOverdueTicketsUseCase.execute(actor, input),
    };
  }

  @Get('requiring-attention')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getTicketsRequiringAttention(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getTicketsRequiringAttentionUseCase.execute(
        actor,
        input,
      ),
    };
  }

  @Get('statistics')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getSupportTicketStatistics(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PeriodDto,
  ) {
    return {
      statistics: await this.getSupportTicketStatisticsUseCase.execute(
        actor,
        input,
      ),
    };
  }

  @Get('category/:category')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('report:support-tickets', 'read:support-tickets')
  async getTicketsByCategory(
    @CurrentUser() actor: AuthorizationActor,
    @Param('category') category: string,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getTicketsByCategoryUseCase.execute(
        actor,
        category,
        input,
      ),
    };
  }

  @Get('number/:ticketNumber')
  @Roles('user', 'support agent', 'platform', 'admin', 'system admin')
  @Permissions('read:support-tickets')
  async getSupportTicketByNumber(
    @CurrentUser() actor: AuthorizationActor,
    @Param('ticketNumber') ticketNumber: string,
  ) {
    return {
      ticket: await this.getSupportTicketByNumberUseCase.execute(
        actor,
        ticketNumber,
      ),
    };
  }

  @Get('user/:userId')
  @Roles('user', 'platform', 'admin', 'system admin')
  @Permissions('read:support-tickets')
  async getUserSupportTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getUserSupportTicketsUseCase.execute(
        actor,
        userId,
        input,
      ),
    };
  }

  @Get('assigned/:agentId')
  @Roles('support agent', 'platform', 'admin', 'system admin')
  @Permissions('read:support-tickets')
  async getAssignedTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Param('agentId') agentId: string,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getAssignedTicketsUseCase.execute(
        actor,
        agentId,
        input,
      ),
    };
  }

  @Get('agent/:agentId/workload')
  @Roles('support agent', 'platform', 'admin', 'system admin')
  @Permissions('read:support-tickets')
  async getAgentWorkload(
    @CurrentUser() actor: AuthorizationActor,
    @Param('agentId') agentId: string,
  ) {
    return {
      workload: await this.getAgentWorkloadUseCase.execute(actor, agentId),
    };
  }

  @Get(':id')
  @Roles('user', 'support agent', 'platform', 'admin', 'system admin')
  @Permissions('read:support-tickets')
  async getSupportTicketById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return {
      ticket: await this.getSupportTicketByIdUseCase.execute(actor, id),
    };
  }

  @Patch(':id/assign')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('assign:support-tickets')
  async assignTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() input: dto.AssignTicketDto,
  ) {
    return { ticket: await this.assignTicketUseCase.execute(actor, id, input) };
  }

  @Patch(':id/start-progress')
  @Roles('support agent')
  @Permissions('update:support-tickets')
  async startTicketProgress(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.startTicketProgressUseCase.execute(actor, id) };
  }

  @Patch(':id/resolve')
  @Roles('support agent')
  @Permissions('update:support-tickets')
  async resolveTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.resolveTicketUseCase.execute(actor, id) };
  }

  @Patch(':id/close')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('manage:support-tickets')
  async closeTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.closeTicketUseCase.execute(actor, id) };
  }

  @Patch(':id/reopen')
  @Roles('user', 'platform', 'admin', 'system admin')
  async reopenTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.reopenTicketUseCase.execute(actor, id) };
  }

  @Patch(':id/priority')
  @Roles('platform', 'admin', 'system admin')
  @Permissions('manage:support-tickets')
  async updateTicketPriority(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() input: dto.UpdateTicketPriorityDto,
  ) {
    return {
      ticket: await this.updateTicketPriorityUseCase.execute(actor, id, input),
    };
  }

  @Patch(':id')
  @Roles('user')
  @Permissions('update:support-tickets')
  async updateTicketDetails(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() input: dto.UpdateSupportTicketDto,
  ) {
    return {
      ticket: await this.updateTicketDetailsUseCase.execute(actor, id, input),
    };
  }

  @Delete(':id')
  @Roles('system admin')
  @Permissions('delete:support-tickets')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteSupportTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    await this.deleteSupportTicketUseCase.execute(actor, id);
  }
}
