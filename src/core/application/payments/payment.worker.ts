import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  GATEWAY,
  DISPATCH,
  type Dispatcher,
  type Gateway,
} from '../../domain/payments/gateway';
import { enabled } from './payment.service';
import { applyEvidence } from './settlement';

const limit = 8;
const lease = (checks: number) => ({
  checks: { increment: 1 },
  nextCheck: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** checks)),
});
@Injectable()
export class PaymentWorker {
  private readonly logger = new Logger(PaymentWorker.name);
  constructor(
    private readonly db: PrismaService,
    @Inject(GATEWAY) private readonly gateway: Gateway | null,
    @Inject(DISPATCH) private readonly dispatch: Dispatcher | null,
  ) {}
  @Cron('*/30 * * * * *')
  async run() {
    const g = this.gateway;
    if (!enabled(g)) return;
    const { provider, environment, merchant } = g.account;
    const scope = { provider, environment, merchant };
    const due = { lte: new Date() };
    const batch = { orderBy: { nextCheck: 'asc' as const }, take: 25 };
    for (const event of await this.db.paymentProviderEvent.findMany({
      ...batch,
      where: { ...scope, processedAt: null, nextCheck: due },
    })) {
      const { id, checks, orderId, transactionId } = event;
      const claim = await this.db.paymentProviderEvent.updateMany({
        where: { id, checks, processedAt: null, nextCheck: due },
        data: lease(checks),
      });
      if (!claim.count) continue;
      try {
        const a = await this.db.paymentAttempt.findFirst({
          where: { ...scope, orderId },
        });
        const proof =
          a && checks < limit
            ? await this.inquire(g, orderId, transactionId)
            : null;
        if (!proof && checks + 1 < limit) continue;
        await this.db.$transaction(
          async (tx) => {
            const owned = await tx.paymentProviderEvent.updateMany({
              where: { id, checks: checks + 1, processedAt: null },
              data: { processedAt: new Date(), attemptId: a?.id },
            });
            if (!owned.count) return;
            const outcome = a
              ? await applyEvidence(tx, a.id, proof, transactionId)
              : 'unknown_order';
            await tx.paymentProviderEvent.update({
              where: { id },
              data: {
                outcome: proof ? outcome : a ? 'inquiry_unavailable' : outcome,
              },
            });
          },
          { isolationLevel: 'Serializable' },
        );
      } catch {
        this.logger.warn('Payment event deferred ' + id);
      }
    }
    for (const a of await this.db.paymentAttempt.findMany({
      ...batch,
      where: { ...scope, nextCheck: due },
      include: { settlement: { select: { transactionId: true } } },
    })) {
      const { id, checks, orderId } = a;
      if (
        !(
          await this.db.paymentAttempt.updateMany({
            where: { id, checks, nextCheck: due },
            data: lease(checks),
          })
        ).count
      )
        continue;
      const proof =
        orderId && checks < limit
          ? await this.inquire(g, orderId, a.settlement?.transactionId)
          : null;
      if (!proof && checks + 1 < limit && orderId) continue;
      try {
        await this.db.$transaction(
          async (tx) => {
            if (
              !(
                await tx.paymentAttempt.updateMany({
                  where: { id, checks: checks + 1, nextCheck: { not: null } },
                  data: { nextCheck: null },
                })
              ).count
            )
              return;
            const state = await applyEvidence(
              tx,
              id,
              proof,
              a.settlement?.transactionId,
              checks + 1 >= limit,
            );
            if (a.settlement && state === 'settled' && checks + 1 < limit) {
              await tx.paymentAttempt.update({
                where: { id },
                data: { nextCheck: new Date(Date.now() + 3600000) },
              });
            }
          },
          { isolationLevel: 'Serializable' },
        );
      } catch {
        this.logger.warn('Payment inquiry deferred ' + id);
      }
    }
    if (!this.dispatch) return;
    for (const job of await this.db.paymentOutbox.findMany({
      ...batch,
      where: {
        settlement: { ...scope, intent: { state: 'settled' } },
        deliveredAt: null,
        nextCheck: due,
        checks: { lt: limit },
      },
    })) {
      const { id, checks, settlementId } = job;
      if (
        !(
          await this.db.paymentOutbox.updateMany({
            where: { id, checks, nextCheck: due, deliveredAt: null },
            data: lease(checks),
          })
        ).count
      )
        continue;
      try {
        await this.dispatch.deliver(id, settlementId);
        await this.db.paymentOutbox.updateMany({
          where: { id, checks: checks + 1 },
          data: { deliveredAt: new Date() },
        });
      } catch {
        this.logger.warn('Settlement delivery deferred ' + id);
      }
    }
  }
  private async inquire(
    gateway: Gateway,
    orderId: string,
    transactionId?: string,
  ) {
    try {
      return await gateway.retrievePayment(orderId, transactionId);
    } catch {
      return null;
    }
  }
}
