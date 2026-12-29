import assert from 'node:assert/strict';
import request from 'supertest';
import type { Checks } from './ownership-assertions';

export async function requestFlows(c: Checks) {
  const { tokens, subjects, h, get } = c;
  tokens.contract = h.sign(
    subjects.legacyContract,
    ['user', 'admin', 'system_admin'],
    [
      'read:users',
      'update:users',
      'delete:users',
      'manage:sla',
      'roles:read',
      'roles:assign',
      'roles:remove',
      'roles:sync',
    ],
  );
  await sla(c);
  await analytics(c);
  assert.equal(
    (await get('anonymous', '/health')).services.database,
    'connected',
  );
  assert.equal((await get('anonymous', '/health/ready')).database, true);
  for (const path of [
    '/health/live',
    '/metrics/health',
    '/auth/identity/return',
  ])
    await get('anonymous', path);
  await get('contract', '/');
  await get('contract', '/metrics');
  const previous = { ...process.env };
  try {
    Object.assign(process.env, {
      AUTH0_DOMAIN: 'https://fixture.invalid',
      AUTH0_ALLOWED_CLIENT_IDS: 'web,settings',
      AUTH0_SETTINGS_CLIENT_ID: 'settings',
      AUTH0_REAUTH_CLIENT_ID: 'reauth',
      AUTH0_REAUTH_CLIENT_SECRET: 'fixture',
      AUTH0_REAUTH_CALLBACK_URL:
        'https://fixture.invalid/auth/identity/callback',
      AUTH0_REAUTH_CONNECTIONS: '{"auth0":"local"}',
    });
    for (const suffix of [
      '',
      '/config',
      '/auth0.js',
      '/styles.css',
      '/client.js',
    ])
      await get('anonymous', '/account/login-methods' + suffix);
  } finally {
    for (const key of [
      'AUTH0_DOMAIN',
      'AUTH0_SETTINGS_CLIENT_ID',
      'AUTH0_ALLOWED_CLIENT_IDS',
      'AUTH0_REAUTH_CLIENT_ID',
      'AUTH0_REAUTH_CLIENT_SECRET',
      'AUTH0_REAUTH_CALLBACK_URL',
      'AUTH0_REAUTH_CONNECTIONS',
    ]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
  await users(c);
  await identities(c);
}

async function sla({ post, get, patch, remove, h }: Checks) {
  const actor = 'contract',
    root = '/sla/policies';
  const input = {
    name: 'Test policy',
    requestType: 'consultation',
    priority: 'normal',
    responseTime: 20,
    resolutionTime: 60,
    isActive: false,
  };
  await post(actor, root, {}, 400);
  for (const changes of [
    { priority: 'invalid' },
    { isActive: 'false' },
    { resolutionTime: 19 },
    { escalationTime: 60 },
    { responseTime: 1.5 },
    { ownerId: 'unknown' },
  ])
    await post(actor, root, { ...input, ...changes }, 400);
  const { policy } = await post(actor, root, input);
  assert.equal(policy.isActive, false);
  const path = root + '/' + policy.id;
  assert.equal(
    (await get(actor, root + '?isActive=false&offset=0&limit=1')).total,
    1,
  );
  await get(actor, path);
  await patch(actor, path, { responseTime: 90 }, 400);
  await patch(actor, path, { responseTime: 90, resolutionTime: 120 });
  await post(actor, path + '/activate');
  await get(actor, root + '/by-type/consultation?priority=normal');
  await get(actor, '/sla/calculate?requestType=consultation&priority=normal');
  await get(
    actor,
    '/sla/calculate?requestType=consultation&startDate=2026-02-30',
    400,
  );
  const item = {
    requestId: 'test-1',
    requestType: 'consultation',
    priority: 'normal',
    createdAt: '2026-02-01',
    responseDeadline: '2026-02-02',
    resolutionDeadline: '2026-02-03',
  };
  for (const route of ['check-status', 'check-breaches']) {
    await post(actor, '/sla/' + route, item);
    await post(
      actor,
      '/sla/' + route,
      { ...item, responseDeadline: '2026-02-04' },
      400,
    );
  }
  const batch = '/sla/batch-check';
  await post(actor, batch, [item]);
  for (const bad of [
    [],
    Array(101).fill(item),
    [null],
    [[item]],
    { items: [item] },
  ])
    await post(actor, batch, bad, 400);
  assert.match(
    (await post(actor, batch, [item, { ...item, priority: 'bad' }], 400))
      .message,
    /items\.1\.priority/,
  );
  await post(actor, '/sla/run-status-check');
  await get(actor, '/sla/daily-report');
  await post(actor, path + '/deactivate');
  await remove(actor, path);
  await post(actor, root + '/seed-defaults');
  assert.equal(
    new Set(
      h.matches
        .filter((m) => m.route.includes(' /sla/') && m.status < 300)
        .map((m) => m.route),
    ).size,
    15,
  );
  console.log('SLA: 15 successful routes');
}

async function analytics({ post, get, remove, db, ids }: Checks) {
  const root = '/analytics/metrics',
    cleanup = root + '/cleanup',
    staff = 'staff';
  const metric = { metricName: 'test.batch', metricType: 'counter', value: 5 };
  const initial = await db.analyticsMetric.count();
  for (const metrics of [
    [],
    Array(101).fill(metric),
    [metric, { ...metric, value: '5' }],
    [metric, { ...metric, dimensions: { unknown: 'secret' } }],
    [null],
    [[metric]],
  ]) {
    const response = await post(staff, root + '/batch', { metrics }, 400);
    assert.ok(!response.message.includes('secret'));
  }
  for (const q of [
    '',
    '?olderThanDays=0',
    '?olderThanDays=-1',
    '?olderThanDays=1x',
    '?olderThanDays=3651',
    '?olderThanDays=90&preview=no',
  ])
    await remove(staff, cleanup + q, 400);
  assert.equal(await db.analyticsMetric.count(), initial);
  await db.analyticsMetric.create({
    data: { ...metric, timestamp: new Date(0) },
  });
  const url = cleanup + '?olderThanDays=90';
  const preview = await remove(staff, url + '&preview=true');
  assert.equal(preview.matchedCount, 1);
  assert.equal(preview.deletedCount, 0);
  assert.equal((await remove(staff, url + '&preview=false')).deletedCount, 1);
  assert.equal(await db.analyticsMetric.count(), initial);
  assert.ok(
    await db.auditLog.findFirst({
      where: { action: 'analytics.cleanup', userId: ids.staff },
    }),
  );
  await get(staff, '/reports?orderBy=secret', 400);
  await post(
    staff,
    '/reports/generate/compliance',
    { includeDetails: 'false' },
    400,
  );
  await post(
    staff,
    '/reports/generate/operational',
    { startDate: '2026-01-02', endDate: '2026-01-01' },
    400,
  );
}

async function users({
  post,
  get,
  patch,
  remove,
  ids,
  h,
  subjects,
  tokens,
  db,
}: Checks) {
  const admin = 'contract',
    actor = 'legacy',
    id = ids[actor],
    path = '/users/' + id;
  await get(admin, '/roles');
  const operator = subjects.legacyContract;
  const general = 'generalAdmin';
  tokens.generalAdmin = h.sign(operator, ['system_admin'], ['update:users']);
  tokens.wrongLocal = h.sign(
    subjects.legacy,
    ['system_admin'],
    ['roles:assign'],
  );
  tokens.unknownRole = h.sign(operator, ['SYSTEM ADMIN'], ['roles:read']);
  tokens.historicalRole = h.sign(operator, ['system admin'], ['roles:read']);
  await post(
    general,
    '/admin/roles/users/' + id + '/assign',
    { roleName: 'provider' },
    403,
  );
  await post(
    'wrongLocal',
    '/admin/roles/users/' + id + '/assign',
    { roleName: 'provider' },
    403,
  );
  await post(
    admin,
    '/admin/roles/users/' + ids.legacyContract + '/assign',
    { roleName: 'admin' },
    403,
  );
  await post(
    admin,
    '/admin/roles/users/' + id + '/assign',
    { roleName: 'system' },
    403,
  );
  await post(
    admin,
    '/admin/roles/users/' + id + '/assign',
    { roleName: 'system-admin' },
    400,
  );
  await get('unknownRole', '/roles', 403);
  await get('historicalRole', '/roles');
  await post(admin, '/roles/assign', {
    userId: subjects[actor],
    role: 'client',
  });
  const roles = '/admin/roles',
    userRoles = roles + '/users/' + id;
  for (const url of [
    roles,
    roles + '/permissions',
    roles + '/user/permissions',
    roles + '/user/users?limit=2',
    userRoles,
  ])
    await get(admin, url);
  await post(admin, userRoles + '/assign', { roleName: 'provider' });
  await remove(admin, userRoles + '/roles/provider');
  const before = await db.userRole.findMany({
    where: { userId: id },
    orderBy: { roleId: 'asc' },
  });
  const compared = await post(admin, userRoles + '/sync');
  assert.deepEqual(compared.differences, {
    missingInAuth0: ['admin', 'client'],
    onlyInAuth0: [],
  });
  assert.deepEqual(
    await db.userRole.findMany({
      where: { userId: id },
      orderBy: { roleId: 'asc' },
    }),
    before,
  );
  for (const action of ['roles:assign', 'roles:remove', 'roles:sync'])
    assert.ok(
      await db.auditLog.count({
        where: { entityId: id, userId: ids.legacyContract, action },
      }),
    );
  await post('anonymous', '/users/check-email', { email: 'new@example.test' });
  await post('anonymous', '/users/check-username', { username: 'newuser' });
  await get(actor, '/users/me');
  await get(actor, '/users/me/identities');
  await patch(actor, '/users/me', { city: 'Cairo' });
  await patch(actor, '/users/me', { isAdmin: true }, 400);
  for (const value of [
    '-1',
    '0',
    '1.5',
    '101',
    '1e2',
    '0x10',
    '2x',
    '1&limit=5',
  ])
    await get(admin, '/users?limit=' + value, 400);
  await get(admin, '/users?emailVerified=0', 400);
  const filtered = await get(
    admin,
    '/users?mobileVerified=false&emailVerified=false&limit=3',
  );
  assert.ok(
    filtered.users.length > 0 &&
      filtered.users.every(
        (user: { mobileVerified: boolean; emailVerified: boolean }) =>
          user.mobileVerified === false && user.emailVerified === false,
      ),
  );
  await get(admin, '/users/search?query=example&fields=email');
  await get(admin, path);
  await get(admin, '/users/email/' + id + '@example.test');
  await get(admin, '/users/username/' + id);
  await patch(admin, path, { city: 'Giza' });
  await patch(admin, path + '/status', { status: 'active' });
  for (const [who, url, phoneNumber] of [
    [actor, '/users/me', '+201000000001'],
    [admin, path, '+201000000002'],
  ]) {
    await post(who, url + '/send-mobile-otp', { phoneNumber });
    await post(who, url + '/verify-mobile-otp', {
      phoneNumber,
      otpCode: h.otp.get(phoneNumber),
    });
  }
  await post(admin, path + '/verify-email');
  await post(admin, path + '/verify-mobile');
  await remove(admin, path);
  await post(admin, path + '/restore');
}

async function identities({ h, db, tokens, ids, get, post, remove }: Checks) {
  const who = 'partner',
    actor = tokens[who],
    server = h.app.getHttpServer();
  const root = '/users/me/identities',
    challenges = '/users/me/identity-challenges/';
  const current = await db.userIdentity.findFirstOrThrow({
    where: { userId: ids[who], isPrimary: true },
  });
  async function proof(path: string, body = {}, bearer = actor) {
    const result = await request(server)
      .post(path)
      .set('Authorization', bearer)
      .send(body);
    assert.ok(result.status < 300, path + ' ' + JSON.stringify(result.body));
    const state = new URL(result.body.authorizationUrl).searchParams.get(
      'state',
    );
    const cookie = result.headers['set-cookie'][0].split(';')[0];
    await request(server)
      .get('/auth/identity/callback')
      .query({ state, code: 'fixture' })
      .set('Cookie', cookie)
      .expect(200);
    return result.body.id as string;
  }
  const provider = { provider: 'google_oauth2' };
  const cancel = await post(who, root + '/link', provider);
  await get(who, challenges + cancel.id);
  await remove(who, challenges + cancel.id);
  const link = challenges + (await proof(root + '/link', provider));
  await proof(link + '/verify-provider');
  await post(who, link + '/confirm', { intent: 'link' });
  const added = await db.userIdentity.findFirstOrThrow({
    where: { userId: ids[who], providerUserId: h.identitySubject },
  });
  const path = root + '/' + added.id;
  // The login must follow linking and cannot postdate issuance of its JWT.
  await new Promise((resolve) =>
    setTimeout(resolve, 1001 - (Date.now() % 1000)),
  );
  const next = h.sign(h.identitySubject, ['user'], [], {
    'https://exoln.com/login_at': Math.floor(Date.now() / 1000),
  });
  const promote = await proof(path + '/primary-challenge', {}, next);
  await request(server)
    .patch(path + '/set-primary')
    .set('Authorization', next)
    .set('x-identity-challenge', promote)
    .expect(200);
  const unlink = await proof(path + '/unlink-challenge', {
    proofIdentityId: current.id,
  });
  await request(server)
    .delete(path)
    .set('Authorization', actor)
    .set('x-identity-challenge', unlink)
    .expect(200);
  await get(who, root + '/revoked');
  const relink = challenges + (await proof(path + '/relink'));
  await proof(relink + '/verify-provider');
  await post(who, relink + '/confirm-relink', {
    intent: 'relink',
    sessionScope: 'all_apps',
  });
}
