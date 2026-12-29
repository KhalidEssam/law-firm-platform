import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, tierId, formatPrice, type Tier } from '../lib/catalog';
import { findService, phone } from '../lib/content';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const tier: Tier = {
  id: 7,
  name: 'Test tier',
  price: 21.75,
  priceMinor: '2175',
  currency: 'EGP',
  quota: {},
  billingCycle: 'quarterly',
  isActive: true,
  benefits: [],
};
const base = 'http://127.0.0.1:3000';
const mock = (data: unknown, status = 200) =>
  catalog(base, async () => Response.json(data, { status }));

test('original logo bytes, call URI and allowed service continuations', () => {
  const file = readFileSync('public/brand/target-firm-logo.png');
  assert.equal(
    createHash('sha256').update(file).digest('hex'),
    'db5c31d4d21269dcf27af32fbd68a074decc0d3971d4ced74ff73b581eec2552',
  );
  assert.equal(phone.href, 'tel:+201107260038');
  assert.equal(phone.number, '+20 11 07260038');
  assert.equal(findService('consultations')?.slug, 'consultations');
  for (const s of [
    'constructor',
    '../portal',
    'https://example.org',
    ['calls'],
  ])
    assert.equal(findService(s), undefined);
});
test('reject ambiguous or out-of-range tier paths', () => {
  assert.equal(tierId('2'), 2);
  for (const s of [
    '',
    '1e3',
    '1/2',
    '02',
    '0',
    '1.0',
    ' 3',
    '2147483648',
    '../',
    '-1',
  ])
    assert.equal(tierId(s), null);
});
test('only active public data, explicit empty result and real money', async () => {
  const res = await mock({
    tiers: [
      { ...tier, internal: 'discard' },
      { ...tier, id: 8, isActive: false },
    ],
  }).list();
  assert.deepEqual(res, { ok: true, data: [tier] });
  assert.deepEqual(await mock({ tiers: [] }).list(), { ok: true, data: [] });
  assert.match(formatPrice(tier, 'en'), /EGP\s21\.75/);
  assert.match(formatPrice(tier, 'ar'), /EGP/);
  assert.deepEqual(await mock({ tier }).detail(9), { ok: false, status: 404 });
  assert.deepEqual(
    await mock({ tier: { ...tier, isActive: false } }).detail(7),
    { ok: false, status: 404 },
  );
});
test('invalid or missing price never becomes a free plan', async () => {
  for (const price of [undefined, null, '0', -1]) {
    assert.deepEqual(await mock({ tiers: [{ ...tier, price }] }).list(), {
      ok: false,
      status: 502,
    });
  }
  assert.deepEqual(
    await mock({ tiers: [{ ...tier, price: 0, priceMinor: '0' }] }).list(),
    {
      ok: true,
      data: [{ ...tier, price: 0, priceMinor: '0' }],
    },
  );
});
test('no redirects, credentials, private fields or fallback caching on the four GETs', async () => {
  const calls: string[] = [];
  const limits = {
    quotaPerMonth: 0,
    quotaPerYear: null,
    rolloverUnused: false,
  };
  const entry = { ...limits, serviceId: 'fixture-id', discountPercent: 0 };
  const responses = [
    { tiers: [tier] },
    { tier },
    { tierServices: [entry] },
    { quota: { ...limits, isUnlimited: false } },
  ];
  const api = catalog(base, async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.method ?? 'GET', 'GET');
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.redirect, 'manual');
    assert.deepEqual(init?.headers, { Accept: 'application/json' });
    return Response.json(responses.shift());
  });
  assert.ok((await api.list()).ok);
  assert.ok((await api.detail(7)).ok);
  assert.deepEqual(await api.services(7), { ok: true, data: [entry] });
  assert.deepEqual(await api.quota(7, entry), {
    ok: true,
    data: { ...limits, isUnlimited: false },
  });
  assert.deepEqual(
    calls,
    ['', '/7', '/7/services', '/7/services/fixture-id/quota'].map(
      (s) => base + '/memberships/tiers' + s,
    ),
  );
  assert.deepEqual(await mock({ quota: null }).quota(7, entry), {
    ok: true,
    data: null,
  });
  assert.equal(
    (await mock({ tierServices: [{ ...entry, serviceId: '..' }] }).services(7))
      .ok,
    false,
  );
});
test('API denial, network failure and malformed envelopes do not leak details', async () => {
  for (const status of [400, 401, 403, 404, 409, 429, 503])
    assert.deepEqual(await mock({ message: 'sensitive' }, status).list(), {
      ok: false,
      status,
    });
  assert.deepEqual(await mock({}).list(), { ok: false, status: 502 });
  assert.deepEqual(
    await catalog(base, async () => {
      throw Error('private');
    }).list(),
    { ok: false, status: 503 },
  );
  for (const origin of [
    'http://example.org',
    'https://user@example.org',
    'https://example.org/api',
    'invalid',
  ]) {
    let called = false;
    const result = await catalog(origin, async () => {
      called = true;
      return Response.json({});
    }).list();
    assert.equal(called, false);
    assert.equal(result.ok, false);
  }
});
test('exact minor units, including fractional zeros and values above Number precision', async () => {
  for (const priceMinor of [undefined, '000', '-1', '3.4', 33, '1e5']) {
    assert.deepEqual(await mock({ tiers: [{ ...tier, priceMinor }] }).list(), {
      ok: false,
      status: 502,
    });
  }
  assert.match(formatPrice({ ...tier, priceMinor: '5' }, 'en'), /0\.05/);
  assert.match(
    formatPrice({ ...tier, priceMinor: '900719925474099301' }, 'en'),
    /9,007,199,254,740,993\.01/,
  );
  assert.match(formatPrice({ ...tier, priceMinor: '12340' }, 'ar'), /١٢٣٫٤٠/);
});
test('specializations select public bilingual fields and handle empty and malformed results', async () => {
  const row = {
    id: 'a',
    name: 'Contracts',
    nameAr: 'العقود',
    description: null,
  };
  const client = catalog(base, async (url, init) => {
    assert.equal(String(url), base + '/specializations/active');
    assert.deepEqual(init?.headers, { Accept: 'application/json' });
    return Response.json({ data: [{ ...row, private: 'ignored' }], total: 1 });
  });
  assert.deepEqual(await client.specializations(), {
    ok: true,
    data: { data: [row], total: 1 },
  });
  assert.deepEqual(await mock({ data: [], total: 0 }).specializations(), {
    ok: true,
    data: { data: [], total: 0 },
  });
  assert.deepEqual(await mock({ data: [{}], total: 1 }).specializations(), {
    ok: false,
    status: 502,
  });
});
test('rejects upstream redirects without following them', async () => {
  let calls = 0;
  const client = catalog(base, async (_, init) => {
    calls++;
    assert.equal(init?.redirect, 'manual');
    return new Response(null, {
      status: 302,
      headers: { Location: 'https://unrelated.invalid' },
    });
  });
  assert.deepEqual(await client.list(), { ok: false, status: 502 });
  assert.equal(calls, 1);
});
