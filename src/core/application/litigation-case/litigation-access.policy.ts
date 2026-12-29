import { Permission } from '../../../authorization/catalog';
import { afterCommit } from '../after-commit';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { Prisma } from '@prisma/client';
import {
  type AuthorizationActor,
  requirePermission,
  hasPermission,
} from '../auth/authorization-actor';
import {
  LITIGATION_UNIT_OF_WORK,
  type ILitigationUnitOfWork,
  type CaseSummary,
  type LitigationScope,
  type LitigationTransaction,
} from '../../domain/litigation-case/ports/litigation.uow';
import {
  caseStatus,
  paymentState,
  type LitigationCase,
  LitigationWorkflow,
  InvalidCaseTransition,
} from '../../domain/litigation-case/entities/litigation-case.entity';
import { CaseNumber } from '../../domain/litigation-case/value-objects/litigation-case.vo';
import {
  CreateCaseDto,
  UpdateCaseDto,
  SendQuoteDto,
  PaidDto,
  CaseQuery,
} from './litigation.dtos';
import { LitigationNotifications } from './use-cases/notification-aware-litigation.use-cases';

type Mutation =
  | { action: 'edit'; input: UpdateCaseDto }
  | { action: 'assign' | 'reassign'; target: string; reason?: string }
  | { action: 'quote'; input: SendQuoteDto }
  | { action: 'accept'; version: number }
  | { action: 'pay'; input: PaidDto }
  | { action: 'refund'; reference: string }
  | { action: 'close' | 'cancel'; reason?: string }
  | { action: 'activate' }
  | { action: 'delete' };
type Operation =
  | Mutation['action']
  | 'read'
  | 'list'
  | 'assigned'
  | 'mine'
  | 'file'
  | 'manage-file';
const staff = ['platform', 'admin'],
  owner = ['subscriber'],
  professional = ['provider', 'lawyer'];
const grants: Record<Operation, [string[], string]> = {
  read: [[...staff, ...owner, ...professional], 'read'],
  list: [staff, 'read'],
  mine: [owner, 'read'],
  assigned: [professional, 'read'],
  edit: [owner, 'update'],
  assign: [staff, 'assign'],
  reassign: [staff, 'assign'],
  quote: [professional, 'update'],
  accept: [owner, 'update'],
  pay: [staff, 'manage'],
  activate: [staff, 'manage'],
  close: [staff, 'manage'],
  refund: [staff, 'manage'],
  cancel: [owner, 'update'],
  delete: [['admin', 'system_admin'], 'delete'],
  file: [[...owner, ...professional], 'update'],
  'manage-file': [staff, 'manage'],
};
function scope(actor: AuthorizationActor, action: Operation): LitigationScope {
  if (
    action === 'cancel' &&
    hasPermission(actor, staff, Permission.CASE_MANAGE)
  )
    return { kind: 'staff' };
  const [roles, permission] = grants[action];
  requirePermission(actor, roles, 'case:' + permission);
  if (
    action === 'delete' ||
    staff.some((r) => roles.includes(r) && actor.roles.includes(r))
  )
    return { kind: 'staff' };
  const owns =
      roles.includes('subscriber') && actor.roles.includes('subscriber'),
    works = professional.some(
      (r) => roles.includes(r) && actor.roles.includes(r),
    );
  return {
    kind: owns && works ? 'participant' : owns ? 'owner' : 'professional',
    userId: actor.userId,
    roles: [...actor.roles],
  };
}
function validate<T extends object>(type: new () => T, value: T) {
  if (
    !value ||
    Array.isArray(value) ||
    validateSync(plainToInstance(type, value), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).length
  )
    throw new BadRequestException('Invalid case input');
}
function json(value?: object): Prisma.JsonValue {
  return value ? (JSON.parse(JSON.stringify(value)) as Prisma.JsonValue) : null;
}
function summary(c: CaseSummary) {
  const {
    id,
    subscriberId,
    assignedProviderId,
    caseNumber,
    title,
    caseType,
    createdAt,
    submittedAt,
  } = c;
  return {
    id,
    subscriberId,
    assignedProviderId,
    caseNumber,
    title,
    caseType,
    createdAt,
    submittedAt,
    status: caseStatus(c.status),
    paymentStatus: paymentState(c.paymentStatus),
  };
}
function detail(c: LitigationCase) {
  const {
    caseSubtype,
    description,
    courtName,
    caseDetails,
    quoteDetails,
    quoteVersion,
    quoteIssuerId,
    quoteIssuedAt,
    quoteValidUntil,
    quoteAcceptedAt,
    acceptedQuoteVersion,
    closedAt,
    updatedAt,
  } = c;
  return {
    ...summary(c),
    caseSubtype,
    description,
    courtName,
    caseDetails,
    quoteDetails,
    quoteVersion,
    quoteIssuerId,
    quoteIssuedAt,
    quoteValidUntil,
    quoteAcceptedAt,
    acceptedQuoteVersion,
    closedAt,
    updatedAt,
    quoteAmount:
      c.quoteAmount && c.quoteCurrency
        ? {
            amount: c.quoteAmount,
            amountMinor: c.quoteAmountMinor?.toString(),
            currency: c.quoteCurrency,
          }
        : null,
  };
}

