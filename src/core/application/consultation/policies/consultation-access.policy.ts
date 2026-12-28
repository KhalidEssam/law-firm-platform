import {
  Injectable,
  Inject,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import {
  type AuthorizationActor,
  requirePermission,
} from '../../auth/authorization-actor';
import {
  CONSULTATION_UNIT_OF_WORK,
  type ConsultationScope,
  type ConsultationTransaction,
  type IConsultationRequestUnitOfWork,
  type ConsultationRequestFilters,
  type PaginationParams,
} from '../../../domain/consultation/ports/consultation-request.repository';
import {
  ConsultationRequest,
  UserId,
} from '../../../domain/consultation/value-objects/consultation-request-domain';
import { RequestStatusHistory } from '../../../domain/consultation/entities/consultation-request-entities';

import {
  documentAudit,
  type DocumentAction,
} from '../../document/document-access.policy';
const operations = {
  'manage-documents': ['admin'],
  read: ['subscriber', 'provider', 'admin'],
  'send-message': ['subscriber', 'provider', 'admin'],
  'upload-document': ['subscriber', 'provider', 'admin'],
  update: ['provider', 'admin'],
  complete: ['provider', 'admin'],
  cancel: ['subscriber', 'admin'],
  dispute: ['subscriber', 'admin'],
  rate: ['subscriber'],
  assign: ['admin'],
  'update-sla': ['admin', 'system'],
};
type Operation = keyof typeof operations;
export type ListView = 'default' | 'mine' | 'assigned';

function scope(
  actor: AuthorizationActor,
  action: Operation,
): ConsultationScope {
  requirePermission(actor, operations[action], 'consultation:' + action);
  if (
    action === 'update-sla' ||
    (actor.roles.includes('admin') && action !== 'rate')
  )
    return { kind: 'staff' };
  const subscriber =
    operations[action].includes('subscriber') &&
    actor.roles.includes('subscriber');
  const provider =
    operations[action].includes('provider') && actor.roles.includes('provider');
  return {
    kind:
      subscriber && provider
        ? 'participant'
        : subscriber
          ? 'subscriber'
          : 'provider',
    userId: actor.userId,
  };
}

export function requireCreator(actor: AuthorizationActor) {
  requirePermission(actor, ['subscriber'], 'consultation:create');
}

@Injectable()
export class ConsultationAccessPolicy {
  constructor(
    @Inject(CONSULTATION_UNIT_OF_WORK)
    private readonly uow: IConsultationRequestUnitOfWork,
  ) {}

  async create(actor: AuthorizationActor, request: ConsultationRequest) {
    requireCreator(actor);
    if (request.subscriberId?.getValue() !== actor.userId)
      throw new NotFoundException();
    return this.uow.transaction(async (tx) => {
      const saved = await tx.create(request);
      await tx.history(
        RequestStatusHistory.create({
          consultationId: saved.id,
          toStatus: saved.status,
          reason: 'Initial creation',
          changedBy: UserId.create(actor.userId),
        }),
      );
      await tx.audit(actor.userId, 'create', saved.id.getValue());
      return saved;
    });
  }

  async list(
    actor: AuthorizationActor,
    filters: ConsultationRequestFilters = {},
    page?: PaginationParams,
    view: ListView = 'default',
  ) {
    const access = scope(actor, 'read');
    const mine =
      view === 'mine' ||
      (view === 'default' &&
        (access.kind === 'subscriber' || access.kind === 'participant'));
    const assigned =
      view === 'assigned' || (view === 'default' && access.kind === 'provider');
    if (mine) requirePermission(actor, ['subscriber'], 'consultation:read');
    if (assigned) requirePermission(actor, ['provider'], 'consultation:read');
    if (!mine && !assigned && access.kind !== 'staff')
      throw new NotFoundException();
    return this.uow.transaction(async (tx) => {
      if (assigned && !(await tx.lockProvider(actor.userId, false)))
        throw new NotFoundException();
      return tx.findAll(
        {
          ...filters,
          ...(mine
            ? { subscriberId: actor.userId }
            : assigned
              ? { assignedProviderId: actor.userId }
              : {}),
        },
        page,
      );
    });
  }

  async statistics(
    actor: AuthorizationActor,
    filters?: ConsultationRequestFilters,
  ) {
    requirePermission(
      actor,
      ['admin', 'analytics'],
      'consultation:view-statistics',
    );
    return this.uow.transaction((tx) => tx.getStatistics(filters));
  }

  async activeIds(actor: AuthorizationActor) {
    scope(actor, 'update-sla');
    return this.uow.transaction((tx) => tx.activeIds());
  }

  async withRecord<T>(
    actor: AuthorizationActor,
    id: string,
    action: Operation,
    work: (
      tx: ConsultationTransaction,
      request: ConsultationRequest,
    ) => Promise<T>,
  ) {
    const access = scope(actor, action);
    if (typeof id !== 'string' || !id.trim()) throw new NotFoundException();
    return this.uow.transaction(async (tx) => {
      const request = await tx.findScoped(id, access, action !== 'read');
      if (!request) throw new NotFoundException();
      return work(tx, request);
    });
  }

  changeDocument(
    actor: AuthorizationActor,
    id: string,
    documentId: string,
    action: DocumentAction,
    correlationId: string,
  ) {
    requirePermission(actor, ['admin'], 'documents:' + action);
    return this.withRecord(actor, id, 'manage-documents', async (tx) => {
      if (
        !(await tx.changeDocument(
          id,
          documentId,
          action,
          actor.userId,
          correlationId,
        ))
      )
        throw new NotFoundException();
      await tx.audit(actor.userId, 'document-' + action, id, {
        documentId,
        ...documentAudit(action, correlationId),
      });
    });
  }
  async get(actor: AuthorizationActor, id: string) {
    return this.withRecord(actor, id, 'read', (_tx, request) =>
      Promise.resolve(request),
    );
  }

  async transition(
    actor: AuthorizationActor,
    id: string,
    action: 'update' | 'complete' | 'cancel' | 'dispute' | 'assign',
    change: (request: ConsultationRequest) => void,
    reason?: string,
    target?: string,
  ) {
    return this.withRecord(actor, id, action, async (tx, request) => {
      const previous = request.status;
      const oldProvider = request.assignedProviderId?.getValue() ?? null;
      if (action === 'assign') {
        if (
          !target ||
          target === request.subscriberId?.getValue() ||
          !(await tx.lockProvider(target, true))
        )
          throw new NotFoundException();
      } else if ((action === 'complete' || action === 'update') && !oldProvider)
        throw new ConflictException('No assigned provider');
      try {
        change(request);
      } catch (error) {
        if (error instanceof Error) throw new ConflictException(error.message);
        throw error;
      }
      const saved = await tx.update(request);
      await tx.history(
        RequestStatusHistory.create({
          consultationId: saved.id,
          fromStatus: previous,
          toStatus: saved.status,
          reason,
          changedBy: UserId.create(actor.userId),
        }),
      );
      await tx.audit(
        actor.userId,
        action === 'assign' && oldProvider ? 'reassign' : action,
        id,
        {
          from: previous.getValue(),
          to: saved.status.getValue(),
          previousProvider: oldProvider,
          provider: saved.assignedProviderId?.getValue() ?? null,
        },
      );
      return saved;
    });
  }
}
