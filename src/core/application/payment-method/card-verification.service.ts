import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  BadRequestException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type MethodState } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  GATEWAY,
  type Gateway,
  type CardNotice,
} from '../../domain/payments/gateway';
import {
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { expiry } from '../../domain/payment-method/value-objects/payment-method.vo';
import { methodEvent, usableMethod } from './method-policy';

const graph = {
  token: true,
  method: true,
  consent: {
    include: { attempt: { include: { settlement: true, intent: true } } },
  },
} as const;
type Verification = Prisma.PaymentMethodVerificationGetPayload<{
  include: typeof graph;
}>;
type Tx = Prisma.TransactionClient;
function retry() {
  return new Date(Date.now() + 60000);
}
@Injectable()
export class CardVerificationService {
  constructor(
    private readonly db: PrismaService,
    @Inject(GATEWAY) private readonly gateway: Gateway | null,
  ) {}
  private active() {
    const g = this.gateway;
    if (
      process.env.NODE_ENV !== 'test' ||
      !g?.vault ||
      g.account.provider !== 'paymob' ||
      g.account.environment !== 'test'
    )
      throw new ServiceUnavailableException('Card provider unavailable');
    return { vault: g.vault, account: g.account };
  }
  async receive(notice: CardNotice) {
    const { account } = this.active();
    await this.db.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findFirst({
        where: { ...account, orderId: notice.orderId },
        include: { cardConsent: true },
      });
      if (!attempt?.cardConsent || attempt.cardConsent.withdrawnAt) return;
      const attemptId = attempt.id;
      await tx.$queryRaw`SELECT "attemptId" FROM "PaymentMethodVerification" WHERE "attemptId"=${attemptId} FOR UPDATE`;
      const current = await tx.paymentMethodVerification.findUniqueOrThrow({
        where: { attemptId },
        include: graph,
      });
      if (
        current.state !== 'pending' ||
        current.token?.eventKey === notice.eventKey
      )
        return;
      if (current.expiresAt <= new Date())
        return this.stop(tx, current, 'expired');
      const { orderId: _, ...data } = notice;
      const result = await tx.paymentMethodToken.createMany({
        data: [{ ...data, ...account, attemptId }],
        skipDuplicates: true,
      });
      if (!result.count) return this.stop(tx, current, 'review');
      await tx.paymentMethodDelivery.update({
        where: { attemptId },
        data: { nextCheck: new Date() },
      });
      await methodEvent(tx, attempt.userId, 'token_received', {
        attemptId,
        eventKey: notice.eventKey,
      });
    });
  }
  private async stop(tx: Tx, v: Verification, state: MethodState) {
    const { attemptId, methodId } = v;
    await tx.paymentMethodVerification.update({
      where: { attemptId },
      data: { state },
    });
    await tx.paymentMethodDelivery.update({
      where: { attemptId },
      data: { nextCheck: null },
    });
    await tx.paymentMethodToken.updateMany({
      where: { attemptId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (methodId)
      await tx.paymentMethod.update({
        where: { id: methodId },
        data: {
          state,
          isActive: false,
          isDefault: false,
          revision: { increment: 1 },
          updatedAt: new Date(),
        },
      });
    await methodEvent(tx, v.consent.userId, state, {
      attemptId,
      methodId: methodId ?? undefined,
    });
  }
  @Cron('*/30 * * * * *')
  async run() {
    if (!this.gateway?.vault || process.env.NODE_ENV !== 'test') return;
    const jobs = await this.db.paymentMethodDelivery.findMany({
      where: { nextCheck: { lte: new Date() } },
      orderBy: { nextCheck: 'asc' },
      take: 25,
    });
    for (const job of jobs) {
      try {
        const result = await this.db.paymentMethodDelivery.updateMany({
          where: { attemptId: job.attemptId, nextCheck: job.nextCheck },
          data: { nextCheck: retry(), attempts: { increment: 1 } },
        });
        if (result.count) await this.check(job.attemptId);
      } catch {
        Logger.warn('Deferred payment method verification');
      }
    }
  }
  async refresh(actor: AuthorizationActor, id: string) {
    requirePermission(actor, ['system'], 'verify:payment-methods');
    this.active();
    const method = await this.db.paymentMethod.findFirst({
      where: { id, deletedAt: null },
      include: { verification: true },
    });
    if (!method) throw new NotFoundException();
    if (!method.verification)
      throw new ConflictException('A consented checkout is required');
    await this.check(method.verification.attemptId, actor.userId);
    const row = await this.db.paymentMethod.findUniqueOrThrow({
      where: { id },
    });
    return { id, state: row.state };
  }
  private async check(attemptId: string, actorId?: string) {
    const { account, vault } = this.active();
    const prior = await this.db.paymentMethodVerification.findUniqueOrThrow({
      where: { attemptId },
      include: graph,
    });
    const order = prior.consent.attempt.orderId;
    const proof =
      prior.token && order && !prior.token.revokedAt
        ? await vault
            .lookup(order, prior.token.providerTokenId)
            .catch(() => null)
        : null;
    await this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "attemptId" FROM "PaymentMethodVerification" WHERE "attemptId"=${attemptId} FOR UPDATE`;
        const v = await tx.paymentMethodVerification.findUniqueOrThrow({
          where: { attemptId },
          include: graph,
        });
        const { token, consent, method } = v;
        const { attempt: a, userId } = consent;
        const s = a.settlement,
          now = new Date();
        if (
          !['pending', 'verified'].includes(v.state) ||
          consent.withdrawnAt ||
          token?.revokedAt ||
          method?.deletedAt
        )
          return;
        if (
          (v.state === 'pending' && v.expiresAt <= now) ||
          (method?.expiresAt && method.expiresAt <= now)
        )
          return this.stop(tx, v, 'expired');
        if (['failed', 'cancelled', 'expired'].includes(a.state))
          return this.stop(tx, v, 'failed');
        if (
          [
            'reversed',
            'partially_refunded',
            'refunded',
            'reconciliation_required',
          ].includes(a.state)
        )
          return this.stop(tx, v, 'review');
        if (!proof || !token || !s || a.state !== 'settled') {
          if (actorId)
            throw new ServiceUnavailableException('Evidence pending');
          return;
        }
        if (!proof.active) return this.stop(tx, v, 'revoked');
        const end = expiry(proof.expiryMonth, proof.expiryYear);
        if (!end || end <= now) return this.stop(tx, v, 'expired');
        if (
          a.userId !== userId ||
          s.userId !== userId ||
          a.intent.userId !== userId ||
          a.intent.state !== 'settled' ||
          s.intentId !== a.intentId ||
          s.currency !== 'EGP' ||
          s.amountMinor !== a.intent.amountMinor ||
          [a, token, proof].some(
            (x) =>
              x.provider !== account.provider ||
              x.environment !== account.environment ||
              x.merchant !== account.merchant ||
              x.integrationId !== account.integrationId,
          ) ||
          s.provider !== account.provider ||
          s.environment !== account.environment ||
          s.merchant !== account.merchant ||
          proof.orderId !== a.orderId ||
          proof.customerId !== userId ||
          proof.reference !== a.id ||
          proof.transactionId !== s.transactionId ||
          proof.providerTokenId !== token.providerTokenId ||
          proof.fingerprint !== token.fingerprint ||
          proof.lastFour !== token.lastFour ||
          !['credit_card', 'debit_card'].includes(proof.type) ||
          (method &&
            (method.userId !== userId ||
              method.type !== proof.type ||
              method.expiresAt?.getTime() !== end.getTime())) ||
          !(await tx.user.findFirst({
            where: { id: userId, profileStatus: 'active', deletedAt: null },
          }))
        )
          return this.stop(tx, v, 'review');
        const saved =
          method ??
          (await tx.paymentMethod.create({
            data: {
              userId,
              type: proof.type,
              isActive: true,
              state: 'verified',
              expiresAt: end,
              details: {
                type: 'card',
                data: {
                  cardNumber: token.lastFour,
                  expiryMonth: proof.expiryMonth,
                  expiryYear: proof.expiryYear,
                },
              },
            },
          }));
        await tx.paymentMethodVerification.update({
          where: { attemptId },
          data: { state: 'verified', verifiedAt: now, methodId: saved.id },
        });
        await tx.paymentMethodDelivery.update({
          where: { attemptId },
          data: { nextCheck: new Date(Date.now() + 3600000), attempts: 0 },
        });
        await methodEvent(tx, userId, method ? 'rechecked' : 'verified', {
          attemptId,
          methodId: saved.id,
          ...(actorId ? { actorId } : {}),
        });
      },
      { isolationLevel: 'Serializable' },
    );
  }
  async record(
    actor: AuthorizationActor,
    id: string,
    eventId: string,
    kind: 'failed' | 'used',
  ) {
    requirePermission(actor, ['system'], 'record:payment-methods');
    if (typeof eventId !== 'string' || !eventId || !/^\d{1,19}$/.test(eventId))
      throw new BadRequestException('Provider event ID required');
    const { vault, account } = this.active();
    const outcome = await vault.outcome(eventId).catch(() => {
      throw new ServiceUnavailableException('Usage evidence unavailable');
    });
    if (
      !outcome ||
      outcome.eventId !== eventId ||
      outcome.outcome !== kind ||
      outcome.environment !== 'test' ||
      outcome.provider !== 'paymob' ||
      outcome.merchant !== account.merchant ||
      outcome.integrationId !== account.integrationId
    )
      throw new ForbiddenException();
    const eventKey = [
      'paymob',
      'test',
      account.merchant,
      'usage',
      eventId,
    ].join(':');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PaymentMethod" WHERE id=${id} FOR UPDATE`;
      const row = await tx.paymentMethod.findFirst({
        where: { id, deletedAt: null },
        include: { verification: { include: { token: true } } },
      });
      if (
        !row ||
        row.verification?.token?.providerTokenId !== outcome.providerTokenId ||
        row.verification.token.merchant !== account.merchant ||
        row.verification.token.integrationId !== account.integrationId
      )
        throw new NotFoundException();
      const previous = await tx.paymentMethodEvent.findUnique({
        where: { eventKey },
      });
      if (previous && previous.methodId !== id) throw new ConflictException();
      let count = row.failedAttempts;
      if (!previous) {
        if (
          !(await tx.paymentMethod.findFirst({
            where: { id, ...usableMethod() },
          }))
        )
          throw new ConflictException();
        if (kind === 'failed') count++;
        await tx.paymentMethod.update({
          where: { id },
          data: {
            failedAttempts: count,
            ...(kind === 'used' ? { lastUsedAt: new Date() } : {}),
            ...(count >= 3
              ? { isActive: false, isDefault: false, state: 'failed' }
              : {}),
            updatedAt: new Date(),
            revision: { increment: 1 },
          },
        });
        if (count >= 3)
          await this.stop(
            tx,
            await tx.paymentMethodVerification.findUniqueOrThrow({
              where: { methodId: id },
              include: graph,
            }),
            'failed',
          );
        await methodEvent(tx, row.userId, kind, {
          methodId: id,
          actorId: actor.userId,
          eventKey,
        });
      }
      return {
        id,
        failedAttempts: count,
        isBlocked: count >= 3,
        isActive: row.isActive && count < 3,
      };
    });
  }
}
