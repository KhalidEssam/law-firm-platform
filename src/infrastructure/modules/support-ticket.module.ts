// ============================================
// SUPPORT TICKET MODULE
// src/infrastructure/modules/support-ticket.module.ts
// ============================================

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';

// Controller
import { SupportTicketController } from '../../interface/http/support-ticket.controller';

import { SupportTicketAccessPolicy } from '../../core/application/support-ticket/support-ticket-access.policy';
import {
  SUPPORT_TICKET_UOW,
  PrismaSupportTicketUnitOfWork,
} from '../persistence/support-ticket/prisma-support-ticket.uow';

// Use Cases
import {
  CreateSupportTicketUseCase,
  GetSupportTicketByIdUseCase,
  GetSupportTicketByNumberUseCase,
  ListSupportTicketsUseCase,
  GetUserSupportTicketsUseCase,
  GetAssignedTicketsUseCase,
  AssignTicketUseCase,
  StartTicketProgressUseCase,
  ResolveTicketUseCase,
  CloseTicketUseCase,
  ReopenTicketUseCase,
  UpdateTicketPriorityUseCase,
  UpdateTicketDetailsUseCase,
  GetOpenTicketsUseCase,
  GetActiveTicketsUseCase,
  GetUnassignedTicketsUseCase,
  GetHighPriorityTicketsUseCase,
  GetOverdueTicketsUseCase,
  GetTicketsRequiringAttentionUseCase,
  GetTicketsByCategoryUseCase,
  GetSupportTicketStatisticsUseCase,
  GetAgentWorkloadUseCase,
  DeleteSupportTicketUseCase,
} from '../../core/application/support-ticket/use-cases/support-ticket.use-cases';

@Module({
  imports: [PrismaModule],
  controllers: [SupportTicketController],
  providers: [
    SupportTicketAccessPolicy,
    { provide: SUPPORT_TICKET_UOW, useClass: PrismaSupportTicketUnitOfWork },
    CreateSupportTicketUseCase,
    GetSupportTicketByIdUseCase,
    GetSupportTicketByNumberUseCase,
    ListSupportTicketsUseCase,
    GetUserSupportTicketsUseCase,
    GetAssignedTicketsUseCase,
    AssignTicketUseCase,
    StartTicketProgressUseCase,
    ResolveTicketUseCase,
    CloseTicketUseCase,
    ReopenTicketUseCase,
    UpdateTicketPriorityUseCase,
    UpdateTicketDetailsUseCase,
    GetOpenTicketsUseCase,
    GetActiveTicketsUseCase,
    GetUnassignedTicketsUseCase,
    GetHighPriorityTicketsUseCase,
    GetOverdueTicketsUseCase,
    GetTicketsRequiringAttentionUseCase,
    GetTicketsByCategoryUseCase,
    GetSupportTicketStatisticsUseCase,
    GetAgentWorkloadUseCase,
    DeleteSupportTicketUseCase,
  ],
  exports: [
    SupportTicketAccessPolicy,
    CreateSupportTicketUseCase,
    GetSupportTicketByIdUseCase,
    GetSupportTicketByNumberUseCase,
    ListSupportTicketsUseCase,
    GetUserSupportTicketsUseCase,
    AssignTicketUseCase,
    ResolveTicketUseCase,
    CloseTicketUseCase,
    GetOpenTicketsUseCase,
    GetSupportTicketStatisticsUseCase,
  ],
})
export class SupportTicketModule {}
