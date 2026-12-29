// Disposable public DTOs for Playwright only. Never imported by the app.
import { createServer } from 'node:http';
import { owner, portalFixture } from './portal-fixture.mjs';
import { recordsFixture } from './records-fixture.mjs';
import { workFixture } from './work-fixture.mjs';
import { adminFixture } from './admin-fixture.mjs';
import { supportFixture } from './support-fixture.mjs';
const tier = {
  id: 7,
  name: 'Fixture tier',
  nameAr: 'خطة اختبار',
  price: 21.75,
  priceMinor: '2175',
  currency: 'EGP',
  billingCycle: 'quarterly',
  quota: { consultationsPerMonth: 0 },
  benefits: [],
  isActive: true,
};
const limits = { quotaPerMonth: 11, quotaPerYear: null, rolloverUnused: true };
const prefix = '/memberships/tiers';
let state = 'full';
const accounts = new Map();
createServer(async (req, res) => {
  const reply = (data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (req.url === '/ready') return reply({});
  if (
    req.headers.authorization?.startsWith('Bearer ') &&
    !req.url.startsWith('/users/me')
  ) {
    const token = req.headers.authorization.slice(7);
    const { scenario } = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString(),
    );
    if (scenario?.startsWith('ops'))
      return adminFixture(req, reply, token, scenario);
    if (scenario?.startsWith('work'))
      return workFixture(req, reply, token, scenario);
    if (scenario?.startsWith('desk'))
      return supportFixture(req, reply, token, scenario);
  }
  if (
    /^\/(billing|support-tickets|notifications|payment-methods|documents\/request\/support_ticket|memberships\/(?!tiers))/.test(
      req.url,
    )
  )
    return recordsFixture(req, reply);
  if (req.url.startsWith('/documents/request/'))
    return portalFixture(req, reply);
  if (
    /^\/(consultation-requests|legal-opinion-requests|litigation-cases|call-requests)(\/|$)/.test(
      req.url,
    )
  )
    return portalFixture(req, reply);
  if (req.url.startsWith('/users/me')) {
    if (req.headers.cookie || !req.headers.authorization?.startsWith('Bearer '))
      return reply({}, 401);
    const token = req.headers.authorization.slice(7);
    const { scenario } = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString(),
    );
    if (scenario === 'account-throttle') return reply({}, 429);
    if (scenario === 'expired') return reply({}, 401);
    if (scenario === 'denied') return reply({}, 403);
    if (scenario === 'conflict') return reply({}, 409);
    const user = accounts.get(token) ?? {
      id: /^(portal|work|desk|ops)/.test(scenario)
        ? owner
        : 'hidden-internal-id',
      email: 'fixture@example.invalid',
      username: 'fixture',
      mobileVerified: false,
      emailVerified: true,
      auth0Id: 'auth0|fixture',
    };
    accounts.set(token, user);
    if (req.method === 'GET' && req.url === '/users/me') return reply({ user });
    if (scenario === 'reader') return reply({}, 403);
    let raw = '';
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if (
      req.method === 'PATCH' &&
      req.url === '/users/me' &&
      JSON.stringify(body) === '{"city":"Test City"}'
    ) {
      user.city = body.city;
      return reply({ user });
    }
    if (req.method === 'POST' && body.phoneNumber === '+12025550110') {
      if (req.url === '/users/me/send-mobile-otp')
        return reply({
          success: true,
          expiresAt: new Date(Date.now() + 180000).toISOString(),
        });
      if (
        req.url === '/users/me/verify-mobile-otp' &&
        body.otpCode === '123456'
      ) {
        user.mobileVerified = true;
        return reply({ success: true, user });
      }
    }
    return reply({}, 400);
  }
  if (req.method === 'POST' && req.url.startsWith('/state/')) {
    state = req.url.slice(7);
    return reply({ state });
  }
  if (req.method !== 'GET' || req.headers.authorization || req.headers.cookie)
    return reply({}, 403);
  if (req.url === prefix) {
    if (state === 'empty') return reply({ tiers: [] });
    if (state !== 'full')
      return reply({ message: 'do not expose' }, Number(state));
    return reply({
      tiers: [tier, { ...tier, id: 9, isActive: false, name: 'Hidden tier' }],
    });
  }
  if (req.url === prefix + '/7') return reply({ tier });
  if (req.url === prefix + '/7/services')
    return reply({
      tierServices: [
        { ...limits, discountPercent: 5, serviceId: 'catalog-abc' },
      ],
    });
  if (req.url === prefix + '/7/services/catalog-abc/quota')
    return reply({ quota: { ...limits, isUnlimited: false } });
  return reply({}, 404);
}).listen(3121, '127.0.0.1');
