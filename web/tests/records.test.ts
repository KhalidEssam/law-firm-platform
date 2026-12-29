import test from 'node:test';
import assert from 'node:assert/strict';
import { personalApi, Unavailable } from '../lib/records/api';
import {
  command,
  rights,
  accessible,
  method,
  paidDebits,
  refundable,
  transaction,
} from '../lib/records/contracts';
const user = '11111111-2222-4333-8444-555555555555';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const date = new Date().toISOString();
const actor = rights(
  ['user', 'subscriber'],
  ['read:payment-methods', 'read:support-tickets', 'update:support-tickets'],
);
const origin = 'https://api.invalid';
const sample = transaction.parse({
  id,
  userId: user,
  createdAt: date,
  type: 'subscription',
  amount: 0.1,
  currency: 'SAR',
  status: 'paid',
  isDebit: true,
  isCredit: false,
});
test('personal permissions keep client, user, subscriber and staff rights separate', () => {
  assert.equal(rights(['user'], ['read:payment-methods']).methods, false);
  assert.equal(rights(['partner'], ['read:support-tickets']).support, false);
  assert.equal(rights(['platform'], ['read:memberships']).renewal, false);
  assert.equal(rights(['admin'], ['create:support-tickets']).create, false);
  assert.equal(accessible('usage', rights(['partner'], []), false), true);
  assert.equal(accessible('support', actor, false), true);
  assert.equal(accessible('documents', rights(['client'], []), false), false);
  assert.equal(rights(['user'], ['read:support-tickets', null]).support, false);
});
test('commands reject foreign identities, privileged ticket fields and unconfirmed actions', () => {
  for (const input of [
    { op: 'clear' },
    { op: 'clear', confirm: 'on', userId: id },
    {
      op: 'create',
      category: 'complaint',
      subject: 'Issue',
      description: 'Some information about my issue',
      priority: 'high',
    },
    { op: 'event', enabled: true, channel: 'email', eventType: '*' },
    {
      op: 'refund',
      id,
      reason: 'Please review',
      amount: '0.001',
      confirm: 'on',
    },
    { op: 'renewal', id, version: date, enabled: 'false', confirm: 'on' },
    { op: 'evidence', version: date, id, note: '   ', confirm: 'on' },
  ])
    assert.equal(command.safeParse(input).success, false);
});
test('only the final four digits of an active instrument can reach rendering', () => {
  const row = method.parse({
    id,
    userId: user,
    type: 'credit_card',
    maskedDetails: '**** 1234567812341234',
    displayName: 'PRIVATE',
    isActive: true,
    isVerified: false,
    isDefault: true,
    isExpiringSoon: false,
  });
  assert.equal(row.maskedDetails, '1234');
  assert.doesNotMatch(JSON.stringify(row), /PRIVATE|12345678/);
});
test('separate currencies, exclude credits, pending and partial transactions, reject repeated refunds', () => {
  assert.deepEqual(
    paidDebits([
      sample,
      { ...sample, amount: 0.2 },
      { ...sample, currency: 'USD' },
      { ...sample, status: 'pending' },
      { ...sample, isCredit: true, isDebit: false },
    ]),
    [
      { currency: 'SAR', amount: 0.3 },
      { currency: 'USD', amount: 0.1 },
    ],
  );
  assert.deepEqual(paidDebits([{ ...sample, amount: 1.234 }]), []);
  assert.equal(
    refundable({ ...sample, status: 'partially_refunded' }, []),
    false,
  );
  assert.equal(
    refundable(sample, [
      {
        ...sample,
        transactionLogId: id,
        reason: 'Please review',
        status: 'pending',
      },
    ]),
    false,
  );
});
test('wrong membership, legacy staff detail and over-limit requests fail before writing', async () => {
  const calls: string[] = [];
  const api = personalApi(
    origin,
    'fixture',
    user,
    actor,
    [],
    false,
    async (url, init) => {
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.method, 'GET');
      const path = String(url).slice(origin.length);
      calls.push(path);
      if (path.startsWith('/billing/disputes/user/'))
        return Response.json({ disputes: [] });
      if (path.startsWith('/billing/transactions/user/'))
        return Response.json({ transactions: [sample] });
      if (path.startsWith('/billing/refunds/user/'))
        return Response.json({ refunds: [] });
      if (path.startsWith('/billing/invoices/'))
        return Response.json({
          invoice: {
            ...sample,
            invoiceNumber: 'INV',
            membershipId: user,
            dueDate: date,
            isOverdue: false,
          },
        });
      return Response.json({ transaction: sample });
    },
  );
  await assert.rejects(api.billing('disputes', id), new Unavailable(404));
  assert.deepEqual(calls, ['/billing/disputes/user/' + user]);
  await assert.rejects(
    api.invoices(
      {
        id,
        userId: user,
        tierId: 1,
        autoRenew: true,
        isActive: true,
        startDate: date,
        updatedAt: date,
      },
      id,
    ),
    new Unavailable(404),
  );
  await assert.rejects(
    api.write({
      op: 'refund',
      id,
      amount: 5,
      reason: 'Please check.',
      confirm: 'on',
    }),
    new Unavailable(409),
  );
  await assert.rejects(api.documents('opinions', id), new Unavailable(403));
});
test('stale support edits and foreign inbox rows cannot mutate', async () => {
  const api = personalApi(
    origin,
    'fixture',
    user,
    actor,
    [],
    true,
    async (url, init) => {
      assert.equal(init?.method, 'GET');
      return String(url).includes('/support-tickets/')
        ? Response.json({
            ticket: {
              ...sample,
              status: 'open',
              subscriberId: user,
              ticketNumber: 'T',
              subject: 'Some subject',
              description: 'Please check my contact details',
              category: 'general',
              priority: 'normal',
              isAssigned: false,
              isOverdue: false,
              updatedAt: date,
            },
          })
        : Response.json({
            success: true,
            data: {
              id,
              userId: id,
              title: 'Hidden',
              message: 'Hidden',
              createdAt: date,
              isRead: false,
            },
          });
    },
  );
  await assert.rejects(
    api.write({
      op: 'edit',
      id,
      version: '2022-01-01T00:00:00.000Z',
      subject: 'A different subject',
      description: 'Some updated information',
    }),
    new Unavailable(409),
  );
  await assert.rejects(
    api.write({ op: 'remove', id, confirm: 'on' }),
    new Unavailable(404),
  );
});
