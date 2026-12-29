import {
  Injectable,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

// Test adapter only. No HTTP route and no client-controlled funding evidence.
@Injectable()
export class WalletService {
  constructor(private readonly db: PrismaService) {}
  async postTestEntry(userId: string, ledgerId: string) {
    if (process.env.NODE_ENV !== 'test')
      throw new ServiceUnavailableException();
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const entry = await tx.transactionLog.findFirst({
        where: {
          id: ledgerId,
          userId,
          currency: 'EGP',
          status: { in: ['paid', 'pending'] },
          metadata: { path: ['funding'], equals: 'wallet' },
          user: { deletedAt: null, profileStatus: 'active' },
        },
      });
      if (!entry?.amountMinor || entry.type === 'refund')
        throw new ConflictException('Missing wallet evidence');
      const key = { userId, currency: 'EGP' as const };
      const account =
        (await tx.walletAccount.findUnique({
          where: { userId_currency: key },
        })) ?? (await tx.walletAccount.create({ data: key }));
      const deltaMinor =
        entry.type === 'wallet_topup' ? entry.amountMinor : -entry.amountMinor;
      const existing = await tx.walletEntry.findUnique({ where: { ledgerId } });
      if (
        existing &&
        (existing.accountId !== account.id ||
          existing.deltaMinor !== deltaMinor ||
          entry.status !== 'paid')
      )
        throw new ConflictException('Inconsistent wallet history');
      if (!existing) {
        if (entry.status !== 'pending')
          throw new ConflictException('Reconcile prior payment');
        if (account.balanceMinor + deltaMinor < 0n)
          throw new ConflictException('Insufficient funds');
        await tx.transactionLog.update({
          where: { id: ledgerId, status: 'pending' },
          data: { status: 'paid' },
        });
        await tx.walletEntry.create({
          data: { ledgerId, accountId: account.id, deltaMinor },
        });
      }
      return tx.walletAccount.findUniqueOrThrow({ where: { id: account.id } });
    });
  }
}
