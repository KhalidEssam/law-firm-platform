import { Role, Permission } from '../../../authorization/catalog';
import { DocumentAccessPolicy as DocumentPolicy } from '../document/document-access.policy';
import type { ChangeContext } from '../../domain/document/ports/document.repository';
import { documentAudit } from '../document/document-access.policy';
import {
  Injectable,
  Inject,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { isUUID, validateSync } from 'class-validator';
import {
  type AuthorizationActor as Actor,
  requireActiveActor,
} from '../auth/authorization-actor';
import { SupportTicket } from '../../domain/support-ticket/entities';
import {
  TicketCategory,
  TicketCategoryEnum,
} from '../../domain/support-ticket/value-objects/ticket-category.vo';
import { Priority } from '../../domain/billing/value-objects/priority.vo';
import {
  SUPPORT_TICKET_UOW,
  type SupportTicketUnitOfWork,
  type ISupportTicketRepository as Tx,
  type TicketScope,
  type TicketKey,
  type TicketQueue,
  type TicketSnapshot,
  type TicketAction,
  type TicketFile,
  type TicketAudience,
} from '../../domain/support-ticket/ports';
import * as dto from './dto/support-ticket.dto';

const staff = ['platform', 'admin', Role.SYSTEM_ADMIN];
const read = Permission.READ_SUPPORT_TICKETS,
  update = Permission.UPDATE_SUPPORT_TICKETS,
  manage = Permission.MANAGE_SUPPORT_TICKETS;
type Change =
  | { action: 'assign'; input: dto.AssignTicketDto }
  | { action: 'priority'; input: dto.UpdateTicketPriorityDto }
  | { action: 'edit'; input: dto.UpdateSupportTicketDto }
  | { action: 'start-progress' | 'resolve' | 'close' | 'reopen' | 'delete' };
type Grants = Awaited<ReturnType<Tx['grants']>>;
function eligible(grants: Grants) {
  return grants.some(
    (g) =>
      g.role === Role.SUPPORT_AGENT &&
      g.permissions.includes(read) &&
      g.permissions.includes(update),
  );
}
// Always intersect claims with live, role-specific grants, including legacy sessions.
function rights(actor: Actor, grants: Grants) {
  const can = (roles: string[], permission: string) =>
    actor.permissions.includes(permission) &&
    grants.some(
      (g) =>
        roles.includes(g.role) &&
        actor.roles.includes(g.role) &&
        g.permissions.includes(permission),
    );
  return {
    owner: (p: string) => can(['user'], p),
    agent: (p: string) => eligible(grants) && can([Role.SUPPORT_AGENT], p),
    supervisor: (p: string) => can(staff, p),
    can,
  };
}
type Rights = ReturnType<typeof rights>;
function requireAccess(allowed: boolean) {
  if (!allowed) throw new ForbiddenException();
}
function checkId(id: string) {
  if (!isUUID(id)) throw new BadRequestException('Invalid ID');
}
function validate<T extends object>(type: new () => T, value: T) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException();
  const parsed = plainToInstance(type, value);
  if (
    validateSync(parsed, { whitelist: true, forbidNonWhitelisted: true }).length
  )
    throw new BadRequestException('Invalid support ticket input');
  return parsed;
}
function period(q: dto.PeriodDto) {
  const from = q.fromDate ? new Date(q.fromDate) : undefined;
  const to = q.toDate
    ? new Date(q.toDate.length === 10 ? q.toDate + 'T23:59:59.999Z' : q.toDate)
    : undefined;
  if (
    (from && !Number.isFinite(+from)) ||
    (to && !Number.isFinite(+to)) ||
    (from && to && (from > to || +to - +from > 366 * 86400000))
  )
    throw new BadRequestException('Invalid period or more than 366 days');
  return { from, to };
}
function scope(
  r: Rights,
  userId: string,
  action: Change['action'] | 'read' | 'file' | 'manage-file',
): TicketScope {
  const supervisor = { kind: 'supervisor' } as const;
  switch (action) {
    case 'assign':
      requireAccess(r.supervisor(Permission.ASSIGN_SUPPORT_TICKETS));
      return supervisor;
    case 'delete':
      requireAccess(
        r.can([Role.SYSTEM_ADMIN], Permission.DELETE_SUPPORT_TICKETS),
      );
      return supervisor;
    case 'manage-file':
    case 'close':
    case 'priority':
      requireAccess(r.supervisor(manage));
      return supervisor;
    case 'start-progress':
    case 'resolve':
      requireAccess(r.agent(update));
      return { kind: 'agent', userId };
    case 'reopen':
      if (r.supervisor(manage)) return supervisor;
      requireAccess(r.owner(update));
      return { kind: 'owner', userId };
    case 'edit':
      requireAccess(r.owner(update));
      return { kind: 'owner', userId };
    case 'file':
    case 'read': {
      if (r.supervisor(action === 'read' ? read : manage)) return supervisor;
      const p = action === 'read' ? read : update;
      const own = r.owner(p),
        agent = r.agent(p);
      requireAccess(own || agent);
      return {
        kind: own && agent ? 'participant' : own ? 'owner' : 'agent',
        userId,
      };
    }
  }
}
function view(t: SupportTicket, viewer: string, detail = false) {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    subscriberId: t.subscriberId,
    subject: t.subject,
    ...(detail ? { description: t.description } : {}),
    category: t.category.getValue(),
    priority: t.priority.getValue(),
    status: t.status.getValue(),
    ...(viewer !== t.subscriberId ? { assignedTo: t.assignedTo } : {}),
    resolvedAt: t.resolvedAt?.toISOString(),
    isAssigned: t.isAssigned(),
    isOverdue: t.isOverdue(),
    ageInDays: t.getAgeInDays(),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

@Injectable()
export class SupportTicketAccessPolicy {
  constructor(
    @Inject(SUPPORT_TICKET_UOW) private readonly uow: SupportTicketUnitOfWork,
  ) {}
  private async run<T>(actor: Actor, work: (tx: Tx, r: Rights) => Promise<T>) {
    requireActiveActor(actor);
    checkId(actor.userId);
    return this.uow.transaction(async (tx) =>
      work(tx, rights(actor, await tx.grants(actor.userId))),
    );
  }
  private withTicket<T>(
    actor: Actor,
    key: TicketKey,
    action: Parameters<typeof scope>[2],
    work: (tx: Tx, s: TicketSnapshot, r: Rights) => Promise<T>,
  ) {
    return this.run(actor, async (tx, r) => {
      const access = scope(r, actor.userId, action);
      if ('id' in key) checkId(key.id);
      else if (
        typeof key.ticketNumber !== 'string' ||
        !/^TKT-[A-Z0-9]{1,12}-[A-F0-9]{4}$/.test(key.ticketNumber)
      )
        throw new BadRequestException('Invalid ticket number');
      const found = await tx.find(key, access, action !== 'read');
      if (!found || found.ticket.deletedAt) throw new NotFoundException();
      const t = found.ticket,
        owns = t.subscriberId === actor.userId;
      if (access.kind !== 'supervisor') {
        const owner = access.kind !== 'agent' && owns;
        const agent =
          access.kind !== 'owner' && !owns && t.assignedTo === actor.userId;
        if (!owner && !agent) throw new NotFoundException();
      } else if (owns) {
        // An employee who submitted the request acts only as its customer.
        if (action === 'read') requireAccess(r.owner(read));
        else if (action === 'reopen' || action === 'file')
          requireAccess(r.owner(update));
        else throw new ForbiddenException();
      }
      return work(tx, found, r);
    });
  }
  create(actor: Actor, input: dto.CreateSupportTicketDto) {
    return this.run(actor, async (tx, r) => {
      requireAccess(r.owner(Permission.CREATE_SUPPORT_TICKETS));
      const q = validate(dto.CreateSupportTicketDto, input);
      const saved = await tx.create(
        SupportTicket.create({
          subscriberId: actor.userId,
          subject: q.subject,
          description: q.description,
          category: TicketCategory.create(q.category),
        }),
      );
      await tx.record(actor.userId, 'create', saved);
      return view(saved.ticket, actor.userId, true);
    });
  }
  get(actor: Actor, key: TicketKey) {
    return this.withTicket(actor, key, 'read', (_tx, s) =>
      Promise.resolve(view(s.ticket, actor.userId, true)),
    );
  }
  private report<T>(actor: Actor, work: (tx: Tx) => Promise<T>) {
    return this.run(actor, (tx, r) => {
      requireAccess(
        r.supervisor(Permission.REPORT_SUPPORT_TICKETS) && r.supervisor(read),
      );
      return work(tx);
    });
  }
  list(actor: Actor, value: dto.ListSupportTicketsQueryDto) {
    return this.report(actor, async (tx) => {
      const q = validate(dto.ListSupportTicketsQueryDto, value);
      if (q.assignedTo && q.isUnassigned) throw new BadRequestException();
      const { tickets, total } = await tx.list(
        { kind: 'supervisor' },
        { ...q, ...period(q) },
      );
      return {
        tickets: tickets.map((t) => view(t, actor.userId)),
        total,
        limit: q.limit ?? 20,
        offset: q.offset ?? 0,
      };
    });
  }
  queue(
    actor: Actor,
    queue: TicketQueue | 'category',
    value: dto.OverdueDto,
    category?: string,
  ) {
    return this.report(actor, async (tx) => {
      const q =
        queue === 'overdue'
          ? validate(dto.OverdueDto, value)
          : validate(dto.PageDto, value);
      const categoryValue = Object.values(TicketCategoryEnum).find(
        (v) => v === category,
      );
      if (queue === 'category' && !categoryValue)
        throw new BadRequestException('Invalid category');
      const { tickets } = await tx.list(
        { kind: 'supervisor' },
        {
          ...q,
          ...(queue === 'category' ? { category: categoryValue } : { queue }),
        },
      );
      return tickets.map((t) => view(t, actor.userId));
    });
  }
  statistics(actor: Actor, value: dto.PeriodDto) {
    return this.report(actor, (tx) =>
      tx.statistics(period(validate(dto.PeriodDto, value))),
    );
  }
  private participant<T>(
    actor: Actor,
    id: string,
    kind: 'agent' | 'owner',
    work: (tx: Tx, access: TicketScope) => Promise<T>,
  ) {
    return this.run(actor, (tx, r) => {
      checkId(id);
      if (!r.supervisor(read)) {
        requireAccess(kind === 'agent' ? r.agent(read) : r.owner(read));
        if (id !== actor.userId) throw new NotFoundException();
      }
      return work(tx, { kind, userId: id });
    });
  }
  ownerSummaries(actor: Actor) {
    return this.participant(actor, actor.userId, 'owner', (tx) =>
      tx.ownerSummaries(actor.userId),
    );
  }
  history(
    actor: Actor,
    id: string,
    kind: 'owner' | 'agent',
    value: dto.PageDto,
  ) {
    return this.participant(actor, id, kind, async (tx, access) => {
      const { tickets } = await tx.list(access, validate(dto.PageDto, value));
      return tickets.map((t) => view(t, actor.userId));
    });
  }
  workload(actor: Actor, id: string) {
    return this.participant(actor, id, 'agent', (tx) => tx.workload(id));
  }

  change(actor: Actor, id: string, m: Change) {
    return this.withTicket(actor, { id }, m.action, async (tx, s) => {
      const t = s.ticket;
      let next: SupportTicket,
        action: TicketAction = m.action;
      switch (m.action) {
        case 'assign': {
          const target = validate(dto.AssignTicketDto, m.input).assignedTo;
          if (
            target === t.subscriberId ||
            target === t.assignedTo ||
            !eligible(await tx.grants(target))
          )
            throw new ConflictException('Invalid support agent');
          if (t.isAssigned()) action = 'reassign';
          next = transition(() => t.assign({ assignedTo: target }));
          break;
        }
        case 'start-progress':
          next = transition(() => t.startProgress());
          break;
        case 'resolve':
          next = transition(() => t.resolve());
          break;
        case 'close':
          next = transition(() => t.close());
          break;
        case 'reopen':
          next = transition(() => t.reopen());
          break;
        case 'priority': {
          const priority = validate(
            dto.UpdateTicketPriorityDto,
            m.input,
          ).priority;
          next = transition(() => t.updatePriority(Priority.create(priority)));
          break;
        }
        case 'edit': {
          const q = validate(dto.UpdateSupportTicketDto, m.input);
          if (!q.subject && !q.description)
            throw new BadRequestException('Supply a subject or description');
          next = transition(() =>
            t.updateDetails(
              q.subject ?? t.subject,
              q.description ?? t.description,
            ),
          );
          break;
        }
        case 'delete':
          if (!t.status.isClosed())
            throw new ConflictException('Only closed tickets can be deleted');
          next = t.softDelete();
          break;
      }
      const saved = await tx.save(s, next);
      await tx.record(actor.userId, action, saved, t);
      return view(saved.ticket, actor.userId, true);
    });
  }
  files(actor: Actor, id: string, fileId?: string) {
    return this.withTicket(actor, { id }, 'read', async (tx, { ticket }) => {
      const audiences: TicketAudience[] = ['evidence', 'released'];
      if (ticket.subscriberId !== actor.userId) audiences.push('internal');
      return fileId === undefined
        ? tx.files(id, audiences)
        : tx.files(id, audiences, fileId);
    });
  }
  async upload(
    actor: Actor | undefined,
    id: string | undefined,
    file?: TicketFile,
  ) {
    if (!actor || !id || (file && file.uploadedBy !== actor.userId))
      throw new ForbiddenException();
    return this.withTicket(actor, { id }, 'file', async (tx, s) => {
      if (!s.ticket.isActive()) throw new ConflictException('Inactive ticket');
      if (!file) return;
      await tx.saveFile(
        id,
        s.ticket.subscriberId === actor.userId ? 'evidence' : 'internal',
        file,
      );
      const saved = await tx.save(s, s.ticket);
      await tx.record(
        actor.userId,
        'document-upload',
        saved,
        s.ticket,
        file.id,
      );
    });
  }
  changeFile(
    actor: Actor,
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
    correlationId?: string,
    review?: ChangeContext,
  ) {
    return this.withTicket(actor, { id }, 'manage-file', async (tx, s, r) => {
      requireAccess(r.can(['admin'], 'documents:' + action));
      checkId(fileId);
      if (
        !(await tx.changeFile(id, fileId, action, {
          ...review,
          actorId: actor.userId,
          correlationId: DocumentPolicy.correlation(
            review?.correlationId ?? correlationId,
          ),
        }))
      )
        throw new NotFoundException();
      const saved = await tx.save(s, s.ticket);
      await tx.record(
        actor.userId,
        action === 'verify'
          ? 'document-verify'
          : action === 'restore'
            ? 'document-restore'
            : 'document-delete',
        saved,
        s.ticket,
        fileId,
        action !== 'verify' && correlationId
          ? documentAudit(action, correlationId)
          : undefined,
      );
    });
  }
}
function transition(apply: () => SupportTicket) {
  try {
    return apply();
  } catch (error) {
    if (error instanceof Error) throw new ConflictException(error.message);
    throw error;
  }
}
