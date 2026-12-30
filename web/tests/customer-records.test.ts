import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordRead } from '../lib/auth/application-sessions';
import {
  recordSections,
  recordList,
  oneRecord,
  formatMinor,
} from '../lib/auth/customer-records';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  created = '2026-01-01T12:01:00+00:00';
const base = { id, created };
const notice = {
  ...base,
  section: 'notifications',
  read: false,
  content: null,
  target: { section: 'cases', id },
};
test('7I-C localized exact minor amounts', () => {
  assert.match(formatMinor('125075', 'EGP', 'en'), /1,250\.75/);
  assert.match(
    formatMinor('900719925474099101', 'SAR', 'en'),
    /9,007,199,254,740,991\.01/,
  );
  assert.match(formatMinor('5', 'USD', 'en'), /0\.05/);
  assert.match(formatMinor('1', 'EUR', 'ar'), /٠١|01/);
});
test('7I-C bilingual notice copy stays on detail pages', () => {
  const released = { ...notice, content: { en: 'An update', ar: 'تحديث' } };
  assert.equal(
    oneRecord('notifications', id).safeParse(released).success,
    true,
  );
  assert.equal(
    recordList('notifications', 1).safeParse({
      items: [released],
      page: 1,
      hasMore: false,
      unread: 1,
      totals: [],
    }).success,
    false,
  );
});
test('7I-C destinations reject arbitrary routes, staff data, other record IDs and unknown fields', () => {
  const schema = oneRecord('notifications', id);
  assert.equal(schema.safeParse(notice).success, true);
  for (const value of [
    { ...notice, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
    { ...notice, userId: id },
    { ...notice, message: 'sensitive' },
    { ...notice, target: { id, section: 'https://example.com' } },
    { ...notice, target: { id, section: 'admin' } },
  ])
    assert.equal(schema.safeParse(value).success, false);
  const file = {
    ...base,
    section: 'documents',
    mime: 'application/pdf',
    name: 'Safe.pdf',
    size: 42,
    category: null,
    review: 'verified',
    target: null,
  };
  assert.equal(oneRecord('documents', id).safeParse(file).success, true);
  for (const key of [
    'objectKey',
    'fileUrl',
    'checksum',
    'assetId',
    'description',
    'signedUrl',
  ])
    assert.equal(
      oneRecord('documents', id).safeParse({ ...file, [key]: 'secret' })
        .success,
      false,
    );
});
test('7I-C ticket details never enter summaries and currency groups are unique', () => {
  const ticket = {
    ...base,
    section: 'tickets',
    number: 'TK-100',
    status: 'open',
    category: 'technical',
    updated: created,
    resolved: null,
  };
  const full = {
    ...ticket,
    subject: 'My question',
    description: 'My request',
    attachments: [],
  };
  const page = {
    items: [ticket],
    totals: [],
    unread: null,
    page: 1,
    hasMore: false,
  };
  assert.equal(recordList('tickets', 1).safeParse(page).success, true);
  assert.equal(
    recordList('tickets', 1).safeParse({ ...page, items: [full] }).success,
    false,
  );
  assert.equal(oneRecord('tickets', id).safeParse(full).success, true);
  assert.equal(
    oneRecord('tickets', id).safeParse({ ...full, history: [] }).success,
    false,
  );
  const total = { currency: 'EGP', amountMinor: null };
  const invoices = { ...page, items: [], totals: [total] };
  assert.equal(recordList('invoices', 1).safeParse(invoices).success, true);
  assert.equal(
    recordList('invoices', 1).safeParse({ ...invoices, totals: [total, total] })
      .success,
    false,
  );
});
for (const section of recordSections)
  test(
    '7I-C allowlists ' + section + ' reads and rejects invalid inputs',
    async () => {
      const calls: string[] = [];
      const settings = {
        key: 'k',
        client: 'c',
        workspace: true,
        binding: {
          fetch: async (url: string, init: RequestInit) => {
            assert.equal(init.method, 'GET');
            assert.equal(init.cache, 'no-store');
            assert.equal(init.redirect, 'error');
            calls.push(url);
            return Response.json({
              items: [],
              totals: [],
              page: 2,
              hasMore: false,
              unread: section === 'notifications' ? 0 : null,
            });
          },
        },
      };
      const token = 'tf1_' + 'a'.repeat(43);
      for (const bad of ['', '../admin', id + '?userId=other'])
        assert.equal(
          (await recordRead(settings, token, section, 1, bad)).ok,
          false,
        );
      assert.equal(
        (await recordRead({ ...settings, workspace: false }, token, section))
          .ok,
        false,
      );
      assert.equal((await recordRead(settings, token, section, 2)).ok, true);
      assert.deepEqual(calls, [
        'https://sessions-staging.rwaq.app/customer/' + section + '?page=2',
      ]);
    },
  );
