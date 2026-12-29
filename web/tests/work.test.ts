import test from 'node:test';
import assert from 'node:assert/strict';
import { professionalGrants, choices, revision } from '../lib/work/access';
import { command, payload, slot, type Command } from '../lib/work/commands';
import { workApi } from '../lib/work/api';
import { Unavailable } from '../lib/records/api';
import { meeting, meetingLink } from '../lib/portal/records';

const user = '11111111-1111-4111-8111-111111111111',
  id = '22222222-2222-4222-8222-222222222222',
  client = '33333333-3333-4333-8333-333333333333';
const now = '2031-01-01T00:00:00.000Z';
const future = new Date(Date.now() + 3600000).toISOString().slice(0, 16);
const r = {
  id,
  createdAt: now,
  updatedAt: now,
  assignedProviderId: user,
  subscriberId: client,
  status: 'assigned',
  requestNumber: 'C-1',
};
const grants = [
  'consultation:read',
  'consultation:update',
  'consultation:complete',
  'consultation:send-message',
  'case:read',
  'case:update',
  'call:read',
  'call:schedule',
  'call:conduct',
  'opinion:read',
  'opinion:update',
];
const cmd: Command = {
  id,
  kind: 'consultations',
  task: 'complete',
  revision: revision(r),
  confirm: 'yes',
  fields: {},
};
const status = (code: number) => (err: unknown) =>
  err instanceof Unavailable && err.status === code;

