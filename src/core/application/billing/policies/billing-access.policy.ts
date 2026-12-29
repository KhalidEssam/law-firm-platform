import { Role, Permission } from '../../../../authorization/catalog';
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
const staff = [Role.SYSTEM_ADMIN, 'platform'];
const admins = [Role.SYSTEM_ADMIN];
const writes = {
  'invoice.create': Permission.CREATE_INVOICES,
  'invoice.pay': Permission.SETTLE_INVOICES,
  'invoice.overdue': Permission.UPDATE_INVOICES,
  'invoice.cancel': Permission.DELETE_INVOICES,
  'invoice.delete': Permission.DELETE_INVOICES,
  'transaction.subscription': Permission.CREATE_TRANSACTIONS,
  'transaction.topup': 'self',
  'transaction.service': 'self',
  'transaction.pay': Permission.SETTLE_TRANSACTIONS,
  'transaction.fail': Permission.UPDATE_TRANSACTIONS,
  'transaction.refund': Permission.REFUND_TRANSACTIONS,
  'dispute.create': 'self',
  'dispute.review': Permission.UPDATE_DISPUTES,
  'dispute.escalate': Permission.UPDATE_DISPUTES,
  'dispute.resolve': Permission.UPDATE_DISPUTES,
  'dispute.close': Permission.UPDATE_DISPUTES,
  'dispute.priority': Permission.UPDATE_DISPUTES,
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
    requirePermission(actor, staff, Permission.CREATE_INVOICES);
    requirePermission(actor, staff, Permission.UPDATE_SERVICE_USAGE);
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
      if (!hasPermission(actor, staff, Permission.UPDATE_DISPUTES))
        ownerId = actor.userId;
    } else
      requirePermission(
        actor,
        permission.startsWith('delete:') ? admins : staff,
        permission,
      );
    if (
      ['invoice.pay', 'transaction.pay', 'transaction.refund'].includes(
        operation,
      )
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