@Injectable()
export class LitigationAccessPolicy {
  constructor(
    @Inject(LITIGATION_UNIT_OF_WORK)
    private readonly uow: ILitigationUnitOfWork,
    private readonly notifications: LitigationNotifications,
  ) {}
  async create(actor: AuthorizationActor, input: CreateCaseDto) {
    requirePermission(actor, owner, Permission.CASE_CREATE);
    validate(CreateCaseDto, input);
    const c = await this.uow.transaction(async (tx) => {
      const record = await tx.create({
        caseNumber: CaseNumber.generate().getValue(),
        subscriberId: actor.userId,
        caseType: input.caseType,
        caseSubtype: input.caseSubtype ?? null,
        title: input.title,
        description: input.description,
        courtName: input.courtName ?? null,
        caseDetails: json(input.caseDetails),
      });
      await tx.history(record.id, actor.userId, undefined, record.status);
      await tx.audit(record.id, actor.userId, 'create');
      return record;
    });
    await this.notifications.send('create', c);
    return detail(c);
  }
  async withCase<T>(
    actor: AuthorizationActor,
    id: string,
    action: Operation,
    work: (tx: LitigationTransaction, c: LitigationCase) => Promise<T>,
  ) {
    const access = scope(actor, action);
    if (typeof id !== 'string' || !id.trim()) throw new NotFoundException();
    return this.uow.transaction(async (tx) => {
      const c = await tx.find(id, access, action !== 'read');
      if (!c || c.deletedAt) throw new NotFoundException();
      return work(tx, c);
    });
  }
  get(actor: AuthorizationActor, id: string) {
    return this.withCase(actor, id, 'read', (_tx, c) =>
      Promise.resolve(detail(c)),
    );
  }
  routingContext(actor: AuthorizationActor, id: string) {
    return this.withCase(actor, id, 'assign', (_tx, c) => {
      if (c.assignedProviderId || c.status !== 'pending')
        throw new ConflictException();
      return Promise.resolve({
        subscriberId: c.subscriberId,
        category: c.caseType,
      });
    });
  }
  async list(
    actor: AuthorizationActor,
    view: 'list' | 'assigned' | 'mine',
    query: CaseQuery = {},
  ) {
    const access = scope(actor, view);
    validate(CaseQuery, query);
    const filter = { ...query };
    if (view === 'mine') filter.subscriberId = actor.userId;
    if (view === 'assigned') filter.assignedProviderId = actor.userId;
    const { data, pagination } = await this.uow.transaction((tx) =>
      tx.list(access, filter),
    );
    return { data: data.map(summary), pagination };
  }
  async statistics(actor: AuthorizationActor, query: CaseQuery = {}) {
    scope(actor, 'list');
    validate(CaseQuery, query);
    return this.uow.transaction((tx) => tx.statistics(query));
  }
  async change(actor: AuthorizationActor, id: string, m: Mutation) {
    const saved = await this.withCase(actor, id, m.action, async (tx, c) => {
      const before = caseStatus(c.status),
        original = c.assignedProviderId,
        priorVersion = c.quoteVersion;
      try {
        const flow = new LitigationWorkflow(c, await tx.settlement(id));
        switch (m.action) {
          case 'edit': {
            const i = m.input;
            validate(UpdateCaseDto, i);
            if (!i.title && !i.description && !i.courtName && !i.caseDetails)
              throw new BadRequestException('No changes');
            flow.edit({
              title: i.title,
              description: i.description,
              courtName: i.courtName,
              caseDetails: json(i.caseDetails),
            });
            break;
          }
          case 'assign':
          case 'reassign':
            if (
              !m.target ||
              m.target === c.subscriberId ||
              !(await tx.eligible(m.target, true))
            )
              throw new BadRequestException('Ineligible professional');
            if (m.action === 'assign') flow.assignProvider(m.target);
            else flow.reassignProvider(m.target);
            break;
          case 'quote': {
            const i = m.input;
            validate(SendQuoteDto, i);
            flow.sendQuote(
              actor.userId,
              i.amount,
              i.currency,
              new Date(i.validUntil),
              json(i.quoteDetails),
            );
            break;
          }
          case 'accept':
          case 'pay':
          case 'activate':
            if (!original || !(await tx.eligible(original, false)))
              throw new ConflictException('Professional is no longer eligible');
            if (m.action === 'accept')
              flow.acceptQuote(actor.userId, m.version);
            else if (m.action === 'activate') flow.activate();
            else {
              validate(PaidDto, m.input);
              flow.markPaid(
                m.input.paymentReference,
                m.input.amount,
                m.input.currency,
              );
            }
            break;
          case 'close':
            flow.close();
            break;
          case 'cancel':
            flow.cancel();
            break;
          case 'refund':
            flow.refund(m.reference);
            break;
          case 'delete':
            flow.remove();
            break;
        }
      } catch (e) {
        if (e instanceof InvalidCaseTransition)
          throw new ConflictException(e.message);
        throw e;
      }
      const record = await tx.save(c);
      const reason = 'reason' in m ? m.reason : undefined;
      await tx.history(
        id,
        actor.userId,
        before,
        caseStatus(c.status),
        reason ?? m.action,
      );
      await tx.audit(id, actor.userId, m.action, {
        from: before,
        to: caseStatus(c.status),
        previousProviderId: original,
        providerId: c.assignedProviderId,
        previousVersion: String(priorVersion),
        quoteVersion: String(c.quoteVersion),
        paymentStatus: paymentState(c.paymentStatus),
      });
      return record;
    });
    await afterCommit(() => this.notifications.send(m.action, saved));
    return detail(saved);
  }
}
