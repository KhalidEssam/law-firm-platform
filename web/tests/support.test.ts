import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supportApi, revision } from '../lib/support/api';
import {
  actions,
  supportRights,
  command,
  period,
  filters,
  type Ticket,
  type Command,
} from '../lib/support/contracts';
import { Unavailable } from '../lib/records/api';

const self = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222',
  id = '33333333-3333-4333-8333-333333333333',
  subscriberId = '44444444-4444-4444-8444-444444444444';
const date = '2026-12-27T12:00:00.000Z';
const ticket: Ticket = {
  id,
  subscriberId,
  subject: 'Example complaint',
  description: 'Staff ticket description',
  status: 'open',
  category: 'complaint',
  priority: 'high',
  assignedTo: self,
  isAssigned: true,
  isOverdue: true,
  ageInDays: 6,
  ticketNumber: 'TKT-ABC1-12EF',
  createdAt: date,
  updatedAt: date,
};
const permissions = [
  'read',
  'report',
  'update',
  'assign',
  'manage',
  'delete',
].map((p) => p + ':support-tickets');
const agent = supportRights(['support_agent', 'user'], permissions);
const supervisor = supportRights(['admin', 'user'], permissions);
const system = supportRights(['system_admin'], permissions);
const denied = (status: number) => (e: unknown) =>
  e instanceof Unavailable && e.status === status;
const resolve: Command = {
  op: 'resolve',
  id,
  revision: revision(ticket),
  confirm: 'yes',
};

