import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { WalletService } from '../../src/core/application/billing/wallet.service';
import type { Checks } from './ownership-assertions';

export async function exactMoney(c: Checks) {
  const { db, h, get, ids } = c;
  const userId = ids.other;
  const wallet = h.app.get(WalletService);
  const key = { userId, currency: 'EGP' as const };
  const isolated = !process.argv.includes('--local-rollback');
  const ledger = async (
    type: 'wallet_topup' | 'service_payment',
    amount: number,
  ) =>
    db.transactionLog.create({
      data: {
        ...key,
        type,
        amount,
        status: 'pending',
        metadata: { funding: 'wallet' },
      },
    });
  const topup = await ledger('wallet_topup', 10.05);
  assert.equal(topup.amountMinor, 1005n);
  const post = (id: string) => wallet.postTestEntry(userId, id);
  if (isolated) await Promise.all([post(topup.id), post(topup.id)]);
  else await post(topup.id);
  assert.equal((await post(topup.id)).balanceMinor, 1005n);
  const left = await ledger('service_payment', 7.01),
    right = await ledger('service_payment', 7.01);
  if (isolated) {
    const result = await Promise.allSettled([post(left.id), post(right.id)]);
    assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
    await assert.rejects(
      db.walletAccount.update({
        where: { userId_currency: key },
        data: { balanceMinor: 99n },
      }),
    );
    await assert.rejects(
      db.transactionLog.create({
        data: {
          ...key,
          type: 'service_payment',
          status: 'pending',
          amount: 100,
          amountMinor: 1n,
        },
      }),
      /Inconsistent minor units/,
    );
    await assert.rejects(
      db.walletEntry.delete({ where: { ledgerId: topup.id } }),
    );
  } else await post(left.id);
  assert.equal(
    await db.transactionLog.count({
      where: { id: { in: [left.id, right.id] }, status: 'paid' },
    }),
    1,
  );
  const account = await db.walletAccount.findUniqueOrThrow({
    where: { userId_currency: key },
    include: { entries: true },
  });
  assert.equal(account.balanceMinor, 304n);
  assert.equal(account.version, 2);
  assert.equal(
    account.entries.reduce((s, e) => s + e.deltaMinor, 0n),
    304n,
  );
  const id = randomUUID();
  await db.user.create({
    data: {
      id,
      username: id,
      email: id + '@example.invalid',
      profileStatus: 'active',
    },
  });
  const path = '/billing/transactions/user/' + id;
  await db.transactionLog.createMany({
    data: [
      {
        userId: id,
        type: 'subscription',
        amount: 100,
        currency: 'EGP',
        status: 'partially_refunded',
      },
      {
        userId: id,
        type: 'refund',
        amount: 25,
        currency: 'EGP',
        status: 'paid',
      },
    ],
  });
  const read = async () => (await get('staff', path + '/summary')).summary;
  const partial = await read();
  assert.equal(partial.totalDebits, 100);
  assert.equal(partial.netAmount, -75);
  assert.equal(partial.transactionCount, 2);
  for (const currency of ['SAR', 'USD', 'EUR'] as const)
    await db.transactionLog.create({
      data: {
        userId: id,
        type: 'subscription',
        amount: 10.05,
        currency,
        status: 'paid',
      },
    });
  const summary = await read();
  assert.equal(summary.totalDebits, null);
  assert.equal(summary.netAmount, null);
  assert.equal(summary.byCurrency.length, 4);
  assert.deepEqual(
    summary.byCurrency.map((s: { netMinor: string }) => s.netMinor),
    ['-7500', '-1005', '-1005', '-1005'],
  );
  assert.equal((await get('staff', path + '/total-spent')).totalSpent, null);
  console.log('FIN-05 wallet, grouped summaries and partial refunds verified');
}
