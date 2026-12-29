import { Role, Permission } from '../../authorization/catalog';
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
  @Roles(Role.USER)
  @Permissions(Permission.CREATE_SUPPORT_TICKETS)
  async createSupportTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Body() input: dto.CreateSupportTicketDto,
  ) {
    return {
      ticket: await this.createSupportTicketUseCase.execute(actor, input),
    };
  }

  @Get()
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
  async listSupportTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.ListSupportTicketsQueryDto,
  ) {
    return this.listSupportTicketsUseCase.execute(actor, input);
  }

  @Get('open')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
  async getOpenTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return { tickets: await this.getOpenTicketsUseCase.execute(actor, input) };
  }

  @Get('active')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
  async getActiveTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getActiveTicketsUseCase.execute(actor, input),
    };
  }

  @Get('unassigned')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
  async getUnassignedTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getUnassignedTicketsUseCase.execute(actor, input),
    };
  }

  @Get('high-priority')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
  async getHighPriorityTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.PageDto,
  ) {
    return {
      tickets: await this.getHighPriorityTicketsUseCase.execute(actor, input),
    };
  }

  @Get('overdue')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
  async getOverdueTickets(
    @CurrentUser() actor: AuthorizationActor,
    @Query() input: dto.OverdueDto,
  ) {
    return {
      tickets: await this.getOverdueTicketsUseCase.execute(actor, input),
    };
  }

  @Get('requiring-attention')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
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
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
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
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(
    Permission.REPORT_SUPPORT_TICKETS,
    Permission.READ_SUPPORT_TICKETS,
  )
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
  @Roles(
    Role.USER,
    Role.SUPPORT_AGENT,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.READ_SUPPORT_TICKETS)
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
  @Roles(Role.USER, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.READ_SUPPORT_TICKETS)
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
  @Roles(Role.SUPPORT_AGENT, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.READ_SUPPORT_TICKETS)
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
  @Roles(Role.SUPPORT_AGENT, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.READ_SUPPORT_TICKETS)
  async getAgentWorkload(
    @CurrentUser() actor: AuthorizationActor,
    @Param('agentId') agentId: string,
  ) {
    return {
      workload: await this.getAgentWorkloadUseCase.execute(actor, agentId),
    };
  }

  @Get(':id')
  @Roles(
    Role.USER,
    Role.SUPPORT_AGENT,
    Role.PLATFORM,
    Role.ADMIN,
    Role.SYSTEM_ADMIN,
  )
  @Permissions(Permission.READ_SUPPORT_TICKETS)
  async getSupportTicketById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return {
      ticket: await this.getSupportTicketByIdUseCase.execute(actor, id),
    };
  }

  @Patch(':id/assign')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.ASSIGN_SUPPORT_TICKETS)
  async assignTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
    @Body() input: dto.AssignTicketDto,
  ) {
    return { ticket: await this.assignTicketUseCase.execute(actor, id, input) };
  }

  @Patch(':id/start-progress')
  @Roles(Role.SUPPORT_AGENT)
  @Permissions(Permission.UPDATE_SUPPORT_TICKETS)
  async startTicketProgress(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.startTicketProgressUseCase.execute(actor, id) };
  }

  @Patch(':id/resolve')
  @Roles(Role.SUPPORT_AGENT)
  @Permissions(Permission.UPDATE_SUPPORT_TICKETS)
  async resolveTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.resolveTicketUseCase.execute(actor, id) };
  }

  @Patch(':id/close')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SUPPORT_TICKETS)
  async closeTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.closeTicketUseCase.execute(actor, id) };
  }

  @Patch(':id/reopen')
  @Roles(Role.USER, Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  async reopenTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    return { ticket: await this.reopenTicketUseCase.execute(actor, id) };
  }

  @Patch(':id/priority')
  @Roles(Role.PLATFORM, Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.MANAGE_SUPPORT_TICKETS)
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
  @Roles(Role.USER)
  @Permissions(Permission.UPDATE_SUPPORT_TICKETS)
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
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.DELETE_SUPPORT_TICKETS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteSupportTicket(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id') id: string,
  ) {
    await this.deleteSupportTicketUseCase.execute(actor, id);
  }
}
