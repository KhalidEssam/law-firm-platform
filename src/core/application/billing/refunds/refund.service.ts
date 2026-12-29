import { Role, Permission } from '../../../../authorization/catalog';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Refund } from '@prisma/client';
import { isUUID } from 'class-validator';
import { PrismaService } from '../../../../prisma/prisma.service';
import { minor } from '../../../domain/payments/gateway';
import {
  requirePermission,
  type AuthorizationActor,
} from '../../auth/authorization-actor';
import { selfId } from '../policies/billing-access.policy';
import type { RequestRefundDto, ReviewRefundDto } from '../dto/refund.dto';
import {
  accountMatches,
  providerBalance,
  audit,
  capture,
  conflict,
  independent,
  REFUND_GATEWAY,
  staffGrant,
  type RefundGateway,
  type Tx,
} from './refund-policy';

@Injectable()
export class RefundService {
  constructor(
    private readonly db: PrismaService,
    @Inject(REFUND_GATEWAY) private readonly gateway: RefundGateway | null,
  ) {}
  private async transaction(work: (tx: Tx) => Promise<Refund>) {
    for (let i = 0; ; i++) {
      try {
        return await this.db.$transaction(work, {
          isolationLevel: 'Serializable',
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2034', 'P2002', 'P2025'].includes(error.code)
        )
          throw error;
        if (i >= 2) throw conflict();
      }
    }
  }
  async request(actor: AuthorizationActor, dto: RequestRefundDto) {
    const userId = selfId(actor, dto.userId);
    const { paymentId, transactionLogId, reason, requestKey } = dto;
    const amountMinor = minor(dto.amount, 'EGP');
    if (
      !amountMinor ||
      !isUUID(requestKey, 4) ||
      !reason?.trim() ||
      !!paymentId === !!transactionLogId ||
      !(paymentId ?? transactionLogId)?.trim() ||
      (paymentId != null && transactionLogId != null)
    )
      throw new BadRequestException(
        'Supply one source, a UUID v4 requestKey and an exact positive amount',
      );
    return this.transaction(async (tx) => {
      const source = await tx.paymentSettlement.findFirst({
        where: {
          userId,
          ...(paymentId
            ? { sourceType: 'membership', intent: { sourceId: paymentId } }
            : { ledgerId: transactionLogId }),
        },
      });
      if (!source) throw new NotFoundException();
      if (dto.currency !== undefined && dto.currency !== source.currency)
        throw new BadRequestException('Currency mismatch');
      const previous = await tx.refund.findUnique({
        where: { userId_requestKey: { userId, requestKey } },
      });
      if (previous) {
        if (
          previous.settlementId !== source.id ||
          previous.amountMinor !== amountMinor ||
          previous.reason !== reason
        )
          throw new ConflictException('Idempotency key reused');
        if (
          !(await tx.transactionLog.findFirst({
            where: { id: source.ledgerId, userId },
          }))
        )
          throw new NotFoundException();
        return previous;
      }
      const { available, s } = await capture(tx, source.id, userId);
      if (!accountMatches(s, this.gateway)) throw new ForbiddenException();
      if (available < amountMinor)
        throw new ConflictException('Insufficient refundable balance');
      const row = await tx.refund.create({
        data: {
          userId,
          requestKey,
          transactionLogId,
          paymentId,
          amount: dto.amount,
          amountMinor,
          currency: s.currency,
          settlementId: s.id,
          reason,
          stage: 'requested',
        },
      });
      await audit(tx, row, userId, 'request');
      return row;
    });
  }
  async review(
    actor: AuthorizationActor,
    id: string,
    dto: ReviewRefundDto,
    approve: boolean,
  ) {
    requirePermission(
      actor,
      ['platform', Role.SYSTEM_ADMIN],
      Permission.APPROVE_REFUNDS,
    );
    const prior = await this.db.refund.findUnique({
      where: { id },
      include: { settlement: { include: { attempt: true, intent: true } } },
    });
    if (!prior) throw new NotFoundException();
    independent(prior.userId, actor.userId);
    if (!prior.settlement || prior.stage !== 'requested') throw conflict();
    const g = this.gateway;
    if (!accountMatches(prior.settlement, g)) throw new ForbiddenException();
    const known = approve ? await providerBalance(g, prior.settlement) : null;
    return this.transaction(async (tx) => {
      await staffGrant(tx, actor.userId, Permission.APPROVE_REFUNDS);
      if (approve) {
        const { available, confirmed } = await capture(
          tx,
          prior.settlementId!,
          prior.userId,
        );
        if (
          known !== confirmed ||
          !prior.amountMinor ||
          prior.amountMinor > available
        )
          throw conflict();
      }
      const row = await tx.refund.update({
        where: { id, stage: 'requested', status: 'pending' },
        data: {
          reviewedBy: actor.userId,
          reviewedAt: new Date(),
          reviewNotes: dto.reviewNotes,
          status: approve ? 'approved' : 'rejected',
          stage: approve ? 'reserved' : 'rejected',
        },
      });
      await audit(tx, row, actor.userId, approve ? 'approve' : 'reject');
      return row;
    });
  }
  async queue(actor: AuthorizationActor, id: string) {
    requirePermission(
      actor,
      ['platform', Role.SYSTEM_ADMIN],
      Permission.PROCESS_REFUNDS,
    );
    if (process.env.NODE_ENV !== 'test' || !this.gateway)
      throw new ForbiddenException();
    return this.transaction(async (tx) => {
      const prior = await tx.refund.findUnique({ where: { id } });
      if (!prior) throw new NotFoundException();
      independent(prior.userId, actor.userId, prior.reviewedBy);
      if (!prior.settlementId || !prior.reviewedBy) throw conflict();
      await staffGrant(tx, actor.userId, Permission.PROCESS_REFUNDS);
      await staffGrant(tx, prior.reviewedBy, Permission.APPROVE_REFUNDS);
      if (prior.processorId === actor.userId) return prior;
      if (prior.stage !== 'reserved') throw conflict();
      const { s } = await capture(tx, prior.settlementId, prior.userId);
      if (!accountMatches(s, this.gateway)) throw new ForbiddenException();
      const row = await tx.refund.update({
        where: { id, stage: 'reserved' },
        data: {
          stage: 'queued',
          processorId: actor.userId,
          nextCheck: new Date(),
        },
      });
      await audit(tx, row, actor.userId, 'queue');
      return row;
    });
  }
}
