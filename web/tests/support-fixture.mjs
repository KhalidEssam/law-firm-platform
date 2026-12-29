import { owner } from './portal-fixture.mjs';
const other = '23456789-1111-4111-8111-111111111111';
const client = '34567890-1111-4111-8111-111111111111';
const sessions = new Map();
function seed() {
  const names = [
    'Cannot open a consultation document',
    'استفسار عن فاتورة العضوية',
    'Contact details need updating',
    'Request for a copy of a receipt',
    'تعذر تأكيد رقم الهاتف',
    'Membership renewal date',
  ];
  return names.map((subject, i) => ({
    id: '56789012-1234-4123-8123-12345678901' + i,
    ticketNumber: 'TKT-2026-120' + i,
    subscriberId: i === 5 ? owner : client,
    subject: i === 5 ? 'PRIVATE_OWN' : subject,
    description:
      'Please help with this request. I have included the reference document.',
    category: [
      'technical',
      'billing',
      'general',
      'billing',
      'complaint',
      'general',
    ][i],
    priority: ['urgent', 'high', 'normal', 'low', 'high', 'low'][i],
    status: ['open', 'in_progress', 'resolved', 'closed', 'open', 'open'][i],
    assignedTo: i === 4 || i === 5 ? undefined : i === 1 ? other : owner,
    isAssigned: i < 4,
    isOverdue: i === 0,
    ageInDays: 6 - i,
    createdAt: new Date(Date.now() - (6 - i) * 86400000).toISOString(),
    updatedAt: new Date(Date.now() - (6 - i) * 3600000).toISOString(),
    resolvedAt: i === 2 || i === 3 ? new Date().toISOString() : undefined,
    internalNotes: 'PRIVATE_NOTE',
  }));
}
export async function supportFixture(req, reply, token, scenario) {
  if (req.headers.cookie) return reply({}, 403);
  const state = sessions.get(token) ?? { rows: seed(), reads: 0 };
  sessions.set(token, state);
  const rows = state.rows;
  const url = new URL(req.url, 'http://localhost'),
    [, root, key, op] = url.pathname.split('/'),
    q = url.searchParams;
  const agent = scenario.startsWith('desk-agent');
  if (scenario === 'desk-denied') return reply({}, 403);
  if (scenario === 'desk-throttle') return reply({ error: 'RAW_ERROR' }, 429);
  if (
    root === 'documents' &&
    url.pathname.startsWith('/documents/request/support_ticket/')
  ) {
    const personal = url.pathname.endsWith(rows.at(-1).id);
    return reply({
      data: [
        {
          fileName: personal ? 'Evidence.pdf' : 'Internal checklist.pdf',
          uploadedAt: new Date().toISOString(),
          isVerified: true,
          fileUrl: 'unsafe-storage',
        },
      ],
    });
  }
  if (root !== 'support-tickets') return reply({}, 404);
  const target = rows.find((t) =>
    key === 'number' ? t.ticketNumber === op : t.id === key,
  );
  if (req.method === 'GET' && target) {
    if (scenario === 'desk-agent-lost' && ++state.reads > 1)
      Object.assign(target, { assignedTo: other, subject: 'FOREIGN_SUBJECT' });
    if (scenario === 'desk-stale' && ++state.reads > 1) target.priority = 'low';
    return reply({ ticket: target });
  }
  if (req.method === 'GET' && key === 'agent') {
    if (agent && op !== owner) return reply({}, 404);
    const assigned = rows.filter((r) => r.assignedTo === op);
    const open = assigned.filter((r) => r.status === 'open').length,
      inProgress = assigned.filter((r) => r.status === 'in_progress').length;
    return reply({
      workload: { assignedTo: op, open, inProgress, total: open + inProgress },
    });
  }
  if (req.method === 'GET' && key === 'statistics') {
    if (agent) return reply({}, 403);
    const empty = q.has('fromDate');
    const stats = {
      totalOpen: 3,
      totalInProgress: 1,
      totalResolved: 1,
      totalClosed: 1,
      byCategory: { billing: 2, technical: 1, general: 2, complaint: 1 },
      byPriority: { urgent: 1, high: 2, normal: 1, low: 2 },
      unassignedCount: 2,
      overdueCount: 1,
      averageResolutionTimeHours: 11.25,
    };
    if (empty) {
      for (const [key, val] of Object.entries(stats))
        if (typeof val === 'number') stats[key] = 0;
        else for (const category of Object.keys(val)) val[category] = 0;
      stats.averageResolutionTimeHours = null;
    }
    return reply({ statistics: stats });
  }
  if (req.method === 'GET') {
    if (agent && !['assigned', 'user'].includes(key)) return reply({}, 403);
    if (key === 'assigned' && agent && op !== owner) return reply({}, 404);
    const limit = Number(q.get('limit')),
      offset = Number(q.get('offset'));
    if (!limit || !q.has('offset')) return reply({}, 400);
    let data = rows.filter((r) => {
      switch (key) {
        case 'assigned':
          return r.assignedTo === op;
        case 'user':
          return r.subscriberId === op;
        case 'active':
          return ['open', 'in_progress'].includes(r.status);
        case 'overdue':
          return r.isOverdue && r.ageInDays > Number(q.get('maxAgeDays') ?? 3);
        case 'requiring-attention':
          return ['open', 'in_progress'].includes(r.status);
        case 'unassigned':
          return !r.isAssigned;
        case 'high-priority':
          return ['high', 'urgent'].includes(r.priority);
        case 'open':
          return r.status === 'open';
        case undefined:
          return (
            ['status', 'category', 'priority'].every(
              (k) => !q.has(k) || r[k] === q.get(k),
            ) &&
            (!q.has('isUnassigned') ||
              String(!r.isAssigned) === q.get('isUnassigned'))
          );
        default:
          return false;
      }
    });
    if (scenario === 'desk-page')
      data = Array.from({ length: 11 }, (_, i) => ({
        ...rows[0],
        ticketNumber: 'TKT-TEST-' + (1000 + i),
        id: '11111111-1234-4123-8123-' + String(100000000000 + i),
      }));
    const tickets = data
      .slice(offset, offset + limit)
      .map((r) => ({ ...r, description: undefined }));
    return reply(
      key ? { tickets } : { tickets, total: data.length, limit, offset },
    );
  }
  if (!target) return reply({}, 404);
  if (scenario === 'desk-agent-revoked') return reply({}, 403);
  if (
    req.method === 'DELETE' &&
    scenario === 'desk-system' &&
    target.status === 'closed'
  ) {
    rows.splice(rows.indexOf(target), 1);
    return reply({}, 204);
  }
  if (req.method !== 'PATCH') return reply({}, 405);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  if (agent && !['start-progress', 'resolve'].includes(op))
    return reply({}, 403);
  if (!agent && ['start-progress', 'resolve'].includes(op))
    return reply({}, 403);
  if (op === 'assign' && Object.keys(body).join() === 'assignedTo') {
    if (![other, owner].includes(body.assignedTo)) return reply({}, 409);
    target.assignedTo = body.assignedTo;
    target.isAssigned = true;
  } else if (op === 'priority' && Object.keys(body).join() === 'priority')
    target.priority = body.priority;
  else if (
    ['start-progress', 'resolve', 'reopen', 'close'].includes(op) &&
    !raw
  ) {
    target.status = {
      'start-progress': 'in_progress',
      resolve: 'resolved',
      reopen: 'open',
      close: 'closed',
    }[op];
    if (op === 'resolve') {
      target.resolvedAt = new Date().toISOString();
      target.isOverdue = false;
    }
    if (op === 'reopen') target.resolvedAt = undefined;
  } else return reply({}, 400);
  target.updatedAt = new Date().toISOString();
  return reply({ ticket: target });
}