test('professional permissions are independent of ownership, organization and staff roles', () => {
  for (const role of [
    'provider_admin',
    'admin',
    'client',
    'subscriber',
    'system admin',
    'partner',
  ])
    assert.deepEqual(professionalGrants([role], grants), []);
  assert.deepEqual(
    professionalGrants(['user', 'admin', 'provider'], grants),
    [],
  );
  assert.deepEqual(
    professionalGrants(['lawyer'], ['consultation:read', 'opinion:update']),
    [],
  );
  assert.deepEqual(
    professionalGrants(
      ['user', 'provider', 'client'],
      ['case:read', 'case:update', 'case:manage'],
    ),
    ['case:read', 'case:update'],
  );
  assert.deepEqual(choices('calls', r, ['call:read', 'call:update']), []);
  assert.deepEqual(
    choices('consultations', r, ['consultation:read', 'consultation:complete']),
    ['complete'],
  );
  assert.deepEqual(
    choices('opinions', { ...r, status: 'revision_requested' }, grants),
    ['start-drafting'],
  );
  assert.deepEqual(
    choices(
      'litigation',
      { ...r, status: 'quote_sent', paymentStatus: 'paid', quoteVersion: 1 },
      grants,
    ),
    [],
  );
  assert.deepEqual(
    choices('consultations', { ...r, status: 'unknown' }, grants),
    [],
  );
});
test('strict input rejects privilege fields, bad links, invalid prices and nonfuture times', () => {
  assert.equal(command.safeParse({ ...cmd, providerId: user }).success, false);
  assert.equal(command.safeParse({ ...cmd, confirm: 'no' }).success, false);
  assert.equal(command.safeParse({ ...cmd, task: 'assign' }).success, false);
  assert.equal(
    payload({ ...cmd, fields: { recordingUrl: 'https://example.invalid' } })
      .success,
    false,
  );
  for (const value of [
    'http://meet.google.com/x',
    'https://zoom.us.other.invalid/x',
    'https://zoom.us',
    'https://a:b@zoom.us/j',
    'https://teams.live.com:8000/j',
  ])
    assert.equal(meetingLink(value), undefined);
  assert.equal(
    payload({
      ...cmd,
      task: 'schedule',
      fields: {
        scheduledAt: future,
        durationMinutes: '15',
        callLink: 'https://meet.google.com/room',
      },
    }).success,
    true,
  );
  for (const durationMinutes of ['14', '121', '2.5'])
    assert.equal(
      slot.safeParse({ scheduledAt: future, durationMinutes }).success,
      false,
    );
  assert.equal(
    slot.safeParse({ scheduledAt: '2000-01-01T10:00', durationMinutes: '15' })
      .success,
    false,
  );
  for (const amount of ['0', '-1', '1.001', '1e4', '1000000000000'])
    assert.equal(
      payload({
        ...cmd,
        task: 'send-quote',
        fields: { amount, currency: 'SAR', validUntil: future, notes: '' },
      }).success,
      false,
    );
});
test('call windows and attendance use UTC and independent conduct rights', () => {
  const call = {
    ...r,
    status: 'scheduled',
    scheduledAt: now,
    scheduledDuration: 30,
    callLink: 'https://teams.live.com/j/1',
  };
  const start = Date.parse(now);
  assert.equal(meeting(call, start - 900001), undefined);
  assert.equal(meeting(call, start - 900000), call.callLink);
  assert.equal(meeting(call, start + 1800000), undefined);
  assert.deepEqual(
    choices('calls', call, ['call:read', 'call:conduct'], start - 100),
    ['start'],
  );
  assert.deepEqual(
    choices('calls', call, ['call:read', 'call:conduct'], start),
    ['start', 'no-show'],
  );
  assert.deepEqual(
    choices('calls', call, ['call:read', 'call:schedule'], start),
    ['call-link', 'reschedule'],
  );
});
test('stale, unassigned, self-owned, unconfirmed or revoked actions never reach mutation', async () => {
  for (const [row, expected] of [
    [{ ...r, updatedAt: '2032-01-01T00:00:00.000Z' }, 409],
    [{ ...r, assignedProviderId: client }, 404],
    [{ ...r, subscriberId: user }, 404],
    [{ ...r, id: user }, 404],
    [r, 403],
  ] as const) {
    const api = workApi(
      'https://fixture.invalid',
      'token',
      user,
      row === r ? ['consultation:read'] : grants,
      async (url, init) => {
        assert.equal(init?.method, 'GET');
        return Response.json(
          String(url).includes('assigned/me')
            ? { data: [r], pagination: { total: 1 } }
            : row,
        );
      },
    );
    await assert.rejects(api.write(cmd), status(expected));
  }
});
test('scoped requests verify response identity, pagination, redirects and call participant', async () => {
  const seen: string[] = [];
  const api = workApi(
    'https://fixture.invalid',
    'token',
    user,
    grants,
    async (url, init) => {
      seen.push(String(url).slice('https://fixture.invalid'.length));
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      assert.equal(
        new Headers(init?.headers).get('Authorization'),
        'Bearer token',
      );
      if (String(url).includes('/provider/'))
        return Response.json({
          callRequests: Array(11).fill({
            id,
            requestNumber: 'C',
            createdAt: now,
            status: 'assigned',
          }),
        });
      if (String(url).includes('/call-requests/'))
        return Response.json({
          callRequest: { ...r, assignedProviderId: client },
        });
      if (init?.method === 'PUT')
        return Response.json({ ...r, status: 'completed', subscriberId: user });
      if (String(url).includes('assigned/me'))
        return Response.json({ data: [r], pagination: { total: 25 } });
      return Response.json(r);
    },
  );
  assert.equal((await api.list('calls', 2)).more, true);
  assert.equal(
    seen[0],
    '/call-requests/provider/' + user + '?limit=11&offset=10',
  );
  await assert.rejects(api.detail('calls', id), status(404));
  assert.equal((await api.list('consultations', 2, 'assigned')).more, true);
  assert.equal(
    seen.at(-1),
    '/consultation-requests/assigned/me?page=2&limit=10&status=assigned',
  );
  await assert.rejects(api.write(cmd), status(404));
  assert.equal(seen.at(-1), '/consultation-requests/' + id + '/complete');
  await assert.rejects(api.list('calls', 1, 'assigned'), status(400));
});
