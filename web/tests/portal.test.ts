import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, capabilities } from '../lib/portal/access';
import { portalApi } from '../lib/portal/api';
import { payload } from '../lib/portal/input';
import { options, meeting } from '../lib/portal/records';
const user = '11111111-2222-4333-8444-555555555555';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const now = Date.now(),
  createdAt = new Date(now).toISOString();
const record = {
  id,
  subscriberId: user,
  requestNumber: 'X',
  status: 'pending',
  createdAt,
};
test('owner roles and signed permissions are both necessary', () => {
  const p = [
    'consultation:read',
    'consultation:send-message',
    'case:create',
    'opinion:read',
    'call:read',
    'call:manage',
  ];
  assert.deepEqual(capabilities(['admin', 'provider', 'lawyer'], p), []);
  assert.deepEqual(capabilities(['client'], p), ['opinion:read']);
  assert.deepEqual(capabilities(['subscriber', null], p), []);
  const grants = capabilities(['subscriber'], p);
  assert.equal(allowed(grants, 'consultations', 'message'), true);
  assert.equal(allowed(grants, 'litigation', 'create'), false);
  assert.equal(allowed(grants, 'calls', 'cancel'), false);
  assert.deepEqual(options('consultations', record, grants), ['message']);
});
test('dispute window, quote expiry, payment state and unknown statuses', () => {
  const r = { ...record, status: 'completed', completedAt: createdAt };
  const g = ['consultation:read', 'consultation:dispute', 'consultation:rate'];
  assert.deepEqual(options('consultations', r, g, now + 48 * 3600000), [
    'rate',
    'dispute',
  ]);
  assert.deepEqual(options('consultations', r, g, now + 48 * 3600000 + 1), [
    'rate',
  ]);
  const c = {
    ...record,
    status: 'quote_sent',
    paymentStatus: 'pending',
    quoteVersion: 3,
    quoteIssuedAt: createdAt,
    quoteValidUntil: new Date(now + 60000).toISOString(),
    quoteAmount: { amount: 100, currency: 'SAR' },
  };
  const grants = ['case:read', 'case:update'];
  assert.deepEqual(options('litigation', c, grants, now), [
    'accept',
    'edit',
    'cancel',
  ]);
  assert.deepEqual(options('litigation', c, grants, now + 60000), [
    'edit',
    'cancel',
  ]);
  assert.deepEqual(
    options('litigation', { ...c, paymentStatus: 'paid' }, grants),
    [],
  );
  assert.deepEqual(
    options('litigation', { ...c, status: 'unknown' }, grants),
    [],
  );
  assert.deepEqual(
    payload('litigation', 'accept', { quoteVersion: '2', confirm: 'on' }, c),
    { error: 'quoteVersion' },
  );
  assert.deepEqual(
    payload('litigation', 'accept', { quoteVersion: '3', confirm: 'on' }, c),
    { body: { quoteVersion: 3 } },
  );
});
test('no owner overrides, leaked staff fields, invalid dates or unconfirmed cancellation', () => {
  for (const extra of [
    { subscriberId: user },
    { assignedProviderId: user },
    { callLink: 'https://meet.google.com/abc' },
  ])
    assert.ok(
      'error' in
        payload('calls', 'create', { purpose: 'Talk about a lease', ...extra }),
    );
  assert.ok(
    'error' in
      payload('calls', 'reschedule', {
        scheduledAt: '2020-01-01T10:00',
        durationMinutes: '15',
      }),
  );
  assert.ok('error' in payload('calls', 'cancel', { reason: 'Changed plans' }));
  assert.deepEqual(
    payload('calls', 'reschedule', {
      scheduledAt: '2099-12-10T12:15',
      durationMinutes: '30',
    }),
    { body: { scheduledAt: '2099-12-10T12:15:00.000Z', durationMinutes: 30 } },
  );
  assert.ok(
    'error' in payload('consultations', 'message', { message: '     ' }),
  );
});
test('meetings require a current appointment and a permitted platform', () => {
  const r = {
    ...record,
    status: 'scheduled',
    scheduledAt: createdAt,
    scheduledDuration: 30,
    callLink: 'https://meet.google.com/abc',
  };
  assert.equal(meeting(r, now), r.callLink);
  assert.equal(meeting(r, now - 900001), undefined);
  assert.equal(meeting(r, now + 1800000), undefined);
  for (const callLink of [
    'https://meet.google.com.evil.invalid/abc',
    'https://example@zoom.us/j/abc',
    'http://zoom.us/123',
    'https://teams.live.com:8080/abc',
    'javascript:alert(1)',
  ])
    assert.equal(meeting({ ...r, callLink }, now), undefined);
  assert.equal(meeting({ ...r, callPlatform: 'zoom' }, now), undefined);
  assert.equal(meeting({ ...r, status: 'cancelled' }, now), undefined);
});
test('scoped pagination drops privileged fields and rejects foreign owners or wrong IDs', async () => {
  const seen: string[] = [];
  const api = portalApi(
    'https://api.invalid',
    'fixture',
    user,
    async (url, init) => {
      seen.push(String(url));
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      assert.equal(
        new Headers(init?.headers).get('Authorization'),
        'Bearer fixture',
      );
      if (String(url).includes('/subscriber/'))
        return Response.json({
          callRequests: Array.from({ length: 11 }, () => ({
            ...record,
            callLink: 'secret',
            purpose: 'hidden',
          })),
        });
      if (String(url).includes('/my/'))
        return Response.json({
          data: [{ ...record, subscriberId: 'other' }],
          pagination: { total: 1 },
        });
      return Response.json({ ...record, id: user });
    },
  );
  const result = await api.list('calls', 2);
  assert.ok(result.ok);
  assert.equal(result.data.items.length, 10);
  assert.equal(result.data.more, true);
  assert.doesNotMatch(JSON.stringify(result), /hidden|secret/);
  assert.equal(
    seen[0],
    'https://api.invalid/call-requests/subscriber/' +
      user +
      '?limit=11&offset=10',
  );
  assert.equal((await api.list('consultations')).ok, false);
  assert.equal((await api.detail('consultations', id)).ok, false);
  assert.equal((await api.detail('calls', '../admin')).ok, false);
  assert.equal(
    (await api.list('opinions', 1, 'unknown&clientId=other')).ok,
    false,
  );
  assert.equal(seen.length, 3);
});
