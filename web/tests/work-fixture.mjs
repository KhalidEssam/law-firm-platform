import { owner } from './portal-fixture.mjs';
const client = 'fa789652-120f-4c75-ab92-f8054796a224';
const at = (offset = 0) => new Date(Date.now() + offset).toISOString();
const sessions = new Map();
const routes = [
  'consultation-requests',
  'legal-opinion-requests',
  'litigation-cases',
  'call-requests',
];
const assigned = [
  'assigned/me',
  'my-assignments',
  'my-assignments',
  'provider/' + owner,
];

function seed(scenario) {
  const base = {
    createdAt: at(-86400000),
    updatedAt: at(-3600000),
    assignedAt: at(-7200000),
    status: 'assigned',
    subscriberId: client,
    assignedProviderId: owner,
    privateNotes: 'PRIVATE_STAFF',
  };
  const call = {
    ...base,
    assignedAt: undefined,
    purpose: 'Discuss representation and next steps',
    requestNumber: 'CALL-0134',
  };
  const rows = [
    {
      ...base,
      requestNumber: 'CON-0891',
      subject: 'Review of commercial lease',
      description: 'Review renewal and notice requirements.',
      urgency: 'high',
      slaDeadline: at(86400000),
    },
    {
      ...base,
      subscriberId: undefined,
      assignedProviderId: undefined,
      clientId: client,
      assignedLawyerId: owner,
      opinionNumber: 'OP-0452',
      draftVersion: 0,
      subject: 'الرأي القانوني بشأن حقوق الشركاء',
      legalQuestion: 'What consent is required to transfer shares?',
      backgroundContext: 'A transfer is under consideration.',
      requestedDeliveryDate: at(172800000),
      draft: 'PRIVATE_DRAFT',
    },
    {
      ...base,
      assignedAt: undefined,
      caseNumber: 'CASE-1128',
      status: 'pending',
      title: 'Construction contract dispute',
      paymentStatus: 'pending',
      quoteVersion: 0,
      courtName: 'Commercial Court',
      caseDetails: {
        courtFileNumber: 'B-621',
        claimAmount: 20000,
        claimCurrency: 'SAR',
      },
    },
    call,
    {
      ...call,
      requestNumber: 'CALL-0135',
      status: 'scheduled',
      scheduledAt: at(-60000),
      scheduledDuration: 60,
      callPlatform: 'google_meet',
      callLink: 'https://meet.google.com/private-room',
    },
    {
      ...call,
      requestNumber: 'CALL-0136',
      status: 'scheduled',
      scheduledAt: at(86400000),
      scheduledDuration: 45,
      callPlatform: 'zoom',
      callLink: 'https://zoom.us/private-room',
    },
  ].map((r, i) => ({ ...r, id: '12345678-1234-4123-8123-12345678901' + i }));
  if (scenario === 'work-mixed') rows[2].subscriberId = owner;
  if (scenario === 'work-revise')
    Object.assign(rows[1], { status: 'revision_requested', draftVersion: 3 });
  return { rows, reads: 0 };
}
export async function workFixture(req, reply, token, scenario) {
  if (req.headers.cookie) return reply({}, 403);
  const state = sessions.get(token) ?? seed(scenario);
  sessions.set(token, state);
  const { rows } = state;
  const url = new URL(req.url, 'http://localhost'),
    [, collection, ...tail] = url.pathname.split('/');
  const k = routes.indexOf(collection),
    params = url.searchParams,
    path = tail.join('/');
  if (
    collection === 'documents' &&
    req.method === 'GET' &&
    [
      'request/legal_opinion/' + rows[1].id,
      'request/litigation_case/' + rows[2].id,
    ].includes(path)
  )
    return reply({
      data: [
        {
          fileName: 'Statement.pdf',
          fileUrl: 'unsafe-storage',
          isVerified: true,
          uploadedAt: at(-86400000),
        },
      ],
    });
  if (k < 0) return reply({}, 404);
  if (scenario === 'work-denied' || (scenario === 'work-lawyer' && k === 0))
    return reply({}, 403);
  if (scenario === 'work-partial' && k === 1) return reply({}, 403);
  if (scenario === 'work-limited') return reply({}, 429);
  if (req.method === 'GET') {
    if (
      k === 3 &&
      path === assigned[k] + '/availability' &&
      params.has('scheduledAt')
    )
      return reply({ isAvailable: params.get('durationMinutes') !== '45' });
    if (k === 3 && [assigned[k], assigned[k] + '/upcoming'].includes(path)) {
      if (params.get('limit') !== '11' || !params.has('offset'))
        return reply({}, 400);
      return reply({
        callRequests: rows
          .slice(path.endsWith('upcoming') ? 5 : 3)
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
    }
    if (path === assigned[k]) {
      if (params.get('limit') !== '10' || !params.has('page'))
        return reply({}, 400);
      const data = rows
        .slice(k, k + 1)
        .filter(
          (r) =>
            (!params.has('status') || r.status === params.get('status')) &&
            r.assignedProviderId !== client,
        );
      return reply({ data, pagination: { total: data.length } });
    }
  }
  const [id, task] = tail;
  const i = rows.findIndex((r) => r.id === id);
  if (i < 0 || Math.min(3, i) !== k) return reply({}, 404);
  const r = rows[i];
  const send = () => reply(k === 3 ? { callRequest: r } : r);
  if (req.method === 'GET' && !task) {
    if (scenario === 'work-lost' && ++state.reads > 1)
      Object.assign(r, {
        assignedProviderId: client,
        subject: 'FOREIGN_DATA',
        callLink: 'https://meet.google.com/foreign',
      });
    if (scenario === 'work-stale' && ++state.reads > 1) r.quoteVersion++;
    return send();
  }
  if (
    scenario === 'work-read' ||
    scenario === 'work-revoked' ||
    r.assignedProviderId === client
  )
    return reply({}, 403);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  if (
    req.method !==
    (task === 'call-link'
      ? 'PATCH'
      : k === 0 && task !== 'messages'
        ? 'PUT'
        : 'POST')
  )
    return reply({}, 405);
  if (task === 'messages' && k === 0 && body.message)
    return reply({
      id,
      consultationId: id,
      senderId: owner,
      message: body.message,
      messageType: 'text',
      sentAt: at(),
    });
  if (k === 0 && task === 'in-progress') r.status = 'in_progress';
  else if (k === 0 && task === 'complete') r.status = 'completed';
  else if (k === 1 && task === 'start-research') r.status = 'research_phase';
  else if (k === 1 && task === 'start-drafting')
    r.status = r.status === 'revision_requested' ? 'revising' : 'drafting';
  else if (k === 1 && task === 'submit-for-review') {
    r.status = 'internal_review';
    r.draftVersion++;
  } else if (
    k === 2 &&
    task === 'send-quote' &&
    typeof body.amount === 'number' &&
    body.validUntil?.endsWith('Z') &&
    !('quoteVersion' in body)
  ) {
    Object.assign(r, {
      quoteAmount: { amount: body.amount, currency: body.currency },
      quoteDetails: body.quoteDetails,
      quoteIssuedAt: at(),
      quoteVersion: r.quoteVersion + 1,
      quoteValidUntil: body.validUntil,
      status: 'quote_sent',
    });
  } else if (k === 3) {
    if (['schedule', 'reschedule'].includes(task)) {
      if (
        !body.scheduledAt.endsWith('Z') ||
        !Number.isInteger(body.durationMinutes)
      )
        return reply({}, 400);
      if (body.durationMinutes === 45) return reply({}, 409);
      Object.assign(r, {
        status: task === 'schedule' ? 'scheduled' : 'rescheduled',
        scheduledAt: body.scheduledAt,
        scheduledDuration: body.durationMinutes,
        callLink: body.callLink,
        callPlatform: body.platform,
      });
    } else if (task === 'call-link' && body.platform === 'zoom')
      Object.assign(r, {
        callLink: body.callLink,
        callPlatform: body.platform,
      });
    else if (task === 'start')
      Object.assign(r, { status: 'in_progress', callStartedAt: at() });
    else if (task === 'end')
      Object.assign(r, {
        status: 'completed',
        callEndedAt: at(),
        completedAt: at(),
        actualDuration: 1,
        callLink: undefined,
      });
    else if (task === 'no-show')
      Object.assign(r, { status: 'no_show', callLink: undefined });
    else return reply({}, 400);
  } else return reply({}, 400);
  r.updatedAt = at();
  return send();
}
