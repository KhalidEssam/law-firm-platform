// Test server only. No network calls or real dispatch.
const id = '12345678-1111-4111-8111-111111111111',
  other = '23456789-1111-4111-8111-111111111111',
  now = '2026-03-11T10:00:00.000Z';
const base = {
  id,
  createdAt: now,
  updatedAt: now,
  isActive: false,
  version: 1,
  private: 'PRIVATE_RECORD',
};
const rule = {
  ...base,
  name: 'Urgent consultations',
  requestType: 'consultation',
  routingStrategy: 'load_balanced',
  priority: 20,
  conditions: { urgencies: ['urgent'] },
  targetProviders: { minRating: 4 },
};
const template = {
  ...base,
  name: 'Appointment reminder',
  code: 'reminder',
  channel: 'in_app',
  body: 'Welcome {{name}}',
  bodyAr: 'مرحبًا {{name}}',
  variables: [{ name: 'name', required: true }],
  publishedAt: null,
};
const policy = {
  ...base,
  requestType: 'call',
  name: 'Standard calls',
  priority: 'normal',
  responseTime: 30,
  resolutionTime: 120,
  escalationTime: null,
};
const spec = {
  ...base,
  name: 'Corporate',
  nameAr: 'الشركات',
  category: 'Commercial',
};
const dispute = {
  ...base,
  userId: other,
  reason: 'Service delivery',
  description: 'Please review the request.',
  status: 'open',
  priority: 'normal',
};
const refund = {
  ...base,
  userId: other,
  reason: 'Duplicate charge',
  amount: 300,
  currency: 'EGP',
  status: 'pending',
};
const db = new Map();
export async function adminFixture(req, reply, token, scenario) {
  if (!db.has(token))
    db.set(
      token,
      structuredClone({
        rules: [rule],
        templates: [template],
        policy,
        spec,
        dispute,
        refund,
      }),
    );
  const state = db.get(token);
  const { pathname: path, searchParams: q } = new URL(
    req.url,
    'http://localhost',
  );
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const data = raw ? JSON.parse(raw) : undefined;
  const ok = (data) => reply({ success: true, data });
  const list = (key, row) => reply({ [key]: [row], total: 1 });
  if (scenario === 'ops-revoked') return reply({}, 403);
  if (path === '/admin/routing/rules/test')
    return reply({
      matchingRule: { id, priority: 20, strategy: 'load_balanced' },
      evaluatedRules: [],
    });
  if (path === '/admin/routing/stats')
    return reply({
      stats: {
        activeRules: state.rules.filter((r) => r.isActive).length,
        totalRules: state.rules.length,
      },
    });
  if (path === '/admin/routing/providers/workload')
    return list('providers', {
      providerId: other,
      providerName: 'Workload sample',
      activeRequests: 4,
      pendingRequests: 2,
      inProgressRequests: 2,
      completedToday: 1,
      isAvailable: true,
    });
  if (path === '/admin/routing/auto-assign')
    return reply({
      success: false,
      requestId: data.requestId,
      reason: 'PRIVATE_RECORD',
    });
  if (path === '/admin/routing/reassign')
    return reply({
      success: true,
      requestId: data.requestId,
      providerId: data.newProviderId,
    });
  if (path === '/notifications' || path === '/notifications/templated')
    return ok({
      id,
      stored: path === '/notifications',
      email: path === '/notifications' ? 'failed' : 'accepted',
    });
  for (const [key, url] of [
    ['rules', '/admin/routing/rules'],
    ['templates', '/notifications/templates'],
  ]) {
    if (!path.startsWith(url)) continue;
    const rules = key === 'rules',
      rows = state[key],
      send = (row) => (rules ? reply({ rule: row }) : ok(row));
    if (path === url) {
      if (req.method === 'POST') {
        const created = { ...base, id: other, ...data, publishedAt: null };
        rows.unshift(created);
        return send(created);
      }
      const filtered = rows.filter(
        (r) =>
          (!q.has('search') || r.name.includes(q.get('search'))) &&
          (!q.has('isActive') || String(r.isActive) === q.get('isActive')),
      );
      const pagination = { total: filtered.length, limit: 10, offset: 0 };
      return rules
        ? reply({ rules: filtered, ...pagination })
        : reply({ success: true, data: filtered, pagination });
    }
    const [keyId, op] = path.slice(url.length + 1).split('/');
    const row = rows.find((r) => r.id === keyId);
    if (!row) return reply({}, 404);
    if (req.method === 'GET') return send(row);
    if (op === 'render')
      return ok({
        body: 'Welcome ' + data.variables.name,
        bodyAr: 'مرحبًا ' + data.variables.name,
      });
    if (
      scenario === 'ops-stale' ||
      (data?.version ?? Number(q.get('version'))) !== row.version
    )
      return reply({}, 409);
    if (req.method === 'DELETE') {
      if (row.isActive || data) return reply({}, 400);
      rows.splice(rows.indexOf(row), 1);
      return rules
        ? reply({ message: 'Routing rule deleted successfully' })
        : reply(undefined, 204);
    }
    if (req.method === 'PUT') {
      if (row.isActive || data.code || data.channel) return reply({}, 400);
      Object.assign(row, data);
    } else if (req.method === 'PATCH') {
      if (
        Object.keys(data).length !== 1 ||
        !['activate', 'deactivate'].includes(op)
      )
        return reply({}, 400);
      row.isActive = op === 'activate';
      if (!rules) row.publishedAt = row.isActive ? now : null;
    } else return reply({}, 400);
    row.version++;
    return send(row);
  }
  const metric = { count: 2, sum: 12 };
  const bucket = { total: 10, onTrack: 7, breached: 1, atRisk: 2 };
  if (path === '/dashboard/admin/summary')
    return reply({
      last30Days: {
        requestsCreated: metric,
        requestsCompleted: { count: 0, sum: 0 },
      },
      generatedAt: now,
    });
  if (path === '/analytics/metrics/aggregate')
    return reply({ metricName: data.metricName, count: 2, sum: 12, avg: 6 });
  if (path === '/analytics/metrics/timeseries')
    return reply({
      metricName: data.metricName,
      dataPoints: [{ timestamp: now, value: 12 }],
    });
  if (
    path === '/call-requests/' + id ||
    path === '/call-requests/' + id + '/assign'
  ) {
    if (req.method === 'POST') {
      if (data.providerId !== other || Object.keys(data).length !== 1)
        return reply({}, 400);
      state.providerId = other;
    }
    return reply({
      callRequest: {
        ...base,
        requestNumber: 'REQ-12',
        subscriberId: id,
        status: state.providerId ? 'assigned' : 'pending',
        assignedProviderId: state.providerId,
      },
    });
  }
  if (path === '/analytics/metrics')
    return list('data', {
      id,
      metricName: 'requests.created',
      metricType: 'counter',
      timestamp: now,
      value: 12,
      dimensions: { hidden: 'PRIVATE_RECORD' },
    });
  const report = {
    id,
    name: 'Monthly overview',
    reportType: 'operational',
    generatedAt: now,
    status: 'completed',
    fileUrl: 'https://unsafe-storage.test/',
    resultData: 'PRIVATE_RECORD',
  };
  if (path === '/memberships/admin/tier-distribution')
    return reply({
      distribution: [
        { tierId: 7, tierName: 'Professional', activeCount: 9, totalCount: 12 },
      ],
    });
  if (path === '/reports/' + id) {
    if (req.method === 'DELETE') {
      state.deleted = true;
      return reply(undefined, 204);
    }
    return reply(report);
  }
  if (path === '/reports' && state.deleted)
    return reply({ data: [], total: 0 });
  if (path === '/reports')
    return list(
      'data',
      scenario === 'ops-manager-leak'
        ? { ...report, reportType: 'financial' }
        : report,
    );
  if (path.startsWith('/reports/generate/'))
    return reply({ ...report, reportType: path.split('/').pop() });
  if (path === '/sla/daily-report')
    return reply({
      date: now,
      consultations: bucket,
      legalOpinions: bucket,
      serviceRequests: bucket,
      litigationCases: bucket,
      callRequests: bucket,
    });
  for (const [resource, url] of [
    ['policy', '/sla/policies'],
    ['spec', '/specializations'],
  ]) {
    const isPolicy = resource === 'policy';
    if (path === url && req.method === 'GET') {
      const key = isPolicy ? 'policies' : 'data';
      return state[resource]
        ? list(key, state[resource])
        : reply({ [key]: [], total: 0 });
    }
    if (!path.startsWith(url + '/' + id)) continue;
    const row = state[resource];
    if (!row) return reply({}, 404);
    if (req.method === 'DELETE') {
      if (row.isActive) return reply({}, 409);
      state[resource] = undefined;
      return reply(undefined, 204);
    }
    if (req.method !== 'GET') {
      if (req.method !== (isPolicy ? 'POST' : 'PUT')) return reply({}, 400);
      row.isActive = path.endsWith('/activate');
      row.updatedAt = new Date().toISOString();
    }
    return reply(isPolicy ? { policy: row } : row);
  }
  if (path === '/admin/roles')
    return list('roles', { id: 1, name: 'Manager', permissionCount: 3 });
  if (path === '/users' || path === '/users/search')
    return list('users', {
      id,
      email: 'user@example.test',
      username: 'sample',
      emailVerified: true,
      mobileVerified: false,
      auth0Id: 'PRIVATE_RECORD',
    });
  if (
    path === '/memberships/admin/list' ||
    path === '/memberships/admin/expiring'
  )
    return list('memberships', {
      ...base,
      userId: other,
      tierId: 7,
      startDate: now,
      autoRenew: false,
    });
  if (path === '/memberships/admin/statistics')
    return reply({
      statistics: {
        totalMemberships: 12,
        activeMemberships: 9,
        expiringThisMonth: 2,
      },
    });
  if (path === '/memberships/tiers')
    return list('tiers', {
      id: 7,
      name: 'Professional',
      nameAr: 'المهنية',
      price: 200,
      priceMinor: '20000',
      currency: 'EGP',
      billingCycle: 'monthly',
      quota: {},
      benefits: [],
      isActive: true,
    });
  if (path === '/memberships/tiers/7/services')
    return list('tierServices', {
      serviceId: 'calls',
      quotaPerMonth: 3,
      quotaPerYear: null,
      rolloverUnused: false,
      discountPercent: 0,
    });
  if (path === '/billing/invoices')
    return list('invoices', {
      ...base,
      invoiceNumber: 'INV-100',
      membershipId: other,
      status: 'paid',
      isOverdue: false,
      amount: 200,
      currency: 'EGP',
      dueDate: now,
    });
  if (path === '/billing/transactions')
    return list('transactions', {
      ...base,
      userId: other,
      type: 'payment',
      status: 'completed',
      isDebit: true,
      isCredit: false,
      amount: 200,
      currency: 'EGP',
    });
  if (path === '/billing/refunds') return list('refunds', state.refund);
  if (path === '/billing/disputes') return list('disputes', state.dispute);
  if (path.startsWith('/billing/refunds/' + id)) {
    if (req.method === 'PATCH')
      state.refund.status = path.endsWith('/approve') ? 'approved' : 'rejected';
    return reply({ refund: state.refund });
  }
  if (path.startsWith('/billing/disputes/' + id)) {
    if (req.method === 'PATCH') {
      state.dispute.status = 'under_review';
      state.dispute.updatedAt = '2026-03-12T10:00:00.000Z';
    }
    return reply({ dispute: state.dispute });
  }
  if (
    [
      '/consultation-requests',
      '/litigation-cases',
      '/legal-opinion-requests',
      '/call-requests',
    ].includes(path)
  )
    return reply({
      data: [
        {
          ...base,
          requestNumber: 'REQ-12',
          status: state.providerId ? 'assigned' : 'pending',
        },
      ],
      total: 1,
      pagination: { total: 1 },
    });
  return reply({}, 404);
}
