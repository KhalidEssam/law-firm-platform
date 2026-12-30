import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcile, reviewer } from './operator.mjs';

test('review adapter accepts named decisions and keeps the session token out of SQL', async () => {
  const token = 'tf1_' + 'a'.repeat(43);
  const calls = [];
  const db = {
    query: (query, args) => {
      calls.push([query, args]);
      return { rows: [{ accepted: true }] };
    },
  };
  assert.throws(() => reviewer(db, 'ob1_' + 'a'.repeat(43)));
  const admin = reviewer(db, token);
  await admin.queue();
  await assert.rejects(admin.decide('auth0|a', true, 'incomplete'));
  assert.equal(await admin.decide('auth0|a', false, 'policy'), true);
  assert.equal(calls.length, 2);
  assert.ok(!JSON.stringify(calls).includes(token));
  assert.equal(calls[0][1][0], calls[1][1][3]);
});
test('reconciliation never accepts grant evidence for another customer or issuer', async () => {
  const rows = [
    'outage',
    'wrong',
    'shared',
    'empty',
    'elevated',
    'verified',
  ].map((sub) => ({ subject: 'auth0|' + sub }));
  const seen = [];
  const db = {
    query: (_, args) => {
      if (!args) return { rows };
      seen.push(args[2]);
      return { rows: [{ reconciled: args[2].length === 1 }] };
    },
  };
  const result = await reconcile(db, ({ subject, issuer }) => {
    if (subject === 'auth0|outage') throw new Error('temporary');
    return {
      issuer:
        subject === 'auth0|shared' ? 'https://rwaq.eu.auth0.com/' : issuer,
      subject: subject === 'auth0|wrong' ? 'auth0|other' : subject,
      roles:
        subject === 'auth0|empty'
          ? []
          : subject === 'auth0|elevated'
            ? ['user', 'admin']
            : ['user'],
    };
  });
  assert.deepEqual(result, { completed: 1, pending: 5 });
  assert.deepEqual(seen, [[], [], ['user']]);
});
