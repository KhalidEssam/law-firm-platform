import { FinancialEvidencePolicy } from '../../auth/financial-evidence.policy';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthorizationActor,
  hasPermission,
  requireActiveActor,
  requirePermission,
} from '../../auth/authorization-actor';
import {
  BILLING_UNIT_OF_WORK,
  type IBillingUnitOfWork,
  type BillingTransaction,
} from '../../../domain/billing/ports/billing.uow';

type Resource = 'invoices' | 'transactions' | 'refunds' | 'disputes';
const staff = ['system admin', 'platform'];
const admins = ['system admin'];
const writes = {
  'invoice.create': 'create:invoices',
  'invoice.pay': 'settle:invoices',
  'invoice.overdue': 'update:invoices',
  'invoice.cancel': 'delete:invoices',
  'invoice.delete': 'delete:invoices',
  'transaction.subscription': 'create:transactions',
  'transaction.topup': 'self',
  'transaction.service': 'self',
  'transaction.pay': 'settle:transactions',
  'transaction.fail': 'update:transactions',
  'transaction.refund': 'refund:transactions',
  'refund.request': 'self',
  'refund.approve': 'approve:refunds',
  'refund.reject': 'approve:refunds',
  'refund.process': 'process:refunds',
  'refund.delete': 'delete:refunds',
  'dispute.create': 'self',
  'dispute.review': 'update:disputes',
  'dispute.escalate': 'update:disputes',
  'dispute.resolve': 'update:disputes',
  'dispute.close': 'update:disputes',
  'dispute.priority': 'update:disputes',
  'dispute.evidence': 'ownerOrStaff',
  'dispute.delete': 'delete:disputes',
} as const;

function requireBillingActor(actor: AuthorizationActor) {
  requireActiveActor(actor);
  if (!actor.roles.some((role) => ['user', 'partner', ...staff].includes(role)))
    throw new ForbiddenException();
}

export function selfId(actor: AuthorizationActor, claimed?: string) {
  requireBillingActor(actor);
  if (claimed !== undefined && claimed !== actor.userId)
    throw new NotFoundException();
  return actor.userId;
}

@Injectable()
export class BillingAccessPolicy {
  constructor(
    @Inject(BILLING_UNIT_OF_WORK) private readonly uow: IBillingUnitOfWork,
    private readonly evidence: FinancialEvidencePolicy = new FinancialEvidencePolicy(),
  ) {}

  staffRead(actor: AuthorizationActor, resource: Resource) {
    requirePermission(actor, staff, 'read:' + resource);
    return this.uow;
  }

  // An absent owner filter is reserved for staff with the matching grant.
  read(actor: AuthorizationActor, resource: Resource) {
    requireBillingActor(actor);
    const ownerId = hasPermission(actor, staff, 'read:' + resource)
      ? undefined
      : actor.userId;
    return { db: this.uow, ownerId };
  }

  userRead(actor: AuthorizationActor, resource: Resource, userId: string) {
    const { db, ownerId } = this.read(actor, resource);
    if (!userId?.trim() || (ownerId !== undefined && ownerId !== userId))
      throw new NotFoundException();
    return db;
  }

  requireUsageIssuer(actor: AuthorizationActor) {
    requirePermission(actor, staff, 'create:invoices');
    requirePermission(actor, staff, 'update:service-usage');
  }

  async write<T extends { id: string } | null>(
    actor: AuthorizationActor,
    operation: keyof typeof writes,
    work: (tx: BillingTransaction, ownerId: string | undefined) => Promise<T>,
  ): Promise<T> {
    requireBillingActor(actor);
    const permission = writes[operation];
    let ownerId: string | undefined;
    if (permission === 'self') ownerId = actor.userId;
    else if (permission === 'ownerOrStaff') {
      if (!hasPermission(actor, staff, 'update:disputes'))
        ownerId = actor.userId;
    } else
      requirePermission(
        actor,
        permission.startsWith('delete:') ? admins : staff,
        permission,
      );
    if (
      [
        'invoice.pay',
        'transaction.pay',
        'transaction.refund',
        'refund.process',
      ].includes(operation)
    )
      this.evidence.requireSettlement();
    return this.uow.transaction(async (tx) => {
      const result = await work(tx, ownerId);
      if (result)
        await tx.audit(actor.userId, 'billing.' + operation, result.id);
      return result;
    });
  }

  async membershipRead<T>(
    actor: AuthorizationActor,
    membershipId: string,
    work: (tx: BillingTransaction, ownerId: string | undefined) => Promise<T>,
  ) {
    const { ownerId } = this.read(actor, 'invoices');
    return this.uow.transaction(async (tx) => {
      if (!(await tx.lockSource('membership', membershipId, ownerId)))
        throw new NotFoundException();
      return work(tx, ownerId);
    });
  }
}
