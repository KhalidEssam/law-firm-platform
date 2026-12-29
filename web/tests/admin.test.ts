import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminGrants } from '../lib/admin/access';
import { command, disputeActions, type Command } from '../lib/admin/contracts';
import { execute } from '../lib/admin/api';
import { privateRequest, Unavailable } from '../lib/records/api';

const id = '12345678-1111-4111-8111-111111111111',
  other = '23456789-1111-4111-8111-111111111111';
const grants = [
  'routing:read',
  'routing:activate',
  'routing:delete',
  'template:read',
  'template:render',
  'template:activate',
  'template:delete',
  'notification:send-templated',
  'routing:assign',
  'consultation:assign',
  'call:assign',
];
const fixture = {
  id,
  code: 'appointment',
  channel: 'in_app',
  body: 'Hello',
  bodyAr: 'مرحبًا',
  name: 'Appointment',
  variables: [],
  isActive: false,
  publishedAt: null,
  version: 1,
  updatedAt: '2026-11-06T00:00:00.000Z',
};
function mock(roles: string[], permissions: string[], responses: unknown[]) {
  const calls: { url: string; method?: string; body?: unknown }[] = [];
  const rights = adminGrants(roles, permissions);
  const send = privateRequest(
    'http://localhost',
    'token',
    id,
    async (url, init) => {
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      assert.equal(
        new Headers(init?.headers).get('authorization'),
        'Bearer token',
      );
      calls.push({
        url: String(url),
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      const response = responses.shift();
      return response === undefined
        ? new Response(null, { status: 204 })
        : Response.json(response);
    },
  );
  return {
    calls,
    run: (cmd: Command) =>
      execute({ send, self: id, can: (key) => rights.includes(key) }, cmd),
  };
}
const denied = (n: number) => (e: unknown) =>
  e instanceof Unavailable && e.status === n;

test('a reviewer cannot approve their own refund or resolve their own dispute', async () => {
  const createdAt = fixture.updatedAt;
  const common = {
    userId: id,
    id: other,
    reason: 'Billing question',
    createdAt,
  };
  const reviewer = mock(
    ['platform'],
    ['read:refunds', 'read:disputes', 'approve:refunds', 'update:disputes'],
    [
      { refund: { ...common, status: 'pending', amount: 50, currency: 'EGP' } },
      {
        dispute: {
          ...common,
          status: 'open',
          priority: 'normal',
          updatedAt: createdAt,
          description: 'Request a review',
        },
      },
    ],
  );
  await assert.rejects(
    reviewer.run({ op: 'approve', id: other, reviewNotes: 'Checked' }),
    denied(403),
  );
  await assert.rejects(
    reviewer.run({
      op: 'resolve',
      id: other,
      resolution: 'Resolved by staff',
      updatedAt: createdAt,
    }),
    denied(403),
  );
  assert.deepEqual(
    reviewer.calls.map((c) => c.method),
    ['GET', 'GET'],
  );
});
test('administrative scopes require the exact staff role and feature grants', () => {
  assert.deepEqual(
    adminGrants(['Admin', 'SYSTEM ADMIN', ' admin '], grants),
    [],
  );
  for (const r of [
    'user',
    'support agent',
    'provider',
    'system',
    'platform admin',
    'manager',
  ])
    assert.deepEqual(adminGrants([r], grants), []);
  const editor = adminGrants(['admin'], grants),
    sys = adminGrants(['system_admin'], grants);
  for (const k of [
    'routing:activate',
    'routing:delete',
    'template:activate',
    'template:delete',
  ]) {
    assert(!editor.includes(k));
    assert(sys.includes(k));
  }
  assert(editor.includes('assign:consultation'));
  assert(!sys.includes('assign:consultation'));
  assert(sys.includes('assign:call'));
  assert(!sys.includes('notification:send'));
  assert(!adminGrants(['admin'], ['routing:assign']).includes('assign:call'));
  const load = [
    'routing:workload',
    'consultation:read',
    'opinion:read',
    'case:read',
    'call:read',
    'service:read',
  ];
  assert(adminGrants(['admin'], load).includes('workload'));
  for (const k of load)
    assert(
      !adminGrants(
        ['admin'],
        load.filter((v) => v !== k),
      ).includes('workload'),
    );
});
test('financial reporting and generation stay independently scoped', () => {
  const p = [
    'read:reports',
    'create:reports',
    'read:financial-reports',
    'create:financial-reports',
    'read:analytics',
  ];
  const manager = adminGrants(['manager'], p);
  assert(!manager.includes('report:financial'));
  assert(!manager.includes('generate:financial'));
  assert(!manager.includes('dashboard'));
  const finance = adminGrants(['finance_admin'], p);
  assert(finance.includes('generate:financial'));
  assert(!finance.includes('generate:operational'));
  assert(
    !adminGrants(['finance admin'], p.slice(1)).includes('generate:financial'),
  );
  assert(
    !adminGrants(
      ['platform admin'],
      ['read:refunds', 'approve:refunds'],
    ).includes('refunds'),
  );
  assert(
    !adminGrants(['platform'], ['read:refunds', 'process:refunds']).includes(
      'approve:refunds',
    ),
  );
  assert.deepEqual(disputeActions('closed'), []);
  assert.deepEqual(disputeActions('resolved'), ['close']);
});
test('strict command shapes reject mass assignment and malformed template variables', () => {
  const notice = { userId: id, title: 'Test', message: 'Text' };
  for (const extra of [
    { email: 'mail@test.invalid' },
    { channels: [] },
    { eventType: 'role' },
    { relatedEntityId: id },
    { title: 'two\nlines' },
  ]) {
    assert(
      !command.safeParse({ op: 'send', data: { ...notice, ...extra } }).success,
    );
  }
  const draft = {
    op: 'template-create',
    code: 'example',
    channel: 'email',
    data: {
      name: 'Example',
      body: '{{name}}',
      bodyAr: '{{name}}',
      variables: [{ name: 'name', required: true }],
    },
  };
  assert(command.safeParse(draft).success);
  for (const data of [
    { variables: [] },
    { body: '{{other}}' },
    { body: '{name}' },
    { body: '{{name}}'.repeat(65) },
    { variables: [{ name: 'prototype', required: true }] },
    { isActive: true },
  ])
    assert(
      !command.safeParse({ ...draft, data: { ...draft.data, ...data } })
        .success,
    );
  assert(
    !command.safeParse({ ...draft, op: 'template-update', id, version: 1 })
      .success,
  );
  assert(
    !command.safeParse({ op: 'activate', area: 'template', id, version: '1' })
      .success,
  );
  const data = { requestId: id, requestType: 'call' };
  assert(
    !command.safeParse({
      op: 'assign',
      data: { ...data, newProviderId: other },
    }).success,
  );
  assert(
    !command.safeParse({
      op: 'reassign',
      data: { ...data, newProviderId: other, reason: '  ' },
    }).success,
  );
  assert(
    !command.safeParse({
      op: 'rule-create',
      data: {
        name: 'A',
        priority: 1,
        requestType: 'call',
        routingStrategy: 'specialized',
        conditions: {},
        targetProviders: {},
      },
    }).success,
  );
});
test('forged actions do not reach the API and stale versions stop before mutation', async () => {
  const activate = {
    op: 'activate',
    area: 'template',
    id,
    version: 1,
  } as const;
  const editor = mock(['admin'], grants, []);
  await assert.rejects(editor.run(activate), denied(403));
  await assert.rejects(
    editor.run({
      op: 'send',
      data: { userId: id, title: 'Notice', message: 'message' },
    }),
    denied(403),
  );
  assert.equal(editor.calls.length, 0);
  for (const change of [{ version: 2 }, { isActive: true }, { id: other }]) {
    const sys = mock(['system admin'], grants, [
      { success: true, data: { ...fixture, ...change } },
    ]);
    await assert.rejects(sys.run(activate), denied(409));
    assert.equal(sys.calls.length, 1);
  }
});
test('publication sends numeric version, deletion sends query version and preview strips extra properties', async () => {
  const item = { success: true, data: fixture },
    ctx = mock(['system admin'], grants, [
      item,
      {
        success: true,
        data: {
          ...fixture,
          isActive: true,
          publishedAt: fixture.updatedAt,
          version: 2,
        },
      },
      item,
      undefined,
      item,
      {
        success: true,
        data: { body: 'Hello', bodyAr: 'مرحبًا', private: 'hidden' },
      },
    ]);
  await ctx.run({ op: 'activate', area: 'template', id, version: 1 });
  assert.deepEqual(ctx.calls[1], {
    method: 'PATCH',
    url: 'http://localhost/notifications/templates/' + id + '/activate',
    body: { version: 1 },
  });
  await ctx.run({ op: 'delete', area: 'template', id, version: 1 });
  assert.deepEqual(ctx.calls[3], {
    method: 'DELETE',
    url: 'http://localhost/notifications/templates/' + id + '?version=1',
    body: undefined,
  });
  assert.deepEqual(
    await ctx.run({ op: 'render', id, version: 1, variables: {} }),
    { kind: 'preview', result: { body: 'Hello', bodyAr: 'مرحبًا' } },
  );
});
test('auto-assign sends exactly two fields, redacts failure reasons and rejects mismatched receipts', async () => {
  const ctx = mock(['admin'], grants, [
    { success: false, requestId: id, reason: 'private' },
    { success: true, requestId: other, providerId: id },
  ]);
  const data = { requestId: id, requestType: 'call' } as const;
  assert.deepEqual(await ctx.run({ op: 'assign', data }), {
    kind: 'unassigned',
  });
  assert.deepEqual(ctx.calls[0], {
    method: 'POST',
    url: 'http://localhost/admin/routing/auto-assign',
    body: data,
  });
  await assert.rejects(ctx.run({ op: 'assign', data }), denied(502));
});