test('staff roles and individual support permissions remain separate', () => {
  for (const role of [
    'lawyer',
    'provider',
    'subscriber',
    'user',
    'platform_admin',
    'manager',
  ])
    assert.equal(supportRights([role], permissions).read, false);
  assert.equal(
    supportRights(['admin'], ['report:support-tickets']).report,
    false,
  );
  assert.equal(supportRights(['support agent'], permissions).report, false);
  assert.equal(
    supportRights(['platform'], ['read:support-tickets']).report,
    false,
  );
  assert.deepEqual(actions(agent, self, ticket), ['start-progress', 'resolve']);
  assert.deepEqual(actions(agent, self, { ...ticket, assignedTo: other }), []);
  assert.deepEqual(actions(supervisor, self, ticket), ['assign', 'priority']);
  assert.deepEqual(
    actions(supervisor, self, { ...ticket, status: 'resolved' }),
    ['priority', 'close', 'reopen'],
  );
  assert.deepEqual(actions(supervisor, self, { ...ticket, status: 'closed' }), [
    'reopen',
  ]);
  assert.deepEqual(actions(system, self, { ...ticket, status: 'closed' }), [
    'reopen',
    'delete',
  ]);
  assert.deepEqual(
    actions(system, self, { ...ticket, subscriberId: self }),
    [],
  );
  assert.deepEqual(
    actions(supportRights(['support agent', 'admin'], permissions), self, {
      ...ticket,
      status: 'in_progress',
    }),
    ['resolve', 'assign', 'priority'],
  );
});
test('strict support DTOs and inclusive report periods reject malformed input', () => {
  for (const input of [
    { ...resolve, subscriberId },
    { ...resolve, assignedTo: self },
    { ...resolve, confirm: 'no' },
    { ...resolve, op: 'reply' },
    { ...resolve, op: 'priority', priority: 'critical' },
  ])
    assert.equal(command.safeParse(input).success, false);
  for (const input of [
    { view: 'all', subscriberId },
    { view: 'mine', agent: other },
    { view: 'mine', status: 'open' },
    { view: 'all', page: '10002' },
    { view: 'agent' },
    { view: 'overdue', maxAgeDays: '3651' },
    { view: 'open', orderBy: 'description' },
  ])
    assert.equal(filters.safeParse(input).success, false);
  assert.equal(
    period.safeParse({ fromDate: '2024-01-01', toDate: '2024-12-31' }).success,
    true,
  );
  for (const input of [
    { fromDate: '2024-01-01', toDate: '2025-01-01' },
    { fromDate: '2024-02-31' },
    { fromDate: '2025-01-01', toDate: '2024-12-31' },
  ])
    assert.equal(period.safeParse(input).success, false);
});
test('agent reads use self, suppress foreign rows and block report requests before fetching', async () => {
  const seen: string[] = [];
  const api = supportApi(
    'https://api.invalid',
    'private',
    self,
    agent,
    async (url, init) => {
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.cache, 'no-store');
      assert.equal(
        new Headers(init?.headers).get('authorization'),
        'Bearer private',
      );
      seen.push(String(url));
      if (String(url).endsWith('/workload'))
        return Response.json({
          workload: { assignedTo: other, open: 1, inProgress: 2, total: 3 },
        });
      return Response.json({ tickets: [{ ...ticket, assignedTo: other }] });
    },
  );
  await assert.rejects(api.list({ view: 'all' }), denied(403));
  await assert.rejects(api.list({ view: 'agent', agent: other }), denied(403));
  await assert.rejects(api.workload(other), denied(403));
  await assert.rejects(api.statistics({}), denied(403));
  assert.equal(seen.length, 0);
  await assert.rejects(api.list({ view: 'mine', page: '2' }), denied(404));
  await assert.rejects(api.workload(), denied(404));
  assert.deepEqual(seen, [
    'https://api.invalid/support-tickets/assigned/' +
      self +
      '?limit=11&offset=10',
    'https://api.invalid/support-tickets/agent/' + self + '/workload',
  ]);
});
test('reassignment, stale status, self ownership and lost rights prevent resolution', async () => {
  for (const [row, rights, code] of [
    [{ ...ticket, assignedTo: other }, agent, 404],
    [{ ...ticket, id: other }, agent, 404],
    [{ ...ticket, subscriberId: self }, system, 404],
    [{ ...ticket, status: 'in_progress' }, agent, 409],
    [ticket, supervisor, 403],
  ] as const) {
    let writes = 0;
    const api = supportApi(
      'https://api.invalid',
      'token',
      self,
      rights,
      async (_, init) => {
        if (init?.method !== 'GET') writes++;
        return Response.json({ ticket: row });
      },
    );
    await assert.rejects(api.write(resolve), denied(code));
    assert.equal(writes, 0);
  }
});
test('assignment checks identity and sends only the validated target', async () => {
  const sent: RequestInit[] = [];
  const api = supportApi(
    'https://api.invalid',
    'token',
    self,
    supervisor,
    async (_, init) => {
      if (init?.method === 'PATCH') {
        sent.push(init);
        return Response.json({ ticket: { ...ticket, assignedTo: other } });
      }
      return Response.json({ ticket });
    },
  );
  for (const assignedTo of [self, subscriberId])
    await assert.rejects(
      api.write({ ...resolve, op: 'assign', assignedTo }),
      denied(409),
    );
  await api.write({ ...resolve, op: 'assign', assignedTo: other });
  assert.deepEqual(
    sent.map((r) => r.body),
    [JSON.stringify({ assignedTo: other })],
  );
});
test('an unchanged response cannot confirm resolution and file projections omit raw staff fields', async () => {
  const api = supportApi(
    'https://api.invalid',
    'token',
    self,
    agent,
    async (url) => {
      if (String(url).includes('documents'))
        return Response.json({
          data: [
            {
              fileName: 'Internal.pdf',
              isVerified: false,
              uploadedAt: date,
              fileUrl: 'unsafe',
              description: 'private',
            },
          ],
        });
      return Response.json({ ticket: { ...ticket, staffNote: 'private' } });
    },
  );
  assert.deepEqual(await api.detail(id), ticket);
  assert.deepEqual(await api.files(ticket), [
    { fileName: 'Internal.pdf', isVerified: false, uploadedAt: date },
  ]);
  await assert.rejects(api.write(resolve), denied(502));
});
