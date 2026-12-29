import { major } from '../../../domain/payments/amount';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Refund } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { reconcileSource } from './reconcile-refund';
import {
  REFUND_GATEWAY,
  accountMatches,
  providerBalance,
  audit,
  capture,
  conflict,
  staffGrant,
  type RefundGateway,
  type Instruction,
  type Outcome,
  type Capture,
} from './refund-policy';

export function matchesRefund(input: Instruction, result: Outcome) {
  return (
    result.environment === 'test' &&
    result.provider === 'paymob' &&
    result.merchant === input.merchant &&
    result.integrationId === input.integrationId &&
    result.orderId === input.orderId &&
    result.requestId === input.requestId &&
    result.parent === input.parent &&
    result.amountMinor === input.amountMinor &&
    result.currency === input.currency &&
    result.refundId !== input.parent &&
    /^[1-9]\d*$/.test(result.refundId)
  );
}
function instruction(row: Refund, s: Capture): Instruction {
  return {
    provider: s.provider,
    merchant: s.merchant,
    environment: 'test',
    integrationId: s.attempt.integrationId,
    requestId: row.id,
    parent: s.transactionId,
    orderId: s.attempt.orderId!,
    currency: s.currency,
    amountMinor: row.amountMinor!,
  };
}

@Injectable()
export class RefundWorker {
  constructor(
    private readonly db: PrismaService,
    @Inject(REFUND_GATEWAY) private readonly gateway: RefundGateway | null,
  ) {}
  @Cron('*/30 * * * * *')
  async run() {
    const g = this.gateway;
    if (
      !g ||
      process.env.NODE_ENV !== 'test' ||
      g.account.environment !== 'test' ||
      g.account.provider !== 'paymob'
    )
      return;
    const rows = await this.db.refund.findMany({
      where: {
        stage: { in: ['queued', 'verifying', 'review'] },
        nextCheck: { lte: new Date() },
      },
      orderBy: { nextCheck: 'asc' },
      take: 25,
    });
    for (const row of rows) {
      try {
        await this.check(row, g);
      } catch {
        // A lost acknowledgement or failed local commit must never cause another payout.
        Logger.warn('Refund reconciliation deferred ' + row.id);
        await this.db.refund.updateMany({
          where: { id: row.id, stage: row.stage, nextCheck: row.nextCheck },
          data: { nextCheck: new Date(Date.now() + 60000) },
        });
      }
    }
  }
  private async check(row: Refund, g: RefundGateway) {
    const s = await this.db.paymentSettlement.findUniqueOrThrow({
      where: { id: row.settlementId! },
      include: { attempt: true, intent: true },
    });
    if (!accountMatches(s, g)) return;
    const input = instruction(row, s);
    if (row.stage === 'queued') {
      const total = await providerBalance(g, s);
      const send = await this.db.$transaction(
        async (tx) => {
          const { confirmed } = await capture(tx, s.id, row.userId);
          if (total !== confirmed) throw conflict();
          await staffGrant(tx, row.reviewedBy!, 'approve:refunds');
          await staffGrant(tx, row.processorId!, 'process:refunds');
          const claim = await tx.refund.updateMany({
            where: { id: row.id, stage: 'queued' },
            data: {
              stage: 'verifying',
              nextCheck: new Date(Date.now() + 60000),
            },
          });
          if (!claim.count) return false;
          await audit(
            tx,
            { ...row, stage: 'verifying' },
            row.processorId!,
            'submit',
          );
          return true;
        },
        { isolationLevel: 'Serializable' },
      );
      if (!send) return;
      await g.submit(input).catch(() => undefined);
    }
    const result = await g.inquire(input).catch(() => null);
    const total = await providerBalance(g, s);
    await this.db.$transaction(
      async (tx) => {
        const latest = await tx.refund.findUniqueOrThrow({
          where: { id: row.id },
        });
        if (!['review', 'verifying'].includes(latest.stage)) return;
        const { confirmed } = await capture(tx, s.id, row.userId);
        const expected =
          confirmed + (result?.state === 'confirmed' ? input.amountMinor : 0n);
        const actor = row.processorId!;
        const where = { id: row.id, stage: latest.stage };
        if (
          !result ||
          !matchesRefund(input, result) ||
          !['confirmed', 'failed'].includes(result.state) ||
          total !== expected ||
          result.totalMinor !== total ||
          expected > s.amountMinor
        ) {
          const held = await tx.refund.update({
            where,
            data: { stage: 'review', nextCheck: new Date(Date.now() + 60000) },
          });
          if (latest.stage !== 'review') await audit(tx, held, actor, 'review');
          return;
        }
        const providerKey = [
          s.provider,
          s.environment,
          s.merchant,
          result.refundId,
        ].join(':');
        if (result.state === 'failed') {
          const failed = await tx.refund.update({
            where,
            data: {
              stage: 'failed',
              status: 'rejected',
              providerKey,
              nextCheck: null,
            },
          });
          await audit(tx, failed, actor, 'failed', providerKey);
          return;
        }
        const ledger = await tx.transactionLog.create({
          data: {
            reference: s.ledgerId,
            userId: s.userId,
            type: 'refund',
            amountMinor: input.amountMinor,
            amount: major(input.amountMinor),
            currency: s.currency,
            status: 'paid',
            metadata: { refundId: row.id, settlementId: s.id, providerKey },
          },
        });
        const processed = await tx.refund.update({
          where,
          data: {
            status: 'processed',
            stage: 'confirmed',
            processedAt: new Date(),
            refundReference: result.refundId,
            providerKey,
            ledgerId: ledger.id,
            nextCheck: null,
          },
        });
        await reconcileSource(tx, s, expected === s.amountMinor, providerKey);
        await audit(tx, processed, actor, 'confirmed', providerKey);
      },
      { isolationLevel: 'Serializable' },
    );
  }
}
