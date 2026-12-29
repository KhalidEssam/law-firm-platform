import { Permission } from '../../../authorization/catalog';
import {
  Injectable,
  Inject,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import {
  type AuthorizationActor,
  requirePermission,
} from '../auth/authorization-actor';
import {
  LEGAL_OPINION_UNIT_OF_WORK,
  type ILegalOpinionUnitOfWork,
  type OpinionTransaction,
  type OpinionScope,
  type OpinionQuery,
} from '../../domain/legal-opinion/port/legal-opinion.uow';
import type {
  LegalOpinionRequest,
  DraftUpdates,
} from '../../domain/legal-opinion/entities/legal-opinion-request.entity';
import { UserId } from '../../domain/consultation/value-objects/consultation-request-domain';
import { Money } from '../../domain/legal-opinion/value-objects/money.vo';
import type { MoneyDto } from './legal-opinion-request.dtos';

type Mutation =
  | { action: 'edit'; updates: DraftUpdates }
  | {
      action:
        | 'submit'
        | 'research'
        | 'draft'
        | 'review'
        | 'revise'
        | 'complete'
        | 'delete';
    }
  | { action: 'reject' | 'cancel' | 'revision'; reason: string }
  | { action: 'assign' | 'reassign'; target: string; reason?: string }
  | { action: 'estimate'; cost: MoneyDto }
  | { action: 'pay'; reference: string; cost?: MoneyDto };
type Operation =
  | Mutation['action']
  | 'read'
  | 'mine'
  | 'assigned'
  | 'list'
  | 'file'
  | 'manage-file';
const professionals = ['lawyer', 'provider'];
const client = ['client'],
  admin = ['admin'];
const grants: Record<Operation, [string[], string]> = {
  read: [[...client, ...professionals, ...admin], 'read'],
  mine: [client, 'read'],
  assigned: [professionals, 'read'],
  list: [admin, 'read'],
  edit: [client, 'update'],
  submit: [client, 'update'],
  cancel: [[...client, ...admin], 'update'],
  research: [professionals, 'update'],
  draft: [professionals, 'update'],
  review: [professionals, 'update'],
  revise: [professionals, 'update'],
  assign: [admin, 'assign'],
  reassign: [admin, 'assign'],
  estimate: [admin, 'manage'],
  pay: [admin, 'manage'],
  revision: [admin, 'manage'],
  complete: [admin, 'manage'],
  reject: [admin, 'manage'],
  delete: [['admin', 'system_admin'], 'delete'],
  file: [[...client, ...professionals], 'update'],
  'manage-file': [admin, 'manage'],
};
export function requireClient(actor: AuthorizationActor) {
  requirePermission(actor, client, Permission.OPINION_CREATE);
}
function scope(actor: AuthorizationActor, action: Operation): OpinionScope {
  const [roles, permission] = grants[action];
  requirePermission(actor, roles, 'opinion:' + permission);
  if (
    action === 'delete' ||
    (roles.includes('admin') && actor.roles.includes('admin'))
  )
    return { kind: 'admin' };
  const owns = roles.includes('client') && actor.roles.includes('client');
  const works = professionals.some(
    (role) => roles.includes(role) && actor.roles.includes(role),
  );
  return {
    kind: owns && works ? 'participant' : owns ? 'client' : 'professional',
    userId: actor.userId,
    roles: [...actor.roles],
  };
}
@Injectable()
export class LegalOpinionAccessPolicy {
  constructor(
    @Inject(LEGAL_OPINION_UNIT_OF_WORK)
    private readonly uow: ILegalOpinionUnitOfWork,
  ) {}
  async create(actor: AuthorizationActor, opinion: LegalOpinionRequest) {
    requireClient(actor);
    if (
      opinion.clientId.getValue() !== actor.userId ||
      !opinion.canBeEdited() ||
      opinion.assignedLawyerId ||
      opinion.isPaid
    )
      throw new BadRequestException();
    return this.uow.transaction(async (tx) => {
      const id = opinion.id.getValue();
      await tx.save(opinion, true);
      await tx.history(id, actor.userId, undefined, 'draft');
      await tx.audit(id, actor.userId, 'create');
      return opinion;
    });
  }
  async list(
    actor: AuthorizationActor,
    view: 'list' | 'mine' | 'assigned',
    query: OpinionQuery = {},
  ) {
    const access = scope(actor, view);
    const filters = { ...query };
    if (view === 'mine') filters.clientId = actor.userId;
    if (view === 'assigned') filters.assignedLawyerId = actor.userId;
    return this.uow.transaction((tx) => tx.list(access, filters));
  }
  async statistics(actor: AuthorizationActor, query: OpinionQuery = {}) {
    scope(actor, 'list');
    return this.uow.transaction((tx) => tx.statistics(query));
  }
  async withOpinion<T>(
    actor: AuthorizationActor,
    id: string,
    action: Operation,
    work: (tx: OpinionTransaction, o: LegalOpinionRequest) => Promise<T>,
  ) {
    const access = scope(actor, action);
    if (typeof id !== 'string' || !id.trim()) throw new NotFoundException();
    return this.uow.transaction(async (tx) => {
      const opinion = await tx.find(id, access, action !== 'read');
      if (!opinion) throw new NotFoundException();
      if (
        action !== 'read' &&
        opinion.status.getValue() === 'reconciliation_required'
      )
        throw new ConflictException('Reconcile legacy opinion first');
      return work(tx, opinion);
    });
  }
  async get(actor: AuthorizationActor, id: string) {
    return this.withOpinion(actor, id, 'read', (_tx, o) => Promise.resolve(o));
  }
  async change(actor: AuthorizationActor, id: string, command: Mutation) {
    return this.withOpinion(actor, id, command.action, async (tx, o) => {
      const previous = o.status.getValue(),
        oldLawyer = o.assignedLawyerId?.getValue() ?? null;
      if (
        ['revision', 'cancel', 'reject'].includes(command.action) &&
        (!('reason' in command) ||
          typeof command.reason !== 'string' ||
          command.reason.trim().length < 10)
      )
        throw new BadRequestException('A reason is required');
      if (
        'reason' in command &&
        command.reason !== undefined &&
        (typeof command.reason !== 'string' ||
          !command.reason.trim() ||
          command.reason.length > 2000)
      )
        throw new BadRequestException('Invalid reason');
      if ('target' in command) {
        if (
          typeof command.target !== 'string' ||
          !command.target.trim() ||
          command.target === o.clientId.getValue() ||
          !(await tx.eligible(command.target, true))
        )
          throw new NotFoundException();
      }
      if (command.action === 'complete' || command.action === 'pay') {
        const reference =
          command.action === 'pay' ? command.reference : o.paymentReference;
        if (!reference || !(await tx.settlementMatches(o, reference)))
          throw new ConflictException('Verified settlement required');
        if (
          command.action === 'pay' &&
          command.cost &&
          (command.cost.amount !== o.estimatedCost?.getAmount() ||
            command.cost.currency !== o.estimatedCost?.getCurrency())
        )
          throw new ConflictException('Settlement mismatch');
      }
      if (command.action === 'estimate') {
        const cost = command.cost;
        if (
          !cost ||
          !Number.isFinite(cost.amount) ||
          cost.amount <= 0 ||
          Number(cost.amount.toFixed(2)) !== cost.amount ||
          !['SAR', 'USD', 'EUR', 'EGP'].includes(cost.currency)
        )
          throw new BadRequestException('Invalid estimate');
      }
      try {
        switch (command.action) {
          case 'edit':
            o.editDraft(command.updates);
            break;
          case 'submit':
            o.submit();
            break;
          case 'cancel':
            o.cancel(command.reason);
            break;
          case 'assign':
            o.assignToLawyer(UserId.create(command.target));
            break;
          case 'reassign':
            o.reassign(UserId.create(command.target));
            break;
          case 'research':
            o.startResearch();
            break;
          case 'draft':
            if (previous === 'revision_requested') o.startRevising();
            else o.startDrafting();
            break;
          case 'revise':
            o.startRevising();
            break;
          case 'review':
            o.submitForInternalReview();
            break;
          case 'revision':
            o.requestRevision(command.reason);
            break;
          case 'complete':
            o.complete();
            break;
          case 'reject':
            o.reject(command.reason);
            break;
          case 'pay':
            o.markAsPaid(command.reference, o.estimatedCost);
            break;
          case 'estimate':
            o.setEstimatedCost(
              Money.create(command.cost.amount, command.cost.currency),
            );
            break;
          case 'delete':
            break;
        }
      } catch (error) {
        if (error instanceof Error) throw new ConflictException(error.message);
        throw error;
      }
      const next =
        command.action === 'delete' ? 'deleted' : o.status.getValue();
      if (command.action === 'delete') await tx.remove(id);
      else await tx.save(o, false);
      await tx.history(
        id,
        actor.userId,
        previous,
        next,
        'reason' in command ? command.reason : command.action,
      );
      await tx.audit(id, actor.userId, command.action, {
        from: previous,
        to: next,
        previousLawyer: oldLawyer,
        lawyer: o.assignedLawyerId?.getValue() ?? null,
      });
      return o;
    });
  }
}
