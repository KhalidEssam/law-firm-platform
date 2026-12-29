import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { type PaymentSource, type PaymentIntent, Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  requireActiveActor,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { GATEWAY, type Gateway } from '../../domain/payments/gateway';
import { snapshot } from './payment-source';

export function enabled(gateway: Gateway | null): gateway is Gateway {
  return (
    process.env.NODE_ENV === 'test' &&
    gateway?.account.environment === 'test' &&
    gateway.account.provider === 'paymob'
  );
}
function view(intent: PaymentIntent) {
  const { id, sourceType, sourceId, state, currency, amountMinor } = intent;
  return {
    id,
    sourceType,
    sourceId,
    state,
    currency,
    amountMinor: amountMinor.toString(),
  };
}
@Injectable()
export class PaymentService {
  constructor(
    private readonly db: PrismaService,
    @Inject(GATEWAY) private readonly gateway: Gateway | null,
  ) {}
  async get(actor: AuthorizationActor, id: string) {
    requireActiveActor(actor);
    const intent = await this.db.paymentIntent.findFirst({
      where: { id, userId: actor.userId },
      include: { settlement: { select: { id: true } } },
    });
    if (!intent) throw new NotFoundException();
    return {
      ...view(intent),
      settlementReference:
        intent.state === 'settled' ? intent.settlement?.id : undefined,
    };
  }
  async create(
    actor: AuthorizationActor,
    sourceType: PaymentSource,
    sourceId: string,
    requestKey: string,
  ) {
    requireActiveActor(actor);
    if (!isUUID(requestKey, '4'))
      throw new BadRequestException('A UUID v4 Idempotency-Key is required');
    const gateway = this.gateway;
    if (!enabled(gateway)) throw new ServiceUnavailableException();
    const { userId } = actor;
    const replay = async () => {
      const existing = await this.db.paymentAttempt.findUnique({
        where: { userId_requestKey: { userId, requestKey } },
        include: { intent: true },
      });
      if (!existing) return;
      if (
        existing.intent.sourceType !== sourceType ||
        existing.intent.sourceId !== sourceId
      )
        throw new ConflictException('Key already used');
      return view(existing.intent);
    };
    const prior = await replay();
    if (prior) return prior;
    const reserve = () =>
      this.db.$transaction(
        async (tx) => {
          const source = await snapshot(tx, userId, sourceType, sourceId);
          if (!source) throw new NotFoundException();
          const { amountMinor, currency, obligationId, sourceRevision } =
            source;
          if (
            await tx.paymentIntent.findFirst({
              where: {
                sourceType,
                obligationId,
                state: { notIn: ['failed', 'expired', 'cancelled'] },
              },
            })
          )
            throw new ConflictException('Checkout already exists');
          return tx.paymentAttempt.create({
            data: {
              userId,
              requestKey,
              ...gateway.account,
              nextCheck: new Date(Date.now() + 120000),
              intent: {
                create: {
                  userId,
                  sourceType,
                  sourceId,
                  amountMinor,
                  currency,
                  obligationId,
                  sourceRevision,
                },
              },
            },
            include: { intent: true },
          });
        },
        { isolationLevel: 'Serializable' },
      );
    const attempt = await reserve().catch(async (error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        return null;
      throw error;
    });
    if (!attempt) {
      const duplicate = await replay();
      if (duplicate) return duplicate;
      throw new ConflictException();
    }
    // Never retry a remote creation on an ambiguous timeout.
    try {
      const checkout = await gateway.createCheckout({
        amountMinor: attempt.intent.amountMinor,
        currency: attempt.intent.currency,
        reference: attempt.id,
      });
      const intent = await this.db.$transaction(async (tx) => {
        await tx.paymentAttempt.update({
          where: { id: attempt.id, state: 'created' },
          data: {
            state: 'pending',
            orderId: checkout.orderId,
            nextCheck: new Date(Date.now() + 60000),
          },
        });
        return tx.paymentIntent.update({
          where: { id: attempt.intentId },
          data: { state: 'pending' },
        });
      });
      return { ...view(intent), clientSecret: checkout.clientSecret };
    } catch {
      throw new ServiceUnavailableException('Checkout requires verification');
    }
  }
  async receive(raw: Buffer | undefined, signature: string) {
    if (!enabled(this.gateway)) throw new ServiceUnavailableException();
    if (!raw) throw new UnauthorizedException();
    let event: ReturnType<Gateway['verifyWebhook']>;
    try {
      event = this.gateway.verifyWebhook(raw, signature);
    } catch {
      throw new UnauthorizedException();
    }
    const { provider, merchant, environment } = this.gateway.account;
    const { child, ...notice } = event;
    await this.db.$transaction(async (tx) => {
      // A child of an unsettled authorization may itself be the capture.
      const parent = child
        ? await tx.paymentAttempt.findFirst({
            where: {
              provider,
              merchant,
              environment,
              orderId: notice.orderId,
              settlement: { isNot: null },
            },
          })
        : null;
      const created = await tx.paymentProviderEvent.createMany({
        data: [
          {
            provider,
            merchant,
            environment,
            ...notice,
            ...(parent
              ? { outcome: 'child_inquiry', processedAt: new Date() }
              : {}),
          },
        ],
        skipDuplicates: true,
      });
      if (parent && created.count) {
        const wake = await tx.refund.updateMany({
          where: {
            stage: { in: ['verifying', 'review'] },
            settlement: {
              provider,
              merchant,
              environment,
              attempt: { orderId: notice.orderId },
            },
          },
          data: { nextCheck: new Date() },
        });
        if (!wake.count)
          await tx.paymentAttempt.update({
            where: { id: parent.id },
            data: { nextCheck: new Date(), checks: 0 },
          });
      }
    });
    return { accepted: true };
  }
}
