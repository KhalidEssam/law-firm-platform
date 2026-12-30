import assert from 'node:assert/strict';

const local = 'http://127.0.0.1:18082';
const remote = 'https://api-staging.rwaq.app';
const base = process.argv[2] ?? local;
assert.ok([local, 'http://127.0.0.1:18087', remote].includes(base), 'Use the local or staging origin');
const origin = 'https://target-firm.rwaq.app';

async function check(path, status, options = {}) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    ...options,
  });
  const label = (options.method ?? 'GET') + ' ' + path;
  assert.equal(response.status, status, label);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  console.log(label, status);
  return response;
}

assert.equal((await (await check('/health/live', 200)).json()).status, 'ok');
assert.deepEqual(await (await check('/health/ready', 200)).json(), {
  status: 'ok',
  database: true,
});
for (const [path, field] of [
  ['/memberships/tiers', 'tiers'],
  ['/specializations', 'data'],
  ['/specializations/active', 'data'],
  ['/specializations/categories', 'categories'],
]) {
  const response = await check(path, 200, { headers: { origin } });
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.ok(Array.isArray((await response.json())[field]));
}
const preflight = await check('/memberships/tiers', 204, {
  method: 'OPTIONS',
  headers: { origin, 'access-control-request-method': 'GET' },
});
assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
const other = await check('/memberships/tiers', 200, {
  headers: { origin: 'https://unrelated.invalid' },
});
assert.equal(other.headers.get('access-control-allow-origin'), null);
await check('/users/me', 401);
await check('/users/me', 401, { headers: { authorization: 'Bearer invalid' } });
for (const path of [
  '/metrics',
  '/api/docs',
  '/account/login-methods',
  '/documents',
]) {
  await check(path, 404);
}
await check('/memberships/tiers', 404, { method: 'POST' });
for (const path of [
  '/memberships/tiers/0',
  '/memberships/tiers/7001/admin',
  '/memberships/tiers/7001/services/consultation',
  '/memberships/tiers/7001/services/consultation/quota/extra',
])
  await check(path, 404);
await check('/memberships/tiers/7001', 404, { method: 'PATCH' });
if (process.argv.includes('--demo')) {
  const tiers = (await (await check('/memberships/tiers', 200)).json()).tiers;
  for (const [id, priceMinor, monthly] of [
    [7001, '49975', 2],
    [7002, '125000', 5],
  ]) {
    const path = '/memberships/tiers/' + id;
    const { tier } = await (await check(path, 200)).json();
    assert.deepEqual(
      tier,
      tiers.find((t) => t.id === id),
    );
    assert.equal(tier.currency, 'EGP');
    assert.equal(tier.priceMinor, priceMinor);
    assert.ok(tier.nameAr);
    const { tierServices } = await (
      await check(path + '/services', 200)
    ).json();
    assert.equal(tierServices[0].serviceId, 'consultation');
    const { quota } = await (
      await check(path + '/services/consultation/quota', 200)
    ).json();
    assert.equal(quota.quotaPerMonth, monthly);
    assert.equal(quota.quotaPerYear, monthly * 12);
    assert.equal(quota.rolloverUnused, id === 7002);
  }
  const areas = await (await check('/specializations/active', 200)).json();
  assert.ok(areas.data.some((a) => a.id === 'stage-labor' && a.nameAr));
}
console.log('Read-only preview verified for', base);
