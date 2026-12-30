import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import type * as dto from '../dto';
import { SupportTicketAccessPolicy } from '../support-ticket-access.policy';

@Injectable()
export class CreateSupportTicketUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.CreateSupportTicketDto) {
    return this.access.create(actor, input);
  }
}

@Injectable()
export class ListSupportTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.ListSupportTicketsQueryDto) {
    return this.access.list(actor, input);
  }
}

@Injectable()
export class GetOpenTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.PageDto) {
    return this.access.queue(actor, 'open', input);
  }
}

@Injectable()
export class GetActiveTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.PageDto) {
    return this.access.queue(actor, 'active', input);
  }
}

@Injectable()
export class GetUnassignedTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.PageDto) {
    return this.access.queue(actor, 'unassigned', input);
  }
}

@Injectable()
export class GetHighPriorityTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.PageDto) {
    return this.access.queue(actor, 'high-priority', input);
  }
}

@Injectable()
export class GetOverdueTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.OverdueDto) {
    return this.access.queue(actor, 'overdue', input);
  }
}

@Injectable()
export class GetTicketsRequiringAttentionUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.PageDto) {
    return this.access.queue(actor, 'requiring-attention', input);
  }
}

@Injectable()
export class GetSupportTicketStatisticsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, input: dto.PeriodDto) {
    return this.access.statistics(actor, input);
  }
}

@Injectable()
export class GetTicketsByCategoryUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, category: string, input: dto.PageDto) {
    return this.access.queue(actor, 'category', input, category);
  }
}

@Injectable()
export class GetSupportTicketByNumberUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, ticketNumber: string) {
    return this.access.get(actor, { ticketNumber });
  }
}

@Injectable()
export class GetUserSupportTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  ownSummaries(actor: AuthorizationActor) {
    return this.access.ownerSummaries(actor);
  }
  execute(actor: AuthorizationActor, userId: string, input: dto.PageDto) {
    return this.access.history(actor, userId, 'owner', input);
  }
}

@Injectable()
export class GetAssignedTicketsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, agentId: string, input: dto.PageDto) {
    return this.access.history(actor, agentId, 'agent', input);
  }
}

@Injectable()
export class GetAgentWorkloadUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, agentId: string) {
    return this.access.workload(actor, agentId);
  }
}

@Injectable()
export class GetSupportTicketByIdUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, id: string) {
    return this.access.get(actor, { id });
  }
}

@Injectable()
export class AssignTicketUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, id: string, input: dto.AssignTicketDto) {
    return this.access.change(actor, id, { action: 'assign', input });
  }
}

@Injectable()
export class StartTicketProgressUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'start-progress' });
  }
}

@Injectable()
export class ResolveTicketUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'resolve' });
  }
}

@Injectable()
export class CloseTicketUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'close' });
  }
}

@Injectable()
export class ReopenTicketUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'reopen' });
  }
}

@Injectable()
export class UpdateTicketPriorityUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(
    actor: AuthorizationActor,
    id: string,
    input: dto.UpdateTicketPriorityDto,
  ) {
    return this.access.change(actor, id, { action: 'priority', input });
  }
}

@Injectable()
export class UpdateTicketDetailsUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  execute(
    actor: AuthorizationActor,
    id: string,
    input: dto.UpdateSupportTicketDto,
  ) {
    return this.access.change(actor, id, { action: 'edit', input });
  }
}

@Injectable()
export class DeleteSupportTicketUseCase {
  constructor(private readonly access: SupportTicketAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string) {
    await this.access.change(actor, id, { action: 'delete' });
  }
}
