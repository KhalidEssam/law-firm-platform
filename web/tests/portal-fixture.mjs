import { randomUUID } from 'node:crypto';
export const owner = '8d77c2ce-23f2-46a7-8646-6be69976a528';
const sessions = new Map();
const paths = [
  'consultation-requests',
  'legal-opinion-requests',
  'litigation-cases',
  'call-requests',
];
const mine = [
  'my/consultations',
  'my-requests',
  'my-cases',
  'subscriber/' + owner,
];
const now = (offset = 0) => new Date(Date.now() + offset).toISOString();
function seed() {
  const base = {
    subscriberId: owner,
    createdAt: now(-86400000),
    updatedAt: now(-120000),
    internalNotes: 'HIDDEN_STAFF_DATA',
  };
  const opinion = { ...base, subscriberId: undefined, clientId: owner };
  return [
    [
      {
        ...base,
        id: '11111111-1111-4111-8111-111111111111',
        status: 'completed',
        subject: 'Commercial lease review',
        requestNumber: 'CON-140',
        completedAt: now(-50000),
      },
    ],
    [
      {
        ...opinion,
        id: '22222222-2222-4222-8222-222222222222',
        opinionNumber: 'OP-206',
        subject: 'Distribution agreement',
        status: 'research_phase',
      },
    ],
    [
      {
        ...base,
        id: '33333333-3333-4333-8333-333333333333',
        caseNumber: 'LC-325',
        title: 'Renewal of the office lease',
        description: 'مراجعة تجديد عقد الإيجار وحقوق الطرفين',
        status: 'quote_sent',
        paymentStatus: 'pending',
        assignedProviderId: 'private-provider',
        caseDetails: { plaintiff: { name: 'شركة النور', type: 'company' } },
        quoteIssuedAt: now(-120000),
        quoteVersion: 3,
        quoteAmount: { amount: '1475.50', currency: 'SAR' },
        quoteValidUntil: now(86400000),
        quoteDetails: { notes: 'Includes filing fees' },
      },
    ],
    [
      {
        ...base,
        id: '44444444-4444-4444-8444-444444444444',
        requestNumber: 'CALL-412',
        status: 'scheduled',
        purpose: 'Contract preparation',
        assignedProviderId: 'private-provider',
        scheduledAt: now(300000),
        scheduledDuration: 30,
        callLink: 'https://meet.google.com/abc-defg-hij',
        callPlatform: 'google_meet',
      },
    ],
  ];
}
export async function portalFixture(req, reply) {
  if (req.headers.cookie || !req.headers.authorization?.startsWith('Bearer '))
    return reply({}, 401);
  const token = req.headers.authorization.slice(7);
  const { scenario } = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString(),
  );
  if (!scenario.startsWith('portal') || scenario === 'portal-revoked')
    return reply({}, 403);
  if (!sessions.has(token)) sessions.set(token, seed());
  if (req.url.startsWith('/documents/request/')) {
    const [, , , type, id] = req.url.split('/');
    const source = sessions.get(token)[type === 'legal_opinion' ? 1 : 2];
    if (!source.some((r) => r.id === id)) return reply({}, 404);
    return reply({
      data: [
        {
          fileName:
            scenario === 'portal-read' ? 'HIDDEN_STAFF_DATA' : 'Lease.pdf',
          isVerified: true,
          uploadedAt: now(),
          fileUrl: 'https://unsafe-storage.invalid/secret',
        },
      ],
    });
  }
  const url = new URL(req.url, 'http://localhost'),
    [, group, ...parts] = url.pathname.split('/'),
    k = paths.indexOf(group);
  const rows = sessions.get(token)[k],
    method = req.method,
    path = parts.join('/'),
    [id, action] = parts;
  if (method === 'GET' && path === mine[k]) {
    const q = url.searchParams;
    if (k === 3)
      return reply({
        callRequests: rows
          .slice(+q.get('offset'), +q.get('offset') + +q.get('limit'))
          .map(
            ({
              id,
              requestNumber,
              status,
              scheduledAt,
              scheduledDuration,
              createdAt,
            }) => ({
              id,
              requestNumber,
              status,
              scheduledAt,
              scheduledDuration,
              createdAt,
            }),
          ),
      });
    const list = rows.filter(
      (r) => !q.get('status') || r.status === q.get('status'),
    );
    return reply({
      data: list.slice((+q.get('page') - 1) * 10, +q.get('page') * 10),
      pagination: { total: list.length },
    });
  }
  if (
    k === 3 &&
    path === mine[k] + '/minutes' &&
    method === 'GET' &&
    url.searchParams.has('startDate') &&
    url.searchParams.has('endDate')
  )
    return reply({ summary: { totalMinutes: 22, billableMinutes: 30 } });
  const send = (r) => reply(k === 3 ? { callRequest: r } : r);
  const row = rows.find((r) => r.id === id);
  if (method === 'GET' && row && !action) {
    if (scenario === 'portal-other')
      return send({
        ...row,
        subscriberId: 'other',
        clientId: 'other',
        title: 'OTHER_ACCOUNT',
      });
    if (scenario === 'portal-stale' && k === 2) row.quoteVersion++;
    return send(row);
  }
  if (method === 'GET') return reply({}, 404);
  let raw = '';
  for await (const part of req) raw += part;
  const body = raw ? JSON.parse(raw) : {};
  if (
    /subscriberId|clientId|assignedProviderId|callLink/.test(raw) ||
    scenario === 'portal-read'
  )
    return reply({}, 403);
  if (!id && method === 'POST') {
    if (
      !(k === 0
        ? body.consultationType && body.subject && body.description
        : k === 1
          ? body.opinionType &&
            body.jurisdiction?.country &&
            body.legalQuestion &&
            body.backgroundContext &&
            body.relevantFacts
          : k === 2
            ? body.caseType &&
              body.description &&
              body.caseDetails?.plaintiff?.name
            : body.purpose)
    )
      return reply({}, 400);
    const record = {
      ...body,
      id: randomUUID(),
      createdAt: now(),
      updatedAt: now(),
      [k === 1 ? 'clientId' : 'subscriberId']: owner,
      [['requestNumber', 'opinionNumber', 'caseNumber', 'requestNumber'][k]]:
        'NEW-712',
      status: k === 1 ? 'draft' : 'pending',
      paymentStatus: k === 2 ? 'pending' : undefined,
    };
    rows.unshift(record);
    return send(record);
  }
  if (!row) return reply({}, 404);
  if (k === 0 && method === 'POST' && action === 'messages' && body.message)
    return reply({
      id: randomUUID(),
      senderId: owner,
      consultationId: id,
      sentAt: now(),
    });
  if (k === 0 && method === 'POST' && action === 'rating' && body.rating === 5)
    return reply({
      id: randomUUID(),
      subscriberId: owner,
      consultationId: id,
      rating: 5,
    });
  if (k === 0 && method === 'POST' && action === 'dispute' && body.reason)
    row.status = 'disputed';
  else if (k === 1 && method === 'POST' && action === 'submit' && !raw)
    row.status = 'submitted';
  else if ([1, 2].includes(k) && method === 'PUT' && !action)
    Object.assign(row, body);
  else if (
    k === 2 &&
    method === 'POST' &&
    action === 'accept-quote' &&
    body.quoteVersion === 3 &&
    row.quoteVersion === 3
  )
    Object.assign(row, {
      status: 'quote_accepted',
      acceptedQuoteVersion: 3,
      quoteAcceptedAt: now(),
    });
  else if (
    k === 3 &&
    method === 'POST' &&
    action === 'reschedule' &&
    body.scheduledAt?.endsWith('Z') &&
    body.durationMinutes === 30
  )
    Object.assign(row, {
      scheduledAt: body.scheduledAt,
      status: 'rescheduled',
      callLink: null,
    });
  else if (
    body.reason &&
    method === ['PUT', 'POST', 'POST', 'DELETE'][k] &&
    (k === 3 ? !action : action === 'cancel')
  )
    row.status = 'cancelled';
  else return reply({}, 409);
  row.updatedAt = now();
  return send(row);
}
