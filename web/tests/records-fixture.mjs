import { randomUUID } from 'node:crypto';
import { owner } from './portal-fixture.mjs';
const sessions = new Map();
const now = () => new Date().toISOString();
const mid = '55555555-5555-4555-8555-555555555555';
const tx = '66666666-6666-4666-8666-666666666666';
const ticketId = '77777777-7777-4777-8777-777777777777';
const invoiceId = '88888888-8888-4888-8888-888888888888';
const stamp = { createdAt: now(), updatedAt: now() };
const defaults = () => [
  { channel: 'email', eventType: 'PAYMENT_RECEIVED', enabled: true },
  { channel: 'in_app', eventType: 'TICKET_REPLY', enabled: true },
];
function seed(scenario) {
  const other = scenario === 'portal-foreign';
  const userId = other ? randomUUID() : owner;
  const money = { amount: 135.75, currency: 'SAR' };
  return {
    membership:
      scenario === 'portal-empty'
        ? null
        : {
            ...stamp,
            userId,
            id: mid,
            tierId: 7,
            startDate: now(),
            endDate: new Date(Date.now() + 3100000000).toISOString(),
            autoRenew: true,
            isActive: true,
          },
    invoices: [
      {
        ...stamp,
        ...money,
        id: invoiceId,
        membershipId: other ? randomUUID() : mid,
        invoiceNumber: 'INV-1038',
        status: 'unpaid',
        dueDate: now(),
        isOverdue: false,
      },
    ],
    transactions: [
      {
        ...stamp,
        ...money,
        id: tx,
        userId,
        status: 'paid',
        type: 'subscription',
        isDebit: true,
        isCredit: false,
        metadata: { private: 'PRIVATE_STAFF' },
      },
    ],
    refunds: [],
    disputes: [],
    tickets: [
      {
        id: ticketId,
        subscriberId: userId,
        subject: 'Update a contact number',
        description: 'I need help changing my phone number.',
        category: 'general',
        status: 'resolved',
        isAssigned: true,
        isOverdue: false,
        priority: 'normal',
        ticketNumber: 'SUP-104',
        resolvedAt: now(),
        assignedTo: 'PRIVATE_STAFF',
        ...stamp,
      },
    ],
    preferences: defaults(),
    notices: [
      {
        title: 'Your invoice is ready',
        titleAr: 'فاتورتك جاهزة',
        message: 'Check your latest membership invoice in Billing.',
        messageAr: 'راجع أحدث فاتورة للعضوية في قسم الفواتير.',
      },
      {
        title: 'Ticket updated',
        titleAr: 'تحديث التذكرة',
        message: 'A support ticket was resolved.',
        messageAr: 'تم حل تذكرة الدعم.',
      },
    ].map((item, i) => ({
      ...item,
      id: randomUUID(),
      userId,
      isRead: !!i,
      createdAt: now(),
    })),
  };
}
export async function recordsFixture(req, reply) {
  if (req.headers.cookie || !req.headers.authorization?.startsWith('Bearer '))
    return reply({}, 401);
  const token = req.headers.authorization.slice(7);
  const { scenario } = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString(),
  );
  if (!scenario.startsWith('portal') || scenario === 'portal-revoked')
    return reply({}, 403);
  if (!sessions.has(token)) sessions.set(token, seed(scenario));
  const s = sessions.get(token);
  const { pathname: path, searchParams: q } = new URL(
    req.url,
    'http://localhost',
  );
  const [, area, kind, id, action] = path.split('/');
  const method = req.method,
    get = method === 'GET',
    post = method === 'POST',
    patch = method === 'PATCH',
    del = method === 'DELETE';
  let raw = '';
  for await (const part of req) raw += part;
  const b = raw ? JSON.parse(raw) : {};
  if (/userId|subscriberId|assignedTo|paymentId|metadata|isVerified/.test(raw))
    return reply({}, 400);
  const ok = (data) => reply({ success: true, data });
  const window = (rows) =>
    rows.slice(+q.get('offset'), +q.get('offset') + +q.get('limit'));
  const absent = () => reply({ message: 'PRIVATE_STAFF' }, 404);
  if (path === '/memberships/me' && get)
    return reply({ membership: s.membership });
  if (area === 'memberships' && kind === mid) {
    if (id === 'status')
      return reply({
        status: {
          isActive: true,
          isExpired: false,
          isExpiringSoon: false,
          daysUntilExpiry: 36,
          autoRenew: s.membership.autoRenew,
        },
      });
    if (id === 'auto-renew' && patch && typeof b.autoRenew === 'boolean') {
      Object.assign(s.membership, { autoRenew: b.autoRenew, updatedAt: now() });
      return reply({ membership: s.membership });
    }
    if (id === 'quota')
      return reply({
        quota:
          action === 'services'
            ? { used: 0, remaining: null, limit: null }
            : { used: 2, remaining: 3, limit: 5 },
      });
    if (id === 'change-history')
      return reply({
        history: [
          {
            membershipId: mid,
            oldTierId: 4,
            newTierId: 7,
            changedAt: now(),
            metadata: 'PRIVATE_STAFF',
          },
        ],
      });
    if (id === 'service-usage') {
      if (action === 'summary')
        return reply({
          summary: [
            {
              serviceId: 'consultation',
              totalUsage: 2,
              billedUsage: 0,
              freeUsage: 0,
            },
          ],
        });
      if (action === 'consultation' && path.endsWith('/remaining'))
        return reply({
          quota: { used: 2, limit: null, remaining: null, isUnlimited: true },
        });
      return reply({
        usage: [
          {
            membershipId: mid,
            serviceId: 'consultation',
            usedAt: now(),
            periodStart: now(),
            periodEnd: now(),
            isBilled: false,
          },
        ],
      });
    }
  }
  if (
    area === 'payment-methods' &&
    ['my-methods', 'my-default'].includes(kind) &&
    get
  ) {
    const card = {
      id: '99999999-9999-4999-8999-999999999999',
      userId: owner,
      type: 'credit_card',
      maskedDetails: '**** **** **** 1234567812349012',
      displayName: 'PRIVATE_STAFF',
      isActive: true,
      isVerified: false,
      isDefault: true,
      isExpiringSoon: false,
    };
    return reply(
      kind === 'my-default' ? card : { data: [card], pagination: { total: 1 } },
    );
  }
  if (area === 'billing') {
    if (!Array.isArray(s[kind])) return absent();
    if (
      get &&
      ((kind === 'invoices' && id === 'membership' && action === mid) ||
        (id === 'user' && action === owner))
    )
      return reply({ [kind]: s[kind] });
    const row = s[kind].find((r) => r.id === id),
      key = kind.slice(0, -1);
    if (get && row) return reply({ [key]: row });
    if (
      patch &&
      kind === 'disputes' &&
      action === 'evidence' &&
      row &&
      b.evidence
    ) {
      Object.assign(row, b, { updatedAt: now() });
      return reply({ dispute: row });
    }
    if (
      post &&
      !id &&
      ((kind === 'refunds' &&
        b.amount === 12.5 &&
        b.transactionLogId === tx &&
        b.currency === 'SAR') ||
        (kind === 'disputes' &&
          b.legalOpinionId === '22222222-2222-4222-8222-222222222222'))
    ) {
      const saved = {
        ...stamp,
        ...b,
        id: randomUUID(),
        userId: owner,
        status: kind === 'disputes' ? 'open' : 'pending',
        priority: 'normal',
        reviewNotes: 'PRIVATE_STAFF',
      };
      s[kind].push(saved);
      return reply({ [key]: saved }, 201);
    }
  }
  if (area === 'support-tickets') {
    if (get && kind === 'user' && id === owner)
      return reply({ tickets: window(s.tickets) });
    if (post && !kind && b.category === 'complaint') {
      const ticket = {
        ...stamp,
        ...b,
        id: randomUUID(),
        ticketNumber: 'SUP-209',
        subscriberId: owner,
        status: 'open',
        isAssigned: false,
        isOverdue: false,
        priority: 'normal',
      };
      s.tickets.unshift(ticket);
      return reply({ ticket }, 201);
    }
    const ticket = s.tickets.find((t) => t.id === kind);
    if (!ticket) return absent();
    if (patch && id === 'reopen')
      Object.assign(ticket, {
        status: 'open',
        resolvedAt: undefined,
        updatedAt: now(),
      });
    else if (patch && !id && b.subject && b.description && !b.category)
      Object.assign(ticket, b, { updatedAt: now() });
    else if (!get) return reply({}, 409);
    return reply({ ticket });
  }
  if (
    area === 'documents' &&
    id === 'support_ticket' &&
    s.tickets.some((t) => t.id === action)
  )
    return reply({
      data: [
        {
          fileName: 'Memo.pdf',
          fileUrl: 'https://unsafe-storage.invalid/',
          uploadedAt: now(),
          isVerified: false,
        },
      ],
    });
  if (area === 'notifications') {
    if (!kind && get) {
      const rows = s.notices.filter(
        (n) => !q.has('isRead') || String(n.isRead) === q.get('isRead'),
      );
      return reply({
        success: true,
        data: window(rows),
        pagination: { total: rows.length },
      });
    }
    if (kind === 'user' && id === owner) {
      if (action === 'unread' && get)
        return ok({ unreadCount: s.notices.filter((n) => !n.isRead).length });
      if (post && action === 'read-all') {
        s.notices.forEach((n) => (n.isRead = true));
        return ok({ markedCount: 1 });
      }
      if (del && !action) {
        s.notices = [];
        return ok({ deletedCount: 1 });
      }
    }
    if (kind === 'preferences' && id === 'user' && action === owner) {
      if (get) return ok({ userId: owner, preferences: s.preferences });
      if (del) {
        s.preferences = [];
        return ok({ deletedCount: 2 });
      }
      if (post && /\/(reset|initialize)$/.test(path)) {
        s.preferences = defaults();
        return ok(s.preferences);
      }
      if (post && path.includes('/channel/')) {
        const ch = path.split('/')[6],
          enabled = path.endsWith('/enable-all');
        s.preferences = s.preferences.filter(
          (p) => p.channel !== ch || p.eventType !== '*',
        );
        for (const p of s.preferences)
          if (p.channel === ch) p.enabled = enabled;
        s.preferences.push({ channel: ch, eventType: '*', enabled });
        return reply({ success: true });
      }
      if (post && typeof b.enabled === 'boolean') {
        const row = s.preferences.find(
          (p) => p.channel === b.channel && p.eventType === b.eventType,
        );
        if (row) {
          row.enabled = b.enabled;
          return ok(row);
        }
      }
    }
    const item = s.notices.find((n) => n.id === kind);
    if (item) {
      if (del) {
        s.notices = s.notices.filter((n) => n !== item);
        return reply(null, 204);
      }
      if (patch) item.isRead = id === 'read';
      return ok(item);
    }
  }
  return absent();
}
